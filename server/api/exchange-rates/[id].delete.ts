import { createError, defineEventHandler, getRouterParam } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import { uuidParamSchema } from '../../utils/validation'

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

  const { data, error } = await client
    .from('exchange_rates')
    .delete()
    .eq('id', parsedId.data)
    .select('id, currency_code, rate_value')
    .single()

  if (error) {
    handleSupabaseError(error)
  }

  return {
    success: true,
    deletedId: data.id,
    currencyCode: data.currency_code,
    rateValue: Number(data.rate_value),
  }
})
