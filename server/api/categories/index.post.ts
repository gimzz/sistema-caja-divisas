import { createError, defineEventHandler, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import { createCategorySchema } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const rawBody = await readBody(event)

  const parsed = createCategorySchema.safeParse(rawBody)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: parsed.error.issues[0]?.message || 'Datos de categoría inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const { kind, name } = parsed.data

  const { data, error } = await client
    .from('categories')
    .insert({ kind, name, is_system: false })
    .select('id, kind, name, is_system')
    .single()

  if (error) {
    if (error.code === '23505') {
      throw createError({
        statusCode: 409,
        statusMessage: 'Conflict',
        message: `La categoría "${name}" ya existe.`,
      })
    }
    handleSupabaseError(error)
  }

  return {
    success: true,
    category: {
      id: data.id,
      kind: data.kind,
      name: data.name,
      isSystem: Boolean(data.is_system),
    },
  }
})
