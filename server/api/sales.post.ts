import { createError, defineEventHandler, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../utils/supabase'
import { executeSaleFallback, isRpcSignatureOrCacheError } from '../utils/transactionFallback'
import { createSaleSchema } from '../utils/validation'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const rawBody = await readBody(event)

  const parsed = createSaleSchema.safeParse(rawBody)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: firstIssue?.message || 'Datos de ingreso inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const payload = parsed.data

  const { data, error } = await client.rpc('sp_register_sale', {
    p_payment_method: payload.paymentMethod,
    p_amount_usd: Number(payload.amountUsd.toFixed(2)),
    p_amount_ves: Number(payload.amountVes.toFixed(2)),
    p_customer_id: payload.customerId ?? null,
    p_customer_full_name: payload.customerFullName ?? null,
    p_customer_phone: payload.customerPhone ?? null,
    p_customer_notes: payload.customerNotes ?? null,
    p_applied_rate_id: payload.appliedRateId ?? null,
    p_description: payload.description ?? null,
    p_banknotes: payload.banknotes.map((item) => ({
      serial_number: item.serialNumber,
      denomination: item.denomination,
    })),
    p_change_usd: Number(payload.changeUsd.toFixed(2)),
    p_change_ves: Number(payload.changeVes.toFixed(2)),
    p_change_banknote_ids: payload.changeBanknoteIds,
    p_transaction_type: payload.transactionType,
    p_created_at: payload.createdAt ?? null,
    p_category_name: payload.categoryName ?? null,
  })

  if (error) {
    if (isRpcSignatureOrCacheError(error)) {
      const fallbackResult = await executeSaleFallback(client, payload)
      return {
        success: true,
        result: fallbackResult,
      }
    }
    handleSupabaseError(error)
  }

  return {
    success: true,
    result: {
      transactionId: data.transaction_id,
      transactionType: data.transaction_type,
      customerId: data.customer_id,
      paymentMethod: data.payment_method,
      amountUsd: Number(data.amount_usd),
      amountVes: Number(data.amount_ves),
      changeUsd: Number(data.change_usd ?? 0),
      changeVes: Number(data.change_ves ?? 0),
      banknotesInserted: Number(data.banknotes_inserted),
      changeBanknotesSpent: Number(data.change_banknotes_spent ?? 0),
      createdAt: data.created_at,
    },
  }
})
