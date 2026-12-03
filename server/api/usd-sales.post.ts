import { createError, defineEventHandler, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../utils/supabase'
import { executeUsdSaleFallback, isRpcSignatureOrCacheError } from '../utils/transactionFallback'
import { createUsdSaleSchema } from '../utils/validation'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const rawBody = await readBody(event)

  const parsed = createUsdSaleSchema.safeParse(rawBody)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: firstIssue?.message || 'Datos de venta de divisas inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const payload = parsed.data
  const totalChangeVes = Number((payload.changeVes + payload.commissionVes).toFixed(2))
  const finalDescription =
    payload.commissionVes > 0
      ? [payload.description, `Comisión: Bs. ${payload.commissionVes.toFixed(2)}`]
          .filter(Boolean)
          .join(' · ')
      : payload.description ?? null

  const { data, error } = await client.rpc('sp_register_usd_sale', {
    p_amount_usd: Number(payload.amountUsd.toFixed(2)),
    p_amount_ves: Number(payload.amountVes.toFixed(2)),
    p_applied_rate_id: payload.appliedRateId ?? null,
    p_currency_code: payload.currencyCode ?? null,
    p_rate_value:
      payload.rateValue !== null && payload.rateValue !== undefined
        ? Number(payload.rateValue.toFixed(4))
        : null,
    p_customer_id: payload.customerId ?? null,
    p_counterparty_full_name: payload.counterpartyFullName ?? null,
    p_counterparty_phone: payload.counterpartyPhone ?? null,
    p_counterparty_notes: payload.counterpartyNotes ?? null,
    p_description: finalDescription,
    p_spent_banknote_ids: payload.spentBanknoteIds,
    p_change_usd: Number(payload.changeUsd.toFixed(2)),
    p_change_ves: totalChangeVes,
    p_change_banknotes: payload.changeBanknotes.map((item) => ({
      serial_number: item.serialNumber,
      denomination: item.denomination,
    })),
    p_allow_negative_balance: payload.allowNegativeBalance ?? false,
    p_created_at: payload.createdAt ?? null,
  })

  if (error) {
    if (isRpcSignatureOrCacheError(error)) {
      const fallbackResult = await executeUsdSaleFallback(
        client,
        payload,
        totalChangeVes,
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
      amountUsd: Number(data.amount_usd),
      amountVes: Number(data.amount_ves),
      changeUsd: Number(data.change_usd ?? 0),
      changeVes: Number(data.change_ves ?? 0),
      banknotesMarkedSpent: Number(data.banknotes_marked_spent ?? 0),
      changeBanknotesInserted: Number(data.change_banknotes_inserted ?? 0),
      newUsdCashBalance: Number(data.new_usd_cash_balance),
      newBankBalanceVes: Number(data.new_bank_balance_ves),
      createdAt: data.created_at,
    },
  }
})
