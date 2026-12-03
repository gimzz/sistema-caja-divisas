import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import { updateBanknoteSchema, uuidParamSchema } from '../../utils/validation'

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

  const rawBody = await readBody(event)
  const parsed = updateBanknoteSchema.safeParse(rawBody)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: firstIssue?.message || 'Datos del billete inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const { data, error } = await client.rpc('sp_update_banknote', {
    p_banknote_id: parsedId.data,
    p_serial_number: parsed.data.serialNumber,
    p_denomination: parsed.data.denomination,
    p_customer_id: parsed.data.customerId,
    p_status: parsed.data.status,
    p_received_at: parsed.data.receivedAt ?? null,
  })

  if (error) {
    handleSupabaseError(error)
  }

  return {
    success: true,
    banknote: {
      id: data.id,
      serialNumber: data.serial_number,
      denomination: data.denomination,
      customerId: data.customer_id,
      status: data.status,
      receivedAt: data.received_at,
    },
  }
})
