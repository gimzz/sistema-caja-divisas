import { defineEventHandler, getQuery } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import type { CurrencyCode, ExchangeRateHistoryItemDto } from '../../../app/types/database'

export default defineEventHandler(async (event): Promise<{ items: ExchangeRateHistoryItemDto[] }> => {
  const { client } = await requireAuthenticatedSupabase(event)
  const query = getQuery(event)
  const currency = typeof query.currency === 'string' ? query.currency.trim().toUpperCase() : ''
  const parsedLimit = Number(query.limit ?? 60)
  const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(Math.trunc(parsedLimit), 1), 200) : 60

  let dbQuery = client
    .from('exchange_rates')
    .select('id, currency_code, rate_value, recorded_at')
    .order('recorded_at', { ascending: false })
    .limit(limit)

  if (currency === 'EUR' || currency === 'USDT') {
    dbQuery = dbQuery.eq('currency_code', currency)
  }

  const { data, error } = await dbQuery

  if (error) {
    handleSupabaseError(error)
  }

  const items: ExchangeRateHistoryItemDto[] = (data ?? []).map((row) => ({
    id: row.id,
    currencyCode: row.currency_code as CurrencyCode,
    rateValue: Number(row.rate_value),
    recordedAt: row.recorded_at,
  }))

  return { items }
})
