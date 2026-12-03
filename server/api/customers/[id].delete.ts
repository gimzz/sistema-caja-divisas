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
      message: 'Identificador de cliente inválido.',
    })
  }

  // Check referential integrity proactively to give a clear business explanation
  const [banknotesRes, txRes] = await Promise.all([
    client.from('banknotes').select('id', { count: 'exact', head: true }).eq('customer_id', parsedId.data),
    client.from('transactions').select('id', { count: 'exact', head: true }).eq('customer_id', parsedId.data),
  ])

  const banknotesCount = banknotesRes.count ?? 0
  const transactionsCount = txRes.count ?? 0

  if (banknotesCount > 0 || transactionsCount > 0) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Conflict',
      message: `No se puede eliminar este cliente porque tiene ${transactionsCount} movimiento(s) y ${banknotesCount} billete(s) en su historial de trazabilidad.`,
    })
  }

  const { data, error } = await client
    .from('customers')
    .delete()
    .eq('id', parsedId.data)
    .select('id, full_name')
    .single()

  if (error) {
    handleSupabaseError(error)
  }

  return {
    success: true,
    deletedId: data.id,
    fullName: data.full_name,
  }
})
