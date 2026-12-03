import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'
import type { Database } from '../../app/types/database'
import type {
  CreateCashOutPayload,
  CreateSalePayload,
  CreateUsdPurchasePayload,
  CreateUsdSalePayload,
} from './validation'
import { handleSupabaseError } from './supabase'

type TypedSupabaseClient = SupabaseClient<Database>

export function isRpcSignatureOrCacheError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return (
    error.code === 'PGRST202' ||
    (typeof error.message === 'string' && error.message.toLowerCase().includes('schema cache'))
  )
}

async function resolveExchangeRateId(
  client: TypedSupabaseClient,
  opts: {
    appliedRateId?: string | null
    currencyCode?: 'EUR' | 'USDT' | null
    rateValue?: number | null
    timestamp: string
  },
): Promise<string | null> {
  if (opts.appliedRateId) {
    return opts.appliedRateId
  }

  if (opts.currencyCode && opts.rateValue && opts.rateValue > 0) {
    const { data, error } = await client
      .from('exchange_rates')
      .insert({
        currency_code: opts.currencyCode,
        rate_value: Number(opts.rateValue.toFixed(4)),
        recorded_at: opts.timestamp,
      })
      .select('id')
      .single()

    if (error) handleSupabaseError(error)
    return data.id
  }

  if (opts.currencyCode) {
    const { data } = await client
      .from('exchange_rates')
      .select('id')
      .eq('currency_code', opts.currencyCode)
      .order('recorded_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    return data?.id ?? null
  }

  return null
}

async function resolveCustomerId(
  client: TypedSupabaseClient,
  opts: {
    customerId?: string | null
    fullName?: string | null
    phone?: string | null
    notes?: string | null
    required: boolean
  },
): Promise<string | null> {
  if (opts.customerId) {
    return opts.customerId
  }

  const trimmedName = opts.fullName?.trim()
  if (trimmedName) {
    const { data, error } = await client
      .from('customers')
      .insert({
        full_name: trimmedName,
        phone: opts.phone?.trim() || null,
        notes: opts.notes?.trim() || null,
      })
      .select('id')
      .single()

    if (error) handleSupabaseError(error)
    return data.id
  }

  if (opts.required) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: 'Debes seleccionar o registrar el cliente / cambista para completar esta operación.',
    })
  }

  return null
}

/**
 * Compensating transactional fallback for USD Purchase when PostgREST schema cache is stale (PGRST202).
 */
export async function executeUsdPurchaseFallback(
  client: TypedSupabaseClient,
  payload: CreateUsdPurchasePayload,
  totalVesDeducted: number,
  finalDescription: string | null,
) {
  const txTimestamp = payload.createdAt || new Date().toISOString()

  const { data: summary } = await client
    .from('vw_account_summary')
    .select('bank_balance_ves')
    .single()

  const currentVes = Number(summary?.bank_balance_ves ?? 0)
  const totalOutVes = Number((totalVesDeducted + payload.changeVes).toFixed(2))
  if (!payload.allowNegativeBalance && currentVes < totalOutVes) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: 'Saldo insuficiente en el banco (Bs.D) para realizar esta operación.',
    })
  }

  const appliedRateId = await resolveExchangeRateId(client, {
    appliedRateId: payload.appliedRateId,
    currencyCode: payload.currencyCode,
    rateValue: payload.rateValue,
    timestamp: txTimestamp,
  })

  const customerId = await resolveCustomerId(client, {
    customerId: payload.customerId,
    fullName: payload.supplierFullName,
    phone: payload.supplierPhone,
    notes: payload.supplierNotes,
    required: true,
  })

  if (payload.changeBanknoteIds.length > 0) {
    const { data: changeNotes, error: changeCheckErr } = await client
      .from('banknotes')
      .select('id, denomination')
      .in('id', payload.changeBanknoteIds)
      .eq('status', 'IN_HAND')

    if (changeCheckErr) handleSupabaseError(changeCheckErr)
    if (!changeNotes || changeNotes.length !== payload.changeBanknoteIds.length) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Validation Error',
        message: 'Uno o más billetes seleccionados para el vuelto ya no están En Caja.',
      })
    }
  }

  const { data: tx, error: txError } = await client
    .from('transactions')
    .insert({
      customer_id: customerId,
      transaction_type: 'USD_PURCHASE',
      payment_method: 'VES_BANK',
      amount_usd: Number(payload.amountUsd.toFixed(2)),
      amount_ves: totalVesDeducted,
      change_usd: Number(payload.changeUsd.toFixed(2)),
      change_ves: Number(payload.changeVes.toFixed(2)),
      applied_rate_id: appliedRateId,
      description: finalDescription,
      created_at: txTimestamp,
    })
    .select('id, created_at')
    .single()

  if (txError) handleSupabaseError(txError)

  const banknotesToInsert = payload.banknotes.map((item) => ({
    transaction_id: tx.id,
    customer_id: customerId!,
    serial_number: item.serialNumber.trim().toUpperCase(),
    denomination: item.denomination,
    status: 'IN_HAND' as const,
    received_at: txTimestamp,
  }))

  const { error: notesError } = await client.from('banknotes').insert(banknotesToInsert)
  if (notesError) {
    // Roll back orphan transaction so balances never drift
    await client.from('transactions').delete().eq('id', tx.id)
    handleSupabaseError(notesError)
  }

  let changeBanknotesSpent = 0
  if (payload.changeBanknoteIds.length > 0) {
    const { error: spendError } = await client
      .from('banknotes')
      .update({ status: 'SPENT', spent_transaction_id: tx.id })
      .in('id', payload.changeBanknoteIds)
      .eq('status', 'IN_HAND')

    if (spendError) {
      await client.from('banknotes').delete().eq('transaction_id', tx.id)
      await client.from('transactions').delete().eq('id', tx.id)
      handleSupabaseError(spendError)
    }
    changeBanknotesSpent = payload.changeBanknoteIds.length
  }

  return {
    transactionId: tx.id,
    customerId: customerId!,
    appliedRateId,
    amountVes: totalVesDeducted,
    amountUsd: Number(payload.amountUsd.toFixed(2)),
    changeUsd: Number(payload.changeUsd.toFixed(2)),
    changeVes: Number(payload.changeVes.toFixed(2)),
    banknotesInserted: banknotesToInsert.length,
    changeBanknotesSpent,
    newBankBalanceVes: Number((currentVes - totalOutVes).toFixed(2)),
    createdAt: tx.created_at,
  }
}

/**
 * Compensating transactional fallback for USD Sale when PostgREST schema cache is stale (PGRST202).
 */
export async function executeUsdSaleFallback(
  client: TypedSupabaseClient,
  payload: CreateUsdSalePayload,
  totalChangeVes: number,
  finalDescription: string | null,
) {
  const txTimestamp = payload.createdAt || new Date().toISOString()

  const { data: summary } = await client
    .from('vw_account_summary')
    .select('usd_cash_balance, bank_balance_ves')
    .single()

  const currentUsd = Number(summary?.usd_cash_balance ?? 0)
  const currentVes = Number(summary?.bank_balance_ves ?? 0)
  const netUsdOut = Number((payload.amountUsd - payload.changeUsd).toFixed(2))

  if (!payload.allowNegativeBalance && currentUsd < netUsdOut) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: 'Saldo insuficiente en efectivo USD en caja para realizar esta venta.',
    })
  }

  const appliedRateId = await resolveExchangeRateId(client, {
    appliedRateId: payload.appliedRateId,
    currencyCode: payload.currencyCode,
    rateValue: payload.rateValue,
    timestamp: txTimestamp,
  })

  const customerId = await resolveCustomerId(client, {
    customerId: payload.customerId,
    fullName: payload.counterpartyFullName,
    phone: payload.counterpartyPhone,
    notes: payload.counterpartyNotes,
    required: payload.changeBanknotes.length > 0,
  })

  if (payload.spentBanknoteIds.length > 0) {
    const { data: spentNotes, error: spentCheckErr } = await client
      .from('banknotes')
      .select('id')
      .in('id', payload.spentBanknoteIds)
      .eq('status', 'IN_HAND')

    if (spentCheckErr) handleSupabaseError(spentCheckErr)
    if (!spentNotes || spentNotes.length !== payload.spentBanknoteIds.length) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Validation Error',
        message: 'Uno o más billetes seleccionados ya no se encuentran En Caja.',
      })
    }
  }

  const { data: tx, error: txError } = await client
    .from('transactions')
    .insert({
      customer_id: customerId,
      transaction_type: 'USD_SALE',
      payment_method: 'USD_CASH',
      amount_usd: Number(payload.amountUsd.toFixed(2)),
      amount_ves: Number(payload.amountVes.toFixed(2)),
      change_usd: Number(payload.changeUsd.toFixed(2)),
      change_ves: totalChangeVes,
      applied_rate_id: appliedRateId,
      description: finalDescription,
      created_at: txTimestamp,
    })
    .select('id, created_at')
    .single()

  if (txError) handleSupabaseError(txError)

  if (payload.spentBanknoteIds.length > 0) {
    const { error: spendError } = await client
      .from('banknotes')
      .update({ status: 'SPENT', spent_transaction_id: tx.id })
      .in('id', payload.spentBanknoteIds)
      .eq('status', 'IN_HAND')

    if (spendError) {
      await client.from('transactions').delete().eq('id', tx.id)
      handleSupabaseError(spendError)
    }
  }

  if (payload.changeBanknotes.length > 0 && customerId) {
    const { error: changeInsertError } = await client.from('banknotes').insert(
      payload.changeBanknotes.map((item) => ({
        transaction_id: tx.id,
        customer_id: customerId,
        serial_number: item.serialNumber.trim().toUpperCase(),
        denomination: item.denomination,
        status: 'IN_HAND' as const,
        received_at: txTimestamp,
      })),
    )

    if (changeInsertError) {
      if (payload.spentBanknoteIds.length > 0) {
        await client
          .from('banknotes')
          .update({ status: 'IN_HAND', spent_transaction_id: null })
          .in('id', payload.spentBanknoteIds)
      }
      await client.from('transactions').delete().eq('id', tx.id)
      handleSupabaseError(changeInsertError)
    }
  }

  return {
    transactionId: tx.id,
    customerId,
    appliedRateId,
    amountUsd: Number(payload.amountUsd.toFixed(2)),
    amountVes: Number(payload.amountVes.toFixed(2)),
    changeUsd: Number(payload.changeUsd.toFixed(2)),
    changeVes: totalChangeVes,
    banknotesMarkedSpent: payload.spentBanknoteIds.length,
    changeBanknotesInserted: payload.changeBanknotes.length,
    newUsdCashBalance: Number((currentUsd - netUsdOut).toFixed(2)),
    newBankBalanceVes: Number((currentVes + payload.amountVes - totalChangeVes).toFixed(2)),
    createdAt: tx.created_at,
  }
}

/**
 * Compensating transactional fallback for SALE / INCOME when PostgREST schema cache is stale (PGRST202).
 */
export async function executeSaleFallback(client: TypedSupabaseClient, payload: CreateSalePayload) {
  const txTimestamp = payload.createdAt || new Date().toISOString()

  const lowerCat = (payload.categoryName ?? '').toLowerCase()
  const isCapitalBase = lowerCat.includes('capital') || lowerCat.includes('base')

  const customerId = await resolveCustomerId(client, {
    customerId: payload.customerId,
    fullName: payload.customerFullName,
    phone: payload.customerPhone,
    notes: payload.customerNotes,
    required: payload.transactionType === 'SALE' && !isCapitalBase,
  })

  let noteCustomerId = customerId
  if (payload.banknotes.length > 0 && !noteCustomerId) {
    const originName = isCapitalBase ? 'Capital / Base de Caja' : 'Ingreso Directo a Caja'
    const { data: existingOrigin } = await client
      .from('customers')
      .select('id')
      .ilike('full_name', originName)
      .limit(1)
      .maybeSingle()

    if (existingOrigin?.id) {
      noteCustomerId = existingOrigin.id
    } else {
      const { data: createdOrigin, error: originErr } = await client
        .from('customers')
        .insert({
          full_name: originName,
          notes: 'Origen automático para billetes USD ingresados sin cliente',
        })
        .select('id')
        .single()
      if (originErr) handleSupabaseError(originErr)
      noteCustomerId = createdOrigin.id
    }
  }

  const baseTxPayload = {
    customer_id: customerId,
    transaction_type: payload.transactionType,
    payment_method: payload.paymentMethod,
    amount_usd: Number(payload.amountUsd.toFixed(2)),
    amount_ves: Number(payload.amountVes.toFixed(2)),
    change_usd: Number(payload.changeUsd.toFixed(2)),
    change_ves: Number(payload.changeVes.toFixed(2)),
    applied_rate_id: payload.appliedRateId ?? null,
    description: payload.description ?? null,
    created_at: txTimestamp,
  }

  let { data: tx, error: txError } = await client
    .from('transactions')
    .insert({
      ...baseTxPayload,
      ...(payload.categoryName ? { category_name: payload.categoryName } : {}),
    })
    .select('id, created_at')
    .single()

  if (txError && txError.code === '42703') {
    const retry = await client
      .from('transactions')
      .insert(baseTxPayload)
      .select('id, created_at')
      .single()
    tx = retry.data
    txError = retry.error
  }

  if (txError || !tx) handleSupabaseError(txError ?? { message: 'Error al crear movimiento.' })

  if (payload.banknotes.length > 0 && noteCustomerId) {
    const { error: notesError } = await client.from('banknotes').insert(
      payload.banknotes.map((item) => ({
        transaction_id: tx.id,
        customer_id: noteCustomerId!,
        serial_number: item.serialNumber.trim().toUpperCase(),
        denomination: item.denomination,
        status: 'IN_HAND' as const,
        received_at: txTimestamp,
      })),
    )
    if (notesError) {
      await client.from('transactions').delete().eq('id', tx.id)
      handleSupabaseError(notesError)
    }
  }

  if (payload.changeBanknoteIds.length > 0) {
    const { error: spendError } = await client
      .from('banknotes')
      .update({ status: 'SPENT', spent_transaction_id: tx.id })
      .in('id', payload.changeBanknoteIds)
      .eq('status', 'IN_HAND')

    if (spendError) {
      await client.from('banknotes').delete().eq('transaction_id', tx.id)
      await client.from('transactions').delete().eq('id', tx.id)
      handleSupabaseError(spendError)
    }
  }

  return {
    transactionId: tx.id,
    transactionType: payload.transactionType,
    customerId,
    paymentMethod: payload.paymentMethod,
    amountUsd: Number(payload.amountUsd.toFixed(2)),
    amountVes: Number(payload.amountVes.toFixed(2)),
    changeUsd: Number(payload.changeUsd.toFixed(2)),
    changeVes: Number(payload.changeVes.toFixed(2)),
    banknotesInserted: payload.banknotes.length,
    changeBanknotesSpent: payload.changeBanknoteIds.length,
    createdAt: tx.created_at,
  }
}

/**
 * Compensating transactional fallback for EXPENSE / CASH_OUT when PostgREST schema cache is stale (PGRST202).
 */
export async function executeCashOutFallback(
  client: TypedSupabaseClient,
  payload: CreateCashOutPayload,
) {
  const txTimestamp = payload.createdAt || new Date().toISOString()

  const { data: summary } = await client
    .from('vw_account_summary')
    .select('usd_cash_balance, bank_balance_ves')
    .single()

  const currentUsd = Number(summary?.usd_cash_balance ?? 0)
  const currentVes = Number(summary?.bank_balance_ves ?? 0)

  if (!payload.allowNegativeBalance) {
    if (payload.amountUsd > 0 && currentUsd < payload.amountUsd) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Validation Error',
        message: 'Saldo insuficiente en efectivo USD en caja para realizar esta salida.',
      })
    }
    if (payload.amountVes > 0 && currentVes < payload.amountVes) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Validation Error',
        message: 'Saldo insuficiente en el banco (Bs.D) para realizar esta operación.',
      })
    }
  }

  let spentSum = 0
  if (payload.spentBanknoteIds.length > 0) {
    const { data: spentNotes, error: spentErr } = await client
      .from('banknotes')
      .select('id, denomination')
      .in('id', payload.spentBanknoteIds)
      .eq('status', 'IN_HAND')

    if (spentErr) handleSupabaseError(spentErr)
    if (!spentNotes || spentNotes.length !== payload.spentBanknoteIds.length) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Validation Error',
        message: 'Uno o más billetes seleccionados ya no se encuentran En Caja.',
      })
    }
    spentSum = spentNotes.reduce((acc, n) => acc + Number(n.denomination), 0)
  }

  const expectedChangeUsd = Number(Math.max(0, spentSum - payload.amountUsd).toFixed(2))
  if (Math.round(expectedChangeUsd * 100) !== Math.round(payload.changeUsd * 100)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: `El vuelto esperado ($${expectedChangeUsd.toFixed(2)}) no coincide con el enviado.`,
    })
  }

  const txCustomerId = await resolveCustomerId(client, {
    customerId: payload.customerId,
    fullName: payload.counterpartyFullName,
    required: false,
  })

  let noteCustomerId = txCustomerId
  if (payload.changeBanknotes.length > 0 && !noteCustomerId) {
    const { data: existingSystem } = await client
      .from('customers')
      .select('id')
      .ilike('full_name', 'vuelto / cambio en caja')
      .limit(1)
      .maybeSingle()

    if (existingSystem?.id) {
      noteCustomerId = existingSystem.id
    } else {
      const { data: createdSystem, error: sysErr } = await client
        .from('customers')
        .insert({
          full_name: 'Vuelto / Cambio en Caja',
          notes: 'Registro automático para billetes recibidos como vuelto en egresos',
        })
        .select('id')
        .single()
      if (sysErr) handleSupabaseError(sysErr)
      noteCustomerId = createdSystem.id
    }
  }

  const baseCashOutTx = {
    customer_id: txCustomerId,
    transaction_type: payload.transactionType,
    payment_method: payload.paymentMethod,
    amount_usd: Number(payload.amountUsd.toFixed(2)),
    amount_ves: Number(payload.amountVes.toFixed(2)),
    change_usd: expectedChangeUsd,
    change_ves: 0,
    description: payload.description,
    created_at: txTimestamp,
  }

  let { data: tx, error: txError } = await client
    .from('transactions')
    .insert({
      ...baseCashOutTx,
      ...(payload.categoryName ? { category_name: payload.categoryName } : {}),
    })
    .select('id, created_at')
    .single()

  if (txError && txError.code === '42703') {
    const retry = await client
      .from('transactions')
      .insert(baseCashOutTx)
      .select('id, created_at')
      .single()
    tx = retry.data
    txError = retry.error
  }

  if (txError || !tx) handleSupabaseError(txError ?? { message: 'Error al crear egreso.' })

  if (payload.spentBanknoteIds.length > 0) {
    const { error: spendError } = await client
      .from('banknotes')
      .update({ status: 'SPENT', spent_transaction_id: tx.id })
      .in('id', payload.spentBanknoteIds)
      .eq('status', 'IN_HAND')

    if (spendError) {
      await client.from('transactions').delete().eq('id', tx.id)
      handleSupabaseError(spendError)
    }
  }

  if (payload.changeBanknotes.length > 0 && noteCustomerId) {
    const { error: changeInsertErr } = await client.from('banknotes').insert(
      payload.changeBanknotes.map((item) => ({
        transaction_id: tx.id,
        customer_id: noteCustomerId!,
        serial_number: item.serialNumber.trim().toUpperCase(),
        denomination: item.denomination,
        status: 'IN_HAND' as const,
        received_at: txTimestamp,
      })),
    )

    if (changeInsertErr) {
      if (payload.spentBanknoteIds.length > 0) {
        await client
          .from('banknotes')
          .update({ status: 'IN_HAND', spent_transaction_id: null })
          .in('id', payload.spentBanknoteIds)
      }
      await client.from('transactions').delete().eq('id', tx.id)
      handleSupabaseError(changeInsertErr)
    }
  }

  return {
    transactionId: tx.id,
    transactionType: payload.transactionType,
    paymentMethod: payload.paymentMethod,
    amountUsd: Number(payload.amountUsd.toFixed(2)),
    amountVes: Number(payload.amountVes.toFixed(2)),
    changeUsd: expectedChangeUsd,
    banknotesMarkedSpent: payload.spentBanknoteIds.length,
    changeBanknotesInserted: payload.changeBanknotes.length,
    newUsdCashBalance: Number((currentUsd - payload.amountUsd).toFixed(2)),
    newBankBalanceVes: Number((currentVes - payload.amountVes).toFixed(2)),
    createdAt: tx.created_at,
  }
}
