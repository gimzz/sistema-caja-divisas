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
      message: 'Identificador de movimiento inválido.',
    })
  }

  const { data, error } = await client.rpc('sp_delete_transaction', {
    p_transaction_id: parsedId.data,
  })

  if (error) {
    handleSupabaseError(error)
  }

  return {
    success: true,
    deleted: data.deleted,
    transactionId: data.transaction_id,
    restoredSpentBanknotes: Number(data.restored_spent_banknotes ?? 0),
  }
})
