import { createError, defineEventHandler, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../utils/supabase'
import { createExchangeRateSchema } from '../utils/validation'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const rawBody = await readBody(event)

  const parsed = createExchangeRateSchema.safeParse(rawBody)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: firstIssue?.message || 'Datos de tasa cambiaria inválidos.',
    })
  }

  const { currencyCode, rateValue } = parsed.data
  const normalizedRate = Number(rateValue.toFixed(4))

  const { data, error } = await client
    .from('exchange_rates')
    .insert({
      currency_code: currencyCode,
      rate_value: normalizedRate,
    })
    .select('id, currency_code, rate_value, recorded_at')
    .single()

  if (error) {
    handleSupabaseError(error)
  }

  return {
    success: true,
    rate: {
      id: data.id,
      currencyCode: data.currency_code,
      rateValue: Number(data.rate_value),
      recordedAt: data.recorded_at,
    },
  }
})
