import { createError, defineEventHandler, getRouterParam } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const creditId = getRouterParam(event, 'id')

  if (!creditId || !/^[0-9a-fA-F-]{36}$/.test(creditId)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Identificador de fiado inválido.',
    })
  }

  const { error } = await client.from('credits').delete().eq('id', creditId)
  if (error) {
    handleSupabaseError(error)
  }

  return {
    success: true,
    deletedId: creditId,
  }
})
