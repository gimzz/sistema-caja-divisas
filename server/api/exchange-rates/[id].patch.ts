import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import { updateExchangeRateSchema, uuidParamSchema } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)

  const parsedId = uuidParamSchema.safeParse(getRouterParam(event, 'id'))
  if (!parsedId.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Identificador de tasa cambiaria inválido.',
    })
  }

  const rawBody = await readBody(event)
  const parsed = updateExchangeRateSchema.safeParse(rawBody)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: firstIssue?.message || 'Datos de tasa cambiaria inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const updateData: {
    currency_code: 'EUR' | 'USDT'
    rate_value: number
    recorded_at?: string
  } = {
    currency_code: parsed.data.currencyCode,
    rate_value: Number(parsed.data.rateValue.toFixed(4)),
  }

  if (parsed.data.recordedAt) {
    updateData.recorded_at = parsed.data.recordedAt
  }

  const { data, error } = await client
    .from('exchange_rates')
    .update(updateData)
    .eq('id', parsedId.data)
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
