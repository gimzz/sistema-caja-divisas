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
      message: 'El identificador del billete no es válido.',
    })
  }

  const { data, error } = await client.rpc('sp_delete_banknote', {
    p_banknote_id: parsedId.data,
  })

  if (error) {
    handleSupabaseError(error)
  }

  return {
    success: true,
    deleted: data.deleted,
    deletedId: data.id,
    serialNumber: data.serial_number,
    denomination: data.denomination,
    parentTransactionDeleted: data.parent_transaction_deleted,
  }
})
