import { createError, defineEventHandler, getQuery } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import { transactionsQuerySchema } from '../../utils/validation'
import type {
  BanknoteDenomination,
  BanknoteStatus,
  CurrencyCode,
  PaginatedTransactionsResponse,
  PaymentMethod,
  TransactionBanknoteBadgeDto,
  TransactionDetailDto,
  TransactionType,
} from '../../../app/types/database'

function normalizeQueryString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

export default defineEventHandler(async (event): Promise<PaginatedTransactionsResponse> => {
  const { client } = await requireAuthenticatedSupabase(event)
  const rawQuery = getQuery(event)

  const parsed = transactionsQuerySchema.safeParse({
    page: rawQuery.page ?? 1,
    pageSize: rawQuery.pageSize ?? rawQuery.limit ?? 10,
    limit: rawQuery.limit,
    month: normalizeQueryString(rawQuery.month),
    from: normalizeQueryString(rawQuery.from),
    to: normalizeQueryString(rawQuery.to),
    type: normalizeQueryString(rawQuery.type)?.toUpperCase() ?? 'ALL',
    paymentMethod: normalizeQueryString(rawQuery.paymentMethod)?.toUpperCase() ?? 'ALL',
    q: normalizeQueryString(rawQuery.q) ?? '',
  })

  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: parsed.error.issues[0]?.message || 'Parámetros de consulta inválidos.',
    })
  }

  const { page, pageSize, month, from, to, type, paymentMethod, q } = parsed.data
  const effectivePageSize = month ? Math.min(parsed.data.limit ?? 1000, 1000) : pageSize
  const effectivePage = month ? 1 : page
  const rangeStart = (effectivePage - 1) * effectivePageSize
  const rangeEnd = rangeStart + effectivePageSize - 1

  // Pre-resolve matching customer IDs & banknote transaction IDs when searching by text/serial
  let orFilterParts: string[] = []
  if (q.length > 0) {
    const escaped = q.replace(/[%_,()]/g, '')
    const escapedUpper = escaped.toUpperCase()

    if (escaped.length > 0) {
      const [customersMatch, banknotesMatch] = await Promise.all([
        client
          .from('customers')
          .select('id')
          .ilike('full_name', `%${escaped}%`)
          .limit(100),
        client
          .from('banknotes')
          .select('transaction_id, spent_transaction_id')
          .ilike('serial_number', `%${escapedUpper}%`)
          .limit(200),
      ])

      orFilterParts.push(`description.ilike.%${escaped}%`)

      const matchingCustomerIds = (customersMatch.data ?? []).map((c) => c.id)
      if (matchingCustomerIds.length > 0) {
        orFilterParts.push(`customer_id.in.(${matchingCustomerIds.join(',')})`)
      }

      const matchingTxIdSet = new Set<string>()
      for (const note of banknotesMatch.data ?? []) {
        if (note.transaction_id) matchingTxIdSet.add(note.transaction_id)
        if (note.spent_transaction_id) matchingTxIdSet.add(note.spent_transaction_id)
      }
      if (matchingTxIdSet.size > 0) {
        orFilterParts.push(`id.in.(${Array.from(matchingTxIdSet).join(',')})`)
      }
    }
  }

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
      applied_rate:exchange_rates(id, currency_code, rate_value),
      received_banknotes:banknotes!banknotes_transaction_id_fkey(id, serial_number, denomination, status)
    `,
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })

  if (month) {
    const parts = month.split('-')
    const yearNum = Number(parts[0])
    const monthNum = Number(parts[1])
    const startDate = new Date(Date.UTC(yearNum, monthNum - 1, 1, 0, 0, 0) - 86400000)
    const endDate = new Date(Date.UTC(yearNum, monthNum, 1, 23, 59, 59, 999) + 86400000)
    dbQuery = dbQuery.gte('created_at', startDate.toISOString()).lte('created_at', endDate.toISOString())
  } else {
    if (from) {
      dbQuery = dbQuery.gte('created_at', `${from}T00:00:00.000Z`)
    }
    if (to) {
      dbQuery = dbQuery.lte('created_at', `${to}T23:59:59.999Z`)
    }
  }

  if (type === 'INFLOW') {
    dbQuery = dbQuery.in('transaction_type', ['SALE', 'INCOME'])
  } else if (type === 'OUTFLOW') {
    dbQuery = dbQuery.in('transaction_type', ['EXPENSE', 'CASH_OUT'])
  } else if (type === 'TRANSFERS') {
    dbQuery = dbQuery.in('transaction_type', ['USD_PURCHASE', 'USD_SALE'])
  } else if (type !== 'ALL') {
    dbQuery = dbQuery.eq('transaction_type', type as TransactionType)
  }

  if (paymentMethod !== 'ALL') {
    dbQuery = dbQuery.eq('payment_method', paymentMethod as PaymentMethod)
  }

  if (orFilterParts.length > 0) {
    dbQuery = dbQuery.or(orFilterParts.join(','))
  }

  dbQuery = dbQuery.range(rangeStart, rangeEnd)

  const { data, count, error } = await dbQuery

  if (error) {
    handleSupabaseError(error)
  }

  const items: TransactionDetailDto[] = (data ?? []).map((tx) => {
    const customerRel = tx.customer as { full_name: string } | { full_name: string }[] | null
    const customerName = Array.isArray(customerRel)
      ? (customerRel[0]?.full_name ?? null)
      : (customerRel?.full_name ?? null)

    const rateRel = tx.applied_rate as
      | { id: string; currency_code: CurrencyCode; rate_value: number | string }
      | { id: string; currency_code: CurrencyCode; rate_value: number | string }[]
      | null
    const rateObj = Array.isArray(rateRel) ? (rateRel[0] ?? null) : rateRel

    const rawNotes = Array.isArray(tx.received_banknotes) ? tx.received_banknotes : []
    const banknotes: TransactionBanknoteBadgeDto[] = rawNotes.map((n) => ({
      id: n.id,
      serialNumber: n.serial_number,
      denomination: n.denomination as BanknoteDenomination,
      status: n.status as BanknoteStatus,
    }))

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
      banknotes,
    }
  })

  const total = count ?? items.length
  const totalPages = Math.max(1, Math.ceil(total / effectivePageSize))

  return {
    items,
    total,
    page: effectivePage,
    pageSize: effectivePageSize,
    totalPages,
  }
})
