import { createError, defineEventHandler, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import {
  executeCashOutFallback,
  executeSaleFallback,
  executeUsdPurchaseFallback,
  executeUsdSaleFallback,
  isRpcSignatureOrCacheError,
} from '../../utils/transactionFallback'
import {
  createCashOutSchema,
  createSaleSchema,
  createUsdPurchaseSchema,
  createUsdSaleSchema,
} from '../../utils/validation'

/**
 * Unified POST /api/transactions endpoint supporting SALE, INCOME, EXPENSE, CASH_OUT, USD_PURCHASE, and USD_SALE.
 */
export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const rawBody = (await readBody(event)) as Record<string, unknown> | null

  const txType = typeof rawBody?.transactionType === 'string' ? rawBody.transactionType : 'INCOME'

  if (txType === 'EXPENSE' || txType === 'CASH_OUT') {
    const parsed = createCashOutSchema.safeParse(rawBody)
    if (!parsed.success) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Validation Error',
        message: parsed.error.issues[0]?.message || 'Datos de egreso inválidos.',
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
      p_change_usd: Number(payload.changeUsd.toFixed(2)),
      p_change_banknotes: payload.changeBanknotes.map((item) => ({
        serial_number: item.serialNumber,
        denomination: item.denomination,
      })),
      p_counterparty_full_name: payload.counterpartyFullName ?? null,
      p_category_name: payload.categoryName ?? null,
    })

    if (error) {
      if (isRpcSignatureOrCacheError(error)) {
        return { success: true, result: await executeCashOutFallback(client, payload) }
      }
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
        changeUsd: Number(data.change_usd ?? 0),
        banknotesMarkedSpent: Number(data.banknotes_marked_spent),
        changeBanknotesInserted: Number(data.change_banknotes_inserted ?? 0),
        createdAt: data.created_at,
      },
    }
  }

  if (txType === 'USD_PURCHASE') {
    const parsed = createUsdPurchaseSchema.safeParse(rawBody)
    if (!parsed.success) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Validation Error',
        message: parsed.error.issues[0]?.message || 'Datos de compra de USD inválidos.',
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
        const fb = await executeUsdPurchaseFallback(client, payload, totalVesDeducted, finalDescription)
        return { success: true, result: { ...fb, transactionType: 'USD_PURCHASE' as const } }
      }
      handleSupabaseError(error)
    }

    return {
      success: true,
      result: {
        transactionId: data.transaction_id,
        transactionType: 'USD_PURCHASE',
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
  }

  if (txType === 'USD_SALE') {
    const parsed = createUsdSaleSchema.safeParse(rawBody)
    if (!parsed.success) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Validation Error',
        message: parsed.error.issues[0]?.message || 'Datos de venta de USD inválidos.',
        data: parsed.error.flatten(),
      })
    }

    const payload = parsed.data
    const netVesReceived = Number(Math.max(0, payload.amountVes - payload.commissionVes).toFixed(2))
    const finalDescription =
      payload.commissionVes > 0
        ? [payload.description, `Comisión: Bs. ${payload.commissionVes.toFixed(2)}`]
            .filter(Boolean)
            .join(' · ')
        : payload.description ?? null

    const { data, error } = await client.rpc('sp_register_usd_sale', {
      p_amount_usd: Number(payload.amountUsd.toFixed(2)),
      p_amount_ves: netVesReceived,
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
      p_change_ves: Number(payload.changeVes.toFixed(2)),
      p_change_banknotes: payload.changeBanknotes.map((item) => ({
        serial_number: item.serialNumber,
        denomination: item.denomination,
      })),
      p_allow_negative_balance: payload.allowNegativeBalance ?? false,
      p_created_at: payload.createdAt ?? null,
    })

    if (error) {
      if (isRpcSignatureOrCacheError(error)) {
        const totalChangeVes = Number((payload.changeVes + payload.commissionVes).toFixed(2))
        const fb = await executeUsdSaleFallback(client, payload, totalChangeVes, finalDescription)
        return { success: true, result: { ...fb, transactionType: 'USD_SALE' as const } }
      }
      handleSupabaseError(error)
    }

    return {
      success: true,
      result: {
        transactionId: data.transaction_id,
        transactionType: 'USD_SALE',
        amountUsd: Number(data.amount_usd),
        amountVes: Number(data.amount_ves),
        changeUsd: Number(data.change_usd ?? 0),
        changeVes: Number(data.change_ves ?? 0),
        banknotesMarkedSpent: Number(data.banknotes_marked_spent ?? 0),
        changeBanknotesInserted: Number(data.change_banknotes_inserted ?? 0),
        newBankBalanceVes: Number(data.new_bank_balance_ves),
        createdAt: data.created_at,
      },
    }
  }

  // Default: SALE or INCOME
  const parsed = createSaleSchema.safeParse(rawBody)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: parsed.error.issues[0]?.message || 'Datos de ingreso inválidos.',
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
      return { success: true, result: await executeSaleFallback(client, payload) }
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
