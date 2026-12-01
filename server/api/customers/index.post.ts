import { createError, defineEventHandler, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import { createCustomerSchema } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const rawBody = await readBody(event)

  const parsed = createCustomerSchema.safeParse(rawBody)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: firstIssue?.message || 'Datos del cliente inválidos.',
    })
  }

  const { data, error } = await client
    .from('customers')
    .insert({
      full_name: parsed.data.fullName,
      phone: parsed.data.phone ?? null,
      notes: parsed.data.notes ?? null,
    })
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
