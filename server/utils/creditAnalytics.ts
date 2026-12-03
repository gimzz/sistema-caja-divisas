import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  CreditCurrency,
  Database,
  ExchangeRateGapDto,
  SmartAlertItemDto,
  SmartAlertsResponse,
} from '../../app/types/database'

type TypedSupabaseClient = SupabaseClient<Database>

export function roundMoney2(value: number): number {
  return Number.isFinite(value) ? Math.round((value + Number.EPSILON) * 100) / 100 : 0
}

export function roundRate4(value: number): number {
  return Number.isFinite(value) ? Math.round((value + Number.EPSILON) * 10000) / 10000 : 0
}

/**
 * Calculates exchange-rate gap between two rates for a given amount & currency.
 * - diffBs: toRate - fromRate
 * - percentChange: ((toRate - fromRate) / fromRate) * 100
 * - usdImpact:
 *     - For VES amounts: (amount / toRate) - (amount / fromRate) (negative when Bs devalues!)
 *     - For USD amounts: ((toRate - fromRate) * amount) / toRate (USD value protected vs fixed Bs!)
 */
export function computeExchangeRateGap(opts: {
  fromRate: number
  toRate: number
  amount: number
  currency: CreditCurrency
  label: string
}): ExchangeRateGapDto | null {
  const fromRate = roundRate4(opts.fromRate)
  const toRate = roundRate4(opts.toRate)
  const amount = roundMoney2(opts.amount)

  if (fromRate <= 0 || toRate <= 0 || amount <= 0) return null

  const diffBs = roundRate4(toRate - fromRate)
  const percentChange = roundMoney2(((toRate - fromRate) / fromRate) * 100)
  const usdImpact =
    opts.currency === 'VES'
      ? roundMoney2(amount / toRate - amount / fromRate)
      : roundMoney2(((toRate - fromRate) * amount) / toRate)

  return {
    fromRate,
    toRate,
    diffBs,
    percentChange,
    usdImpact,
    label: opts.label,
  }
}

function formatBsCompact(value: number): string {
  return `Bs. ${new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)}`
}

function formatRateCompact(value: number): string {
  return new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value)
}

function formatUsdCompact(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

function isSameUtcDay(isoA: string, now: Date): boolean {
  const d = new Date(isoA)
  if (Number.isNaN(d.getTime())) return false
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  )
}

function daysBetween(isoEarlier: string, now: Date): number {
  const d = new Date(isoEarlier)
  if (Number.isNaN(d.getTime())) return 0
  const diffMs = now.getTime() - d.getTime()
  return Math.max(0, Math.floor(diffMs / 86400000))
}

/**
 * Builds intelligent alerts for USD replenishment & Bolivar devaluation protection.
 */
export async function computeSmartAlerts(client: TypedSupabaseClient): Promise<SmartAlertsResponse> {
  const now = new Date()
  const cutoffIso = new Date(now.getTime() - 45 * 86400000).toISOString()

  const [summaryRes, ratesRes, vesTxRes, usdPurchaseRes, creditPaymentsRes] = await Promise.all([
    client.from('vw_account_summary').select('bank_balance_ves, latest_usdt_rate, latest_eur_rate').single(),
    client
      .from('exchange_rates')
      .select('currency_code, rate_value, recorded_at')
      .order('recorded_at', { ascending: false })
      .limit(20),
    client
      .from('transactions')
      .select('id, transaction_type, payment_method, amount_ves, created_at, description')
      .in('transaction_type', ['SALE', 'INCOME', 'USD_SALE'])
      .gt('amount_ves', 0)
      .gte('created_at', cutoffIso)
      .order('created_at', { ascending: false })
      .limit(20),
    client
      .from('transactions')
      .select('id, amount_ves, amount_usd, created_at')
      .eq('transaction_type', 'USD_PURCHASE')
      .gte('created_at', cutoffIso)
      .order('created_at', { ascending: false })
      .limit(5),
    client
      .from('credit_payments')
      .select('id, payment_method, amount_ves, applied_rate, rate_source, paid_at')
      .eq('payment_method', 'VES_BANK')
      .gte('paid_at', cutoffIso)
      .order('paid_at', { ascending: false })
      .limit(10),
  ])

  const bankBalanceVes = roundMoney2(Number(summaryRes.data?.bank_balance_ves ?? 0))
  const latestUsdtRate = summaryRes.data?.latest_usdt_rate
    ? roundRate4(Number(summaryRes.data.latest_usdt_rate))
    : null
  const latestEurRate = summaryRes.data?.latest_eur_rate
    ? roundRate4(Number(summaryRes.data.latest_eur_rate))
    : null

  const primaryRate = latestUsdtRate ?? latestEurRate
  const primaryRateCode = latestUsdtRate ? 'USDT' : latestEurRate ? 'Euro BCV' : 'Referencia'

  // Safely handle case where credit_payments table hasn't been migrated yet
  const vesCreditPayments = creditPaymentsRes.error ? [] : (creditPaymentsRes.data ?? [])
  const vesInflows = vesTxRes.data ?? []
  const lastUsdPurchase = usdPurchaseRes.data?.[0] ?? null
  const lastUsdPurchaseTime = lastUsdPurchase ? new Date(lastUsdPurchase.created_at).getTime() : 0

  const alerts: SmartAlertItemDto[] = []

  // 1. Alert: Paid a credit installment / Bs inflow TODAY without subsequent USD purchase
  const todayCreditVesPayments = vesCreditPayments.filter(
    (p) => isSameUtcDay(p.paid_at, now) && new Date(p.paid_at).getTime() > lastUsdPurchaseTime,
  )

  if (todayCreditVesPayments.length > 0 && bankBalanceVes > 0) {
    const latestPay = todayCreditVesPayments[0]!
    const sumTodayVes = roundMoney2(
      todayCreditVesPayments.reduce((acc, item) => acc + Number(item.amount_ves), 0),
    )
    const payRate = roundRate4(Number(latestPay.applied_rate))
    const approxUsd = payRate > 0 ? roundMoney2(sumTodayVes / payRate) : 0

    alerts.push({
      id: 'buy-usd-today-credit',
      type: 'BUY_USD_TODAY',
      severity: 'warning',
      title: 'Compra de USD recomendada tras cobro de fiado hoy',
      message: `Hoy te pagaron una cuota/abono de ${formatBsCompact(sumTodayVes)} a tasa ${formatRateCompact(payRate)} Bs/$ (${formatUsdCompact(approxUsd)}). Se recomienda comprar USD para proteger el valor.`,
      metricLabel: `${formatBsCompact(sumTodayVes)} ≈ ${formatUsdCompact(approxUsd)}`,
      actionLabel: 'Comprar USD ahora →',
      actionModal: 'transfer',
    })
  } else if (bankBalanceVes > 0) {
    const todayVesInflows = vesInflows.filter(
      (tx) => isSameUtcDay(tx.created_at, now) && new Date(tx.created_at).getTime() > lastUsdPurchaseTime,
    )
    if (todayVesInflows.length > 0) {
      const sumTodayVes = roundMoney2(
        todayVesInflows.reduce((acc, item) => acc + Number(item.amount_ves), 0),
      )
      const rateSuffix = primaryRate
        ? ` a tasa ${primaryRateCode} ${formatRateCompact(primaryRate)} Bs/$ (${formatUsdCompact(roundMoney2(sumTodayVes / primaryRate))})`
        : ''
      alerts.push({
        id: 'buy-usd-today-inflow',
        type: 'BUY_USD_TODAY',
        severity: 'info',
        title: 'Ingresos en Bs. hoy sin reposición a USD',
        message: `Hoy recibiste ${formatBsCompact(sumTodayVes)}${rateSuffix} en Banco Bs.D y aún no has comprado USD.`,
        metricLabel: formatBsCompact(sumTodayVes),
        actionLabel: 'Transferir Bs → $',
        actionModal: 'transfer',
      })
    }
  }

  // 2. Alert: Days elapsed without buying USD since a VES credit payment or VES inflow
  if (bankBalanceVes > 0) {
    const latestVesEventIso =
      vesCreditPayments[0]?.paid_at && vesInflows[0]?.created_at
        ? new Date(vesCreditPayments[0].paid_at).getTime() >= new Date(vesInflows[0].created_at).getTime()
          ? vesCreditPayments[0].paid_at
          : vesInflows[0].created_at
        : vesCreditPayments[0]?.paid_at ?? vesInflows[0]?.created_at ?? null

    if (latestVesEventIso) {
      const eventTime = new Date(latestVesEventIso).getTime()
      const daysElapsed = daysBetween(latestVesEventIso, now)
      if (daysElapsed >= 1 && eventTime > lastUsdPurchaseTime) {
        alerts.push({
          id: 'days-without-usd-purchase',
          type: 'DAYS_WITHOUT_USD_PURCHASE',
          severity: daysElapsed >= 3 ? 'danger' : 'warning',
          title: `${daysElapsed} ${daysElapsed === 1 ? 'día' : 'días'} sin reponer USD`,
          message: `Han pasado ${daysElapsed} ${daysElapsed === 1 ? 'día' : 'días'} desde tu último cobro/ingreso en Bs. (${formatBsCompact(bankBalanceVes)} disponibles en banco) y aún no has comprado USD.`,
          metricLabel: `${daysElapsed}d sin comprar $`,
          actionLabel: 'Reponer USD →',
          actionModal: 'transfer',
        })
      }
    }
  }

  // 3. Alert: Exchange rate rose (Devaluation of held Bs. or collected installment)
  if (primaryRate && primaryRate > 0) {
    // Check vs latest VES credit payment rate first (most actionable for fiados!)
    const latestVesCreditPay = vesCreditPayments[0]
    let devaluationAlertAdded = false

    if (latestVesCreditPay && bankBalanceVes > 0) {
      const collectedRate = roundRate4(Number(latestVesCreditPay.applied_rate))
      const collectedVes = roundMoney2(Number(latestVesCreditPay.amount_ves))
      if (collectedRate > 0 && primaryRate > collectedRate + 0.005) {
        const pct = roundMoney2(((primaryRate - collectedRate) / collectedRate) * 100)
        const baseVes = Math.min(bankBalanceVes, collectedVes)
        const lostUsd = roundMoney2(baseVes / collectedRate - baseVes / primaryRate)
        alerts.push({
          id: 'rate-devaluation-credit-payment',
          type: 'RATE_DEVALUATION',
          severity: 'danger',
          title: 'Devaluación frente a cuota cobrada en Bs.',
          message: `La tasa ${primaryRateCode} subió de ${formatRateCompact(collectedRate)} a ${formatRateCompact(primaryRate)} Bs/$ (+${pct}%) desde tu último cobro en Bs. Ese saldo está perdiendo ${formatUsdCompact(Math.abs(lostUsd))} de poder de compra en USD.`,
          metricLabel: `+${pct}% · -${formatUsdCompact(Math.abs(lostUsd))}`,
          actionLabel: 'Proteger en USD →',
          actionModal: 'transfer',
        })
        devaluationAlertAdded = true
      }
    }

    // Also check latest rate vs previous recorded rate for same currency while holding Bs.
    if (!devaluationAlertAdded && bankBalanceVes > 0 && ratesRes.data && ratesRes.data.length >= 2) {
      const targetCode = latestUsdtRate ? 'USDT' : 'EUR'
      const sameCurrencyRates = ratesRes.data.filter((r) => r.currency_code === targetCode)
      if (sameCurrencyRates.length >= 2) {
        const newest = roundRate4(Number(sameCurrencyRates[0]!.rate_value))
        const previous = roundRate4(Number(sameCurrencyRates[1]!.rate_value))
        if (previous > 0 && newest > previous + 0.005) {
          const pct = roundMoney2(((newest - previous) / previous) * 100)
          const lostUsd = roundMoney2(bankBalanceVes / previous - bankBalanceVes / newest)
          alerts.push({
            id: 'rate-devaluation-bank-ves',
            type: 'RATE_DEVALUATION',
            severity: 'danger',
            title: `Subida de tasa ${targetCode} (+${pct}%)`,
            message: `La tasa subió de ${formatRateCompact(previous)} a ${formatRateCompact(newest)} Bs/$. Tu saldo actual en banco (${formatBsCompact(bankBalanceVes)}) perdió ${formatUsdCompact(Math.abs(lostUsd))} de poder de compra en USD.`,
            metricLabel: `-${formatUsdCompact(Math.abs(lostUsd))} poder compra`,
            actionLabel: 'Comprar USD →',
            actionModal: 'transfer',
          })
        }
      }
    }
  }

  return {
    generatedAt: now.toISOString(),
    latestUsdtRate,
    latestEurRate,
    bankBalanceVes,
    alerts,
  }
}
