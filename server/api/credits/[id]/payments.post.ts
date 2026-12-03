import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../../utils/supabase'
import { registerCreditPaymentSchema } from '../../../utils/validation'

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const creditId = getRouterParam(event, 'id')

  if (!creditId || !/^[0-9a-fA-F-]{36}$/.test(creditId)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Identificador de fiado inválido.',
    })
  }

  const rawBody = await readBody(event)
  const parsed = registerCreditPaymentSchema.safeParse(rawBody)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: parsed.error.issues[0]?.message || 'Datos del abono inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const payload = parsed.data

  const { data, error } = await client.rpc('sp_register_credit_payment', {
    p_credit_id: creditId,
    p_payment_method: payload.paymentMethod,
    p_amount_credit_currency: Number(payload.amountCreditCurrency.toFixed(2)),
    p_applied_rate: Number(payload.appliedRate.toFixed(4)),
    p_rate_source: payload.rateSource,
    p_installment_id: payload.installmentId ?? null,
    p_banknotes: payload.banknotes.map((item) => ({
      serial_number: item.serialNumber,
      denomination: item.denomination,
    })),
    p_notes: payload.notes ?? null,
    p_paid_at: payload.paidAt ?? null,
  })

  if (error) {
    handleSupabaseError(error)
  }

  return {
    success: true,
    result: {
      paymentId: data.payment_id,
      creditId: data.credit_id,
      transactionId: data.transaction_id,
      customerName: data.customer_name,
      paymentMethod: data.payment_method,
      amountCreditCurrency: Number(data.amount_credit_currency),
      amountUsd: Number(data.amount_usd),
      amountVes: Number(data.amount_ves),
      appliedRate: Number(data.applied_rate),
      newCreditPaidAmount: Number(data.new_credit_paid_amount),
      newCreditStatus: data.new_credit_status,
      banknotesInserted: Number(data.banknotes_inserted ?? 0),
      paidAt: data.paid_at,
    },
  }
})
