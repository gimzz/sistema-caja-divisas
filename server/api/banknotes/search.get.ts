import { defineEventHandler, getQuery } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import type {
  BanknoteDenomination,
  BanknoteSearchResultDto,
  BanknoteStatus,
  PaymentMethod,
  TransactionType,
} from '../../../app/types/database'

const VALID_STATUS_FILTERS = new Set<BanknoteStatus>(['IN_HAND', 'SPENT', 'COUNTERFEIT'])

export default defineEventHandler(async (event): Promise<{ items: BanknoteSearchResultDto[]; total: number }> => {
  const { client } = await requireAuthenticatedSupabase(event)
  const query = getQuery(event)

  const rawSearch = typeof query.q === 'string' ? query.q.trim().toUpperCase() : ''
  const rawStatus = typeof query.status === 'string' ? query.status.trim().toUpperCase() : ''
  const from = typeof query.from === 'string' ? query.from.trim() : ''
  const to = typeof query.to === 'string' ? query.to.trim() : ''
  const parsedLimit = Number(query.limit ?? 100)
  const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(Math.trunc(parsedLimit), 1), 250) : 100

  // Disambiguate foreign keys explicitly (banknotes has both transaction_id and spent_transaction_id)
  let dbQuery = client
    .from('banknotes')
    .select(
      `
      id,
      serial_number,
      denomination,
      status,
      received_at,
      updated_at,
      customer:customers!banknotes_customer_id_fkey (
        id,
        full_name,
        phone
      ),
      transaction:transactions!banknotes_transaction_id_fkey (
        id,
        transaction_type,
        payment_method,
        amount_usd,
        amount_ves,
        description,
        created_at
      )
    `,
    )
    .order('received_at', { ascending: false })
    .limit(limit)

  if (rawSearch.length > 0) {
    const escapedSearch = rawSearch.replace(/[%_]/g, '\\$&')
    dbQuery = dbQuery.ilike('serial_number', `%${escapedSearch}%`)
  }

  if (VALID_STATUS_FILTERS.has(rawStatus as BanknoteStatus)) {
    dbQuery = dbQuery.eq('status', rawStatus as BanknoteStatus)
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    dbQuery = dbQuery.gte('received_at', `${from}T00:00:00.000Z`)
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    dbQuery = dbQuery.lte('received_at', `${to}T23:59:59.999Z`)
  }

  const { data, error } = await dbQuery

  if (error) {
    handleSupabaseError(error)
  }

  const items: BanknoteSearchResultDto[] = (data ?? []).map((row) => {
    const customerRel = Array.isArray(row.customer) ? row.customer[0] : row.customer
    const txRel = Array.isArray(row.transaction) ? row.transaction[0] : row.transaction

    return {
      id: row.id,
      serialNumber: row.serial_number,
      denomination: row.denomination as BanknoteDenomination,
      status: row.status as BanknoteStatus,
      receivedAt: row.received_at,
      updatedAt: row.updated_at,
      customer: {
        id: customerRel?.id ?? '',
        fullName: customerRel?.full_name ?? 'Sin nombre',
        phone: customerRel?.phone ?? null,
      },
      transaction: {
        id: txRel?.id ?? '',
        transactionType: (txRel?.transaction_type ?? 'SALE') as TransactionType,
        paymentMethod: (txRel?.payment_method ?? 'USD_CASH') as PaymentMethod,
        amountUsd: Number(txRel?.amount_usd ?? 0),
        amountVes: Number(txRel?.amount_ves ?? 0),
        description: txRel?.description ?? null,
        createdAt: txRel?.created_at ?? row.received_at,
      },
    }
  })

  return {
    items,
    total: items.length,
  }
})
