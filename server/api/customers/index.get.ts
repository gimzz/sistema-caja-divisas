import { defineEventHandler, getQuery } from 'h3'
import { requireAuthenticatedSupabase, handleSupabaseError } from '../../utils/supabase'
import type {
  BanknoteDenomination,
  BanknoteStatus,
  CustomerBanknoteHistoryItem,
  CustomerDirectoryItemDto,
  TransactionType,
} from '../../../app/types/database'

export default defineEventHandler(async (event): Promise<{ items: CustomerDirectoryItemDto[] }> => {
  const { client } = await requireAuthenticatedSupabase(event)
  const query = getQuery(event)
  const search = typeof query.q === 'string' ? query.q.trim() : ''

  let dbQuery = client
    .from('customers')
    .select(
      `
      id,
      full_name,
      phone,
      notes,
      created_at,
      banknotes!banknotes_customer_id_fkey (
        id,
        serial_number,
        denomination,
        status,
        received_at,
        transaction_id,
        transaction:transactions!banknotes_transaction_id_fkey (
          transaction_type
        )
      )
    `,
    )
    .order('created_at', { ascending: false })
    .limit(200)

  if (search.length > 0) {
    const escaped = search.replace(/[%_]/g, '\\$&')
    dbQuery = dbQuery.or(`full_name.ilike.%${escaped}%,phone.ilike.%${escaped}%`)
  }

  const { data, error } = await dbQuery

  if (error) {
    handleSupabaseError(error)
  }

  const items: CustomerDirectoryItemDto[] = (data ?? []).map((customer) => {
    const rawBanknotes = Array.isArray(customer.banknotes) ? customer.banknotes : []

    const banknotes: CustomerBanknoteHistoryItem[] = rawBanknotes
      .map((note) => {
        const txRel = Array.isArray(note.transaction) ? note.transaction[0] : note.transaction
        return {
          id: note.id,
          serialNumber: note.serial_number,
          denomination: note.denomination as BanknoteDenomination,
          status: note.status as BanknoteStatus,
          receivedAt: note.received_at,
          transactionId: note.transaction_id,
          transactionType: (txRel?.transaction_type ?? null) as TransactionType | null,
        }
      })
      .sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime())

    const totalUsdDelivered = banknotes.reduce((acc, item) => acc + item.denomination, 0)
    const counterfeitCount = banknotes.filter((item) => item.status === 'COUNTERFEIT').length

    return {
      id: customer.id,
      fullName: customer.full_name,
      phone: customer.phone,
      notes: customer.notes,
      createdAt: customer.created_at,
      totalBanknotesDelivered: banknotes.length,
      totalUsdDelivered,
      counterfeitCount,
      banknotes,
    }
  })

  return { items }
})
