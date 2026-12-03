import { defineEventHandler, getQuery } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import {
  computeExchangeRateGap,
  computeSmartAlerts,
  roundMoney2,
  roundRate4,
} from '../../utils/creditAnalytics'
import type {
  CreditCurrency,
  CreditDetailDto,
  CreditInstallmentDto,
  CreditPaymentDto,
  CreditPaymentPlan,
  CreditPaymentRow,
  CreditRateSource,
  CreditsListResponse,
  CreditStatus,
  InstallmentStatus,
} from '../../../app/types/database'

function todayDateKey(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export default defineEventHandler(async (event): Promise<CreditsListResponse> => {
  const { client } = await requireAuthenticatedSupabase(event)
  const query = getQuery(event)
  const statusFilter = typeof query.status === 'string' ? query.status.trim().toUpperCase() : 'ALL'
  const searchQ = typeof query.q === 'string' ? query.q.trim().toLowerCase() : ''

  const [alertsData, creditsRes] = await Promise.all([
    computeSmartAlerts(client),
    client
      .from('credits')
      .select(
        `
        id,
        customer_id,
        currency,
        principal_amount,
        paid_amount,
        reference_currency_code,
        initial_rate,
        payment_plan,
        installment_count,
        frequency_days,
        issued_at,
        first_due_date,
        reason,
        notes,
        status,
        created_at
      `,
      )
      .order('issued_at', { ascending: false })
      .limit(200),
  ])

  if (creditsRes.error) {
    // Graceful empty response if schema hasn't been executed in Supabase yet
    if (creditsRes.error.code === '42P01' || creditsRes.error.code === 'PGRST205') {
      return {
        items: [],
        summary: {
          activeDebtorsCount: 0,
          openCreditsCount: 0,
          overdueCreditsCount: 0,
          totalRemainingUsd: 0,
          totalRemainingVes: 0,
          totalRemainingUsdEquivalent: 0,
          latestReferenceRate: alertsData.latestUsdtRate ?? alertsData.latestEurRate,
        },
        alerts: alertsData.alerts,
      }
    }
    handleSupabaseError(creditsRes.error)
  }

  const rawCredits = creditsRes.data ?? []
  const creditIds = rawCredits.map((c) => c.id)
  const customerIds = Array.from(new Set(rawCredits.map((c) => c.customer_id)))

  const [customersRes, installmentsRes, paymentsRes] =
    creditIds.length > 0
      ? await Promise.all([
          client.from('customers').select('id, full_name, phone').in('id', customerIds),
          client
            .from('credit_installments')
            .select(
              'id, credit_id, installment_number, due_date, expected_amount, paid_amount, status, paid_at, applied_rate',
            )
            .in('credit_id', creditIds)
            .order('installment_number', { ascending: true }),
          client
            .from('credit_payments')
            .select(
              'id, credit_id, installment_id, transaction_id, payment_method, amount_credit_currency, amount_usd, amount_ves, applied_rate, rate_source, notes, paid_at',
            )
            .in('credit_id', creditIds)
            .order('paid_at', { ascending: true }),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }]

  const customerMap = new Map<string, { fullName: string; phone: string | null }>()
  for (const c of customersRes.data ?? []) {
    customerMap.set(c.id, { fullName: c.full_name, phone: c.phone })
  }

  const today = todayDateKey()
  const installmentsByCredit = new Map<string, CreditInstallmentDto[]>()
  for (const inst of installmentsRes.data ?? []) {
    const expected = roundMoney2(Number(inst.expected_amount))
    const paid = roundMoney2(Number(inst.paid_amount))
    const remaining = roundMoney2(Math.max(0, expected - paid))
    const st = inst.status as InstallmentStatus
    const isOverdue = st !== 'PAID' && inst.due_date < today

    const dto: CreditInstallmentDto = {
      id: inst.id,
      creditId: inst.credit_id,
      installmentNumber: inst.installment_number,
      dueDate: inst.due_date,
      expectedAmount: expected,
      paidAmount: paid,
      remainingAmount: remaining,
      status: st,
      isOverdue,
      paidAt: inst.paid_at,
      appliedRate: inst.applied_rate !== null ? roundRate4(Number(inst.applied_rate)) : null,
    }
    const list = installmentsByCredit.get(inst.credit_id)
    if (list) list.push(dto)
    else installmentsByCredit.set(inst.credit_id, [dto])
  }

  const latestUsdt = alertsData.latestUsdtRate
  const latestEur = alertsData.latestEurRate
  const fallbackLatestRate = latestUsdt ?? latestEur

  const paymentsByCredit = new Map<string, CreditPaymentDto[]>()
  const creditInitialMeta = new Map<string, { initialRate: number; currency: CreditCurrency }>()
  for (const c of rawCredits) {
    creditInitialMeta.set(c.id, {
      initialRate: roundRate4(Number(c.initial_rate)),
      currency: c.currency as CreditCurrency,
    })
  }

  type PaymentQueryRow = Omit<CreditPaymentRow, 'created_at'>
  const rawPaymentsGrouped = new Map<string, PaymentQueryRow[]>()
  for (const p of (paymentsRes.data ?? []) as PaymentQueryRow[]) {
    const list = rawPaymentsGrouped.get(p.credit_id)
    if (list) list.push(p)
    else rawPaymentsGrouped.set(p.credit_id, [p])
  }

  for (const [creditId, list] of rawPaymentsGrouped.entries()) {
    const meta = creditInitialMeta.get(creditId)
    let prevRate: number | null = null
    const mapped: CreditPaymentDto[] = list.map((p, index) => {
      const rate = roundRate4(Number(p.applied_rate))
      const amtCredit = roundMoney2(Number(p.amount_credit_currency))
      const amtUsd = roundMoney2(Number(p.amount_usd))
      const amtVes = roundMoney2(Number(p.amount_ves))
      const currency = meta?.currency ?? 'USD'

      const gapVsInitial = meta
        ? computeExchangeRateGap({
            fromRate: meta.initialRate,
            toRate: rate,
            amount: amtCredit,
            currency,
            label: 'vs tasa al fiar',
          })
        : null

      const gapVsPreviousPayment =
        prevRate !== null
          ? computeExchangeRateGap({
              fromRate: prevRate,
              toRate: rate,
              amount: amtCredit,
              currency,
              label: `vs pago #${index}`,
            })
          : null

      prevRate = rate

      return {
        id: p.id,
        creditId: p.credit_id,
        installmentId: p.installment_id,
        transactionId: p.transaction_id,
        paymentMethod: p.payment_method as 'USD_CASH' | 'VES_BANK',
        amountCreditCurrency: amtCredit,
        amountUsd: amtUsd,
        amountVes: amtVes,
        appliedRate: rate,
        rateSource: p.rate_source as CreditRateSource,
        notes: p.notes,
        paidAt: p.paid_at,
        gapVsInitial,
        gapVsPreviousPayment,
      }
    })

    paymentsByCredit.set(creditId, mapped)
  }

  const allItems: CreditDetailDto[] = rawCredits.map((c) => {
    const customer = customerMap.get(c.customer_id) ?? { fullName: 'Cliente', phone: null }
    const currency = c.currency as CreditCurrency
    const principal = roundMoney2(Number(c.principal_amount))
    const paid = roundMoney2(Number(c.paid_amount))
    const remaining = roundMoney2(Math.max(0, principal - paid))
    const initialRate = roundRate4(Number(c.initial_rate))
    const refCode = c.reference_currency_code as CreditRateSource
    const currentRefRate =
      refCode === 'EUR' ? (latestEur ?? fallbackLatestRate) : (latestUsdt ?? fallbackLatestRate)

    const installments = installmentsByCredit.get(c.id) ?? []
    const payments = paymentsByCredit.get(c.id) ?? []

    const paidInstallmentsCount = installments.filter((i) => i.status === 'PAID').length
    const pendingInstallments = installments.filter((i) => i.status !== 'PAID')
    const overdueInstallmentsCount = pendingInstallments.filter((i) => i.isOverdue).length
    const nextDueDate = pendingInstallments[0]?.dueDate ?? null
    const status = c.status as CreditStatus
    const isOverdue = status !== 'PAID' && status !== 'CANCELLED' && overdueInstallmentsCount > 0

    // Gap between initial rate (or last payment rate) and today's current reference rate on remaining balance
    const baseRateForCurrentGap =
      payments.length > 0 ? payments[payments.length - 1]!.appliedRate : initialRate
    const baseLabel = payments.length > 0 ? 'vs última cuota pagada' : 'vs tasa al fiar'

    const gapVsCurrentRate =
      currentRefRate && remaining > 0
        ? computeExchangeRateGap({
            fromRate: baseRateForCurrentGap,
            toRate: currentRefRate,
            amount: remaining,
            currency,
            label: baseLabel,
          })
        : currentRefRate && payments.length > 0
          ? computeExchangeRateGap({
              fromRate: initialRate,
              toRate: payments[payments.length - 1]!.appliedRate,
              amount: principal,
              currency,
              label: 'brecha total inicio → cierre',
            })
          : null

    return {
      id: c.id,
      customerId: c.customer_id,
      customerName: customer.fullName,
      customerPhone: customer.phone,
      currency,
      principalAmount: principal,
      paidAmount: paid,
      remainingAmount: remaining,
      referenceCurrencyCode: refCode,
      initialRate,
      currentReferenceRate: currentRefRate,
      paymentPlan: c.payment_plan as CreditPaymentPlan,
      installmentCount: c.installment_count,
      paidInstallmentsCount,
      pendingInstallmentsCount: pendingInstallments.length,
      overdueInstallmentsCount,
      frequencyDays: c.frequency_days,
      issuedAt: c.issued_at,
      firstDueDate: c.first_due_date,
      nextDueDate,
      reason: c.reason,
      notes: c.notes,
      status,
      isOverdue,
      gapVsCurrentRate,
      installments,
      payments,
    }
  })

  // Compute global summary on unfiltered active records
  const activeItems = allItems.filter((c) => c.status !== 'PAID' && c.status !== 'CANCELLED')
  const activeDebtors = new Set(activeItems.map((c) => c.customerId))
  const totalRemainingUsd = roundMoney2(
    activeItems.filter((c) => c.currency === 'USD').reduce((acc, c) => acc + c.remainingAmount, 0),
  )
  const totalRemainingVes = roundMoney2(
    activeItems.filter((c) => c.currency === 'VES').reduce((acc, c) => acc + c.remainingAmount, 0),
  )
  const vesInUsd =
    fallbackLatestRate && fallbackLatestRate > 0
      ? roundMoney2(totalRemainingVes / fallbackLatestRate)
      : 0

  // Apply UI filters
  let filtered = allItems
  if (statusFilter === 'PENDING') {
    filtered = filtered.filter((c) => c.status === 'OPEN' || c.status === 'PARTIAL')
  } else if (statusFilter === 'OVERDUE') {
    filtered = filtered.filter((c) => c.isOverdue)
  } else if (statusFilter === 'PAID') {
    filtered = filtered.filter((c) => c.status === 'PAID')
  }

  if (searchQ.length > 0) {
    filtered = filtered.filter(
      (c) =>
        c.customerName.toLowerCase().includes(searchQ) ||
        c.reason.toLowerCase().includes(searchQ) ||
        (c.customerPhone ?? '').toLowerCase().includes(searchQ),
    )
  }

  return {
    items: filtered,
    summary: {
      activeDebtorsCount: activeDebtors.size,
      openCreditsCount: activeItems.length,
      overdueCreditsCount: activeItems.filter((c) => c.isOverdue).length,
      totalRemainingUsd,
      totalRemainingVes,
      totalRemainingUsdEquivalent: roundMoney2(totalRemainingUsd + vesInUsd),
      latestReferenceRate: fallbackLatestRate,
    },
    alerts: alertsData.alerts,
  }
})
