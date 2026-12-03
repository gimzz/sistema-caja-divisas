import { createError, defineEventHandler, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../utils/supabase'
import { createUsdPurchaseSchema } from '../utils/validation'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const rawBody = await readBody(event)

  const parsed = createUsdPurchaseSchema.safeParse(rawBody)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: firstIssue?.message || 'Datos de compra de divisas inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const payload = parsed.data

  const { data, error } = await client.rpc('sp_register_usd_purchase', {
    p_amount_ves: Number(payload.amountVes.toFixed(2)),
    p_amount_usd: Number(payload.amountUsd.toFixed(2)),
    p_applied_rate_id: payload.appliedRateId ?? null,
    p_currency_code: payload.currencyCode ?? null,
    p_rate_value:
      payload.rateValue !== null && payload.rateValue !== undefined
        ? Number(payload.rateValue.toFixed(4))
        : null,
    p_customer_id: payload.customerId ?? null,
    p_supplier_full_name: payload.supplierFullName ?? null,
    p_supplier_phone: payload.supplierPhone ?? null,
    p_supplier_notes: payload.supplierNotes ?? null,
    p_description: payload.description ?? null,
    p_banknotes: payload.banknotes.map((item) => ({
      serial_number: item.serialNumber,
      denomination: item.denomination,
    })),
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
      customerId: data.customer_id,
      appliedRateId: data.applied_rate_id,
      amountVes: Number(data.amount_ves),
      amountUsd: Number(data.amount_usd),
      banknotesInserted: Number(data.banknotes_inserted),
      newBankBalanceVes: Number(data.new_bank_balance_ves),
      createdAt: data.created_at,
    },
  }
})
