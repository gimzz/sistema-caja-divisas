import { defineEventHandler } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../utils/supabase'
import type {
  CurrencyCode,
  DashboardSummaryResponse,
  DenominationBreakdown,
  PaymentMethod,
  RecentTransactionDto,
  TransactionType,
} from '../../app/types/database'

const EMPTY_BREAKDOWN: DenominationBreakdown = {
  '1': 0,
  '2': 0,
  '5': 0,
  '10': 0,
  '20': 0,
  '50': 0,
  '100': 0,
}

export default defineEventHandler(async (event): Promise<DashboardSummaryResponse> => {
  const { client } = await requireAuthenticatedSupabase(event)

  const [summaryResult, transactionsResult] = await Promise.all([
    client.from('vw_account_summary').select('*').single(),
    client
      .from('transactions')
      .select(
        `
        id,
        customer_id,
        transaction_type,
        payment_method,
        amount_usd,
        amount_ves,
        change_usd,
        change_ves,
        applied_rate_id,
        description,
        created_at,
        customer:customers(full_name),
        applied_rate:exchange_rates(id, currency_code, rate_value)
      `,
      )
      .order('created_at', { ascending: false })
      .limit(12),
  ])

  if (summaryResult.error) {
    handleSupabaseError(summaryResult.error)
  }

  if (transactionsResult.error) {
    handleSupabaseError(transactionsResult.error)
  }

  const summary = summaryResult.data

  const recentTransactions: RecentTransactionDto[] = (transactionsResult.data ?? []).map((tx) => {
    const customerRel = tx.customer as { full_name: string } | { full_name: string }[] | null
    const customerName = Array.isArray(customerRel)
      ? (customerRel[0]?.full_name ?? null)
      : (customerRel?.full_name ?? null)

    const rateRel = tx.applied_rate as
      | { id: string; currency_code: CurrencyCode; rate_value: number | string }
      | { id: string; currency_code: CurrencyCode; rate_value: number | string }[]
      | null
    const rateObj = Array.isArray(rateRel) ? (rateRel[0] ?? null) : rateRel

    return {
      id: tx.id,
      transactionType: tx.transaction_type as TransactionType,
      paymentMethod: tx.payment_method as PaymentMethod,
      amountUsd: Number(tx.amount_usd ?? 0),
      amountVes: Number(tx.amount_ves ?? 0),
      changeUsd: Number(tx.change_usd ?? 0),
      changeVes: Number(tx.change_ves ?? 0),
      description: tx.description,
      createdAt: tx.created_at,
      customerId: tx.customer_id,
      customerName,
      appliedRateId: tx.applied_rate_id,
      appliedRate: rateObj
        ? {
            id: rateObj.id,
            currencyCode: rateObj.currency_code,
            rateValue: Number(rateObj.rate_value),
          }
        : null,
    }
  })

  return {
    usdCashBalance: Number(summary.usd_cash_balance ?? 0),
    trackedUsdCashBalance: Number(summary.tracked_usd_cash_balance ?? summary.usd_cash_balance ?? 0),
    untrackedUsdCashBalance: Number(summary.untracked_usd_cash_balance ?? 0),
    totalBanknotesInHand: Number(summary.total_banknotes_in_hand ?? 0),
    counterfeitBanknotesCount: Number(summary.counterfeit_banknotes_count ?? 0),
    denominationBreakdown: {
      ...EMPTY_BREAKDOWN,
      ...(summary.denomination_breakdown ?? {}),
    },
    bankBalanceVes: Number(summary.bank_balance_ves ?? 0),
    latestRates: {
      EUR:
        summary.latest_eur_rate_id && summary.latest_eur_rate !== null && summary.latest_eur_recorded_at
          ? {
              id: summary.latest_eur_rate_id,
              rateValue: Number(summary.latest_eur_rate),
              recordedAt: summary.latest_eur_recorded_at,
            }
          : null,
      USDT:
        summary.latest_usdt_rate_id && summary.latest_usdt_rate !== null && summary.latest_usdt_recorded_at
          ? {
              id: summary.latest_usdt_rate_id,
              rateValue: Number(summary.latest_usdt_rate),
              recordedAt: summary.latest_usdt_recorded_at,
            }
          : null,
    },
    recentTransactions,
  }
})
