import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../../utils/supabase'
import { updateBanknoteStatusSchema } from '../../../utils/validation'

const uuidSchema = z.string().uuid('ID de billete inválido.')

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)

  const idParam = getRouterParam(event, 'id')
  const parsedId = uuidSchema.safeParse(idParam)
  if (!parsedId.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'El identificador del billete no es un UUID válido.',
    })
  }

  const rawBody = await readBody(event)
  const parsedBody = updateBanknoteStatusSchema.safeParse(rawBody)
  if (!parsedBody.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: 'Estado inválido. Valores permitidos: IN_HAND, SPENT o COUNTERFEIT.',
    })
  }

  const { data, error } = await client
    .from('banknotes')
    .update({ status: parsedBody.data.status })
    .eq('id', parsedId.data)
    .select('id, serial_number, denomination, status, updated_at')
    .single()

  if (error) {
    if (error.code === 'PGRST116') {
      throw createError({
        statusCode: 404,
        statusMessage: 'Not Found',
        message: 'No se encontró el billete especificado.',
      })
    }
    handleSupabaseError(error)
  }

  return {
    success: true,
    banknote: {
      id: data.id,
      serialNumber: data.serial_number,
      denomination: data.denomination,
      status: data.status,
      updatedAt: data.updated_at,
    },
  }
})
