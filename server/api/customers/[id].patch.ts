import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import { updateCustomerSchema, uuidParamSchema } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)

  const parsedId = uuidParamSchema.safeParse(getRouterParam(event, 'id'))
  if (!parsedId.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Identificador de cliente inválido.',
    })
  }

  const rawBody = await readBody(event)
  const parsed = updateCustomerSchema.safeParse(rawBody)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: firstIssue?.message || 'Datos del cliente inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const { data, error } = await client
    .from('customers')
    .update({
      full_name: parsed.data.fullName,
      phone: parsed.data.phone ?? null,
      notes: parsed.data.notes ?? null,
    })
    .eq('id', parsedId.data)
    .select('id, full_name, phone, notes, created_at')
    .single()

  if (error) {
    handleSupabaseError(error)
  }

  return {
    success: true,
    customer: {
      id: data.id,
      fullName: data.full_name,
      phone: data.phone,
      notes: data.notes,
      createdAt: data.created_at,
    },
  }
})
