import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import { updateTransactionSchema, uuidParamSchema } from '../../utils/validation'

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

  const rawBody = await readBody(event)
  const parsed = updateTransactionSchema.safeParse(rawBody)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: firstIssue?.message || 'Datos de actualización inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const payload = parsed.data

  const { data, error } = await client.rpc('sp_update_transaction', {
    p_transaction_id: parsedId.data,
    p_transaction_type: payload.transactionType,
    p_payment_method: payload.paymentMethod,
    p_amount_usd: Number(payload.amountUsd.toFixed(2)),
    p_amount_ves: Number(payload.amountVes.toFixed(2)),
    p_change_usd: Number(payload.changeUsd.toFixed(2)),
    p_change_ves: Number(payload.changeVes.toFixed(2)),
    p_applied_rate_id: payload.appliedRateId ?? null,
    p_customer_id: payload.customerId ?? null,
    p_description: payload.description ?? null,
    p_created_at: payload.createdAt ?? null,
  })

  if (error) {
    handleSupabaseError(error)
  }

  return {
    success: true,
    transaction: {
      id: data.transaction_id,
      transactionType: data.transaction_type,
      paymentMethod: data.payment_method,
      amountUsd: Number(data.amount_usd),
      amountVes: Number(data.amount_ves),
      changeUsd: Number(data.change_usd),
      changeVes: Number(data.change_ves),
      appliedRateId: data.applied_rate_id,
      customerId: data.customer_id,
      description: data.description,
      createdAt: data.created_at,
    },
  }
})
