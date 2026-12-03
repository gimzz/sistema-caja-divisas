import { createError, defineEventHandler, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../utils/supabase'
import { executeUsdPurchaseFallback, isRpcSignatureOrCacheError } from '../utils/transactionFallback'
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
  const totalVesDeducted = Number((payload.amountVes + payload.commissionVes).toFixed(2))
  const finalDescription =
    payload.commissionVes > 0
      ? [payload.description, `Comisión: Bs. ${payload.commissionVes.toFixed(2)}`]
          .filter(Boolean)
          .join(' · ')
      : payload.description ?? null

  const { data, error } = await client.rpc('sp_register_usd_purchase', {
    p_amount_ves: totalVesDeducted,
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
    p_description: finalDescription,
    p_banknotes: payload.banknotes.map((item) => ({
      serial_number: item.serialNumber,
      denomination: item.denomination,
    })),
    p_allow_negative_balance: payload.allowNegativeBalance ?? false,
    p_created_at: payload.createdAt ?? null,
    p_change_usd: Number(payload.changeUsd.toFixed(2)),
    p_change_ves: Number(payload.changeVes.toFixed(2)),
    p_change_banknote_ids: payload.changeBanknoteIds,
  })

  if (error) {
    if (isRpcSignatureOrCacheError(error)) {
      const fallbackResult = await executeUsdPurchaseFallback(
        client,
        payload,
        totalVesDeducted,
        finalDescription,
      )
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
      customerId: data.customer_id,
      appliedRateId: data.applied_rate_id,
      amountVes: Number(data.amount_ves),
      amountUsd: Number(data.amount_usd),
      changeUsd: Number(data.change_usd ?? 0),
      changeVes: Number(data.change_ves ?? 0),
      banknotesInserted: Number(data.banknotes_inserted),
      changeBanknotesSpent: Number(data.change_banknotes_spent ?? 0),
      newBankBalanceVes: Number(data.new_bank_balance_ves),
      createdAt: data.created_at,
    },
  }
})
