import { createError, defineEventHandler, readBody } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import { isRpcSignatureOrCacheError } from '../../utils/transactionFallback'
import { createCreditSchema } from '../../utils/validation'

function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  const date = new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + days))
  const yy = date.getUTCFullYear()
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(date.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

export default defineEventHandler(async (event) => {
  const { client } = await requireAuthenticatedSupabase(event)
  const rawBody = await readBody(event)

  const parsed = createCreditSchema.safeParse(rawBody)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Validation Error',
      message: parsed.error.issues[0]?.message || 'Datos del fiado inválidos.',
      data: parsed.error.flatten(),
    })
  }

  const payload = parsed.data
  const count = payload.paymentPlan === 'SINGLE' ? 1 : payload.installmentCount
  const freq = payload.paymentPlan === 'SINGLE' ? 0 : payload.frequencyDays

  const { data, error } = await client.rpc('sp_create_credit', {
    p_currency: payload.currency,
    p_principal_amount: Number(payload.principalAmount.toFixed(2)),
    p_initial_rate: Number(payload.initialRate.toFixed(4)),
    p_reference_currency_code: payload.referenceCurrencyCode,
    p_payment_plan: payload.paymentPlan,
    p_installment_count: count,
    p_frequency_days: freq,
    p_issued_at: payload.issuedAt ?? null,
    p_first_due_date: payload.firstDueDate,
    p_customer_id: payload.customerId ?? null,
    p_customer_full_name: payload.customerFullName ?? null,
    p_customer_phone: payload.customerPhone ?? null,
    p_reason: payload.reason,
    p_notes: payload.notes ?? null,
  })

  if (error) {
    if (isRpcSignatureOrCacheError(error)) {
      // Clean compensating fallback if schema cache hasn't reloaded yet
      let resolvedCustomerId = payload.customerId ?? null
      if (!resolvedCustomerId && payload.customerFullName) {
        const { data: cData, error: cErr } = await client
          .from('customers')
          .insert({
            full_name: payload.customerFullName.trim(),
            phone: payload.customerPhone?.trim() || null,
          })
          .select('id')
          .single()
        if (cErr) handleSupabaseError(cErr)
        resolvedCustomerId = cData.id
      }

      if (!resolvedCustomerId) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Validation Error',
          message: 'Debes indicar el nombre de la persona a quien le fiaste.',
        })
      }

      const issuedAt = payload.issuedAt || new Date().toISOString()
      const { data: creditRow, error: creditErr } = await client
        .from('credits')
        .insert({
          customer_id: resolvedCustomerId,
          currency: payload.currency,
          principal_amount: Number(payload.principalAmount.toFixed(2)),
          paid_amount: 0,
          reference_currency_code: payload.referenceCurrencyCode,
          initial_rate: Number(payload.initialRate.toFixed(4)),
          payment_plan: payload.paymentPlan,
          installment_count: count,
          frequency_days: freq,
          issued_at: issuedAt,
          first_due_date: payload.firstDueDate,
          reason: payload.reason.trim(),
          notes: payload.notes?.trim() || null,
          status: 'OPEN',
        })
        .select('id')
        .single()

      if (creditErr) handleSupabaseError(creditErr)

      const baseCents = Math.floor(Math.round(payload.principalAmount * 100) / count)
      const remainderCents = Math.round(payload.principalAmount * 100) - baseCents * count
      const installmentRows = Array.from({ length: count }, (_, idx) => {
        const isLast = idx === count - 1
        const amt = (baseCents + (isLast ? remainderCents : 0)) / 100
        return {
          credit_id: creditRow.id,
          installment_number: idx + 1,
          due_date: addDaysToDateKey(payload.firstDueDate, idx * freq),
          expected_amount: Number(amt.toFixed(2)),
          paid_amount: 0,
          status: 'PENDING' as const,
        }
      })

      const { error: instErr } = await client.from('credit_installments').insert(installmentRows)
      if (instErr) {
        await client.from('credits').delete().eq('id', creditRow.id)
        handleSupabaseError(instErr)
      }

      return {
        success: true,
        result: {
          creditId: creditRow.id,
          customerId: resolvedCustomerId,
          currency: payload.currency,
          principalAmount: Number(payload.principalAmount.toFixed(2)),
          installmentCount: count,
          initialRate: Number(payload.initialRate.toFixed(4)),
          firstDueDate: payload.firstDueDate,
          issuedAt,
        },
      }
    }

    handleSupabaseError(error)
  }

  return {
    success: true,
    result: {
      creditId: data.credit_id,
      customerId: data.customer_id,
      currency: data.currency,
      principalAmount: Number(data.principal_amount),
      installmentCount: Number(data.installment_count),
      initialRate: Number(data.initial_rate),
      firstDueDate: data.first_due_date,
      issuedAt: data.issued_at,
    },
  }
})
