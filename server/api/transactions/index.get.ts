import { defineEventHandler, getQuery } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import type {
  CurrencyCode,
  PaymentMethod,
  TransactionDetailDto,
  TransactionType,
} from '../../../app/types/database'

const VALID_TYPES = new Set<TransactionType>([
  'SALE',
  'INCOME',
  'USD_PURCHASE',
  'EXPENSE',
  'CASH_OUT',
])

export default defineEventHandler(async (event): Promise<{ items: TransactionDetailDto[]; total: number }> => {
  const { client } = await requireAuthenticatedSupabase(event)
  const query = getQuery(event)

  const month = typeof query.month === 'string' ? query.month.trim() : ''
  const from = typeof query.from === 'string' ? query.from.trim() : ''
  const to = typeof query.to === 'string' ? query.to.trim() : ''
  const typeFilter = typeof query.type === 'string' ? query.type.trim().toUpperCase() : ''
  const search = typeof query.q === 'string' ? query.q.trim().toLowerCase() : ''
  const parsedLimit = Number(query.limit ?? 500)
  const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(Math.trunc(parsedLimit), 1), 1000) : 500

  let dbQuery = client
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
    .limit(limit)

  // Filter by YYYY-MM month with a +/- 1 day timezone cushion so client-side local dates are complete
  if (/^\d{4}-\d{2}$/.test(month)) {
    const parts = month.split('-')
    const yearNum = Number(parts[0])
    const monthNum = Number(parts[1])
    const startDate = new Date(Date.UTC(yearNum, monthNum - 1, 1, 0, 0, 0) - 86400000)
    const endDate = new Date(Date.UTC(yearNum, monthNum, 1, 23, 59, 59, 999) + 86400000)
    dbQuery = dbQuery.gte('created_at', startDate.toISOString()).lte('created_at', endDate.toISOString())
  } else {
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
      dbQuery = dbQuery.gte('created_at', `${from}T00:00:00.000Z`)
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      dbQuery = dbQuery.lte('created_at', `${to}T23:59:59.999Z`)
    }
  }

  if (typeFilter === 'INFLOW') {
    dbQuery = dbQuery.in('transaction_type', ['SALE', 'INCOME'])
  } else if (typeFilter === 'OUTFLOW') {
    dbQuery = dbQuery.in('transaction_type', ['EXPENSE', 'CASH_OUT'])
  } else if (VALID_TYPES.has(typeFilter as TransactionType)) {
    dbQuery = dbQuery.eq('transaction_type', typeFilter as TransactionType)
  }

  const { data, error } = await dbQuery

  if (error) {
    handleSupabaseError(error)
  }

  let items: TransactionDetailDto[] = (data ?? []).map((tx) => {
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

  if (search.length > 0) {
    items = items.filter(
      (item) =>
        (item.description && item.description.toLowerCase().includes(search)) ||
        (item.customerName && item.customerName.toLowerCase().includes(search)),
    )
  }

  return {
    items,
    total: items.length,
  }
})
