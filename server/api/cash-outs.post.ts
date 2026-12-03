import { createError, defineEventHandler, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../utils/supabase'
import { createCashOutSchema } from '../utils/validation'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const rawBody = await readBody(event)

  const parsed = createCashOutSchema.safeParse(rawBody)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: firstIssue?.message || 'Datos de salida de caja inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const payload = parsed.data

  const { data, error } = await client.rpc('sp_register_cash_out', {
    p_transaction_type: payload.transactionType,
    p_payment_method: payload.paymentMethod,
    p_amount_usd: Number(payload.amountUsd.toFixed(2)),
    p_amount_ves: Number(payload.amountVes.toFixed(2)),
    p_customer_id: payload.customerId ?? null,
    p_description: payload.description,
    p_spent_banknote_ids: payload.spentBanknoteIds,
    p_allow_negative_balance: payload.allowNegativeBalance ?? false,
    p_created_at: payload.createdAt ?? null,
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
      amountUsd: Number(data.amount_usd),
      amountVes: Number(data.amount_ves),
      banknotesMarkedSpent: Number(data.banknotes_marked_spent),
      newUsdCashBalance: Number(data.new_usd_cash_balance),
      newBankBalanceVes: Number(data.new_bank_balance_ves),
      createdAt: data.created_at,
    },
  }
})
