import { createError, defineEventHandler, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../utils/supabase'
import { createOpeningBalanceSchema } from '../utils/validation'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const rawBody = await readBody(event)

  const parsed = createOpeningBalanceSchema.safeParse(rawBody)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: firstIssue?.message || 'Datos de saldo inicial inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const payload = parsed.data

  const { data, error } = await client.rpc('sp_register_opening_balance', {
    p_transaction_type: payload.transactionType,
    p_amount_ves: Number(payload.amountVes.toFixed(2)),
    p_amount_usd: Number(payload.amountUsd.toFixed(2)),
    p_description: payload.description ?? null,
    p_customer_id: payload.customerId ?? null,
    p_banknotes: payload.banknotes.map((item) => ({
      serial_number: item.serialNumber,
      denomination: item.denomination,
    })),
  })

  if (error) {
    handleSupabaseError(error)
  }

  return {
    success: true,
    result: {
      transactionId: data.transaction_id,
      transactionType: data.transaction_type,
      paymentMethod: data.payment_method,
      amountVes: Number(data.amount_ves),
      amountUsd: Number(data.amount_usd),
      banknotesInserted: Number(data.banknotes_inserted),
    },
  }
})
