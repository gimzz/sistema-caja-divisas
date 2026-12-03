import { defineEventHandler, getQuery } from 'h3'
import { requireAuthenticatedSupabase } from '../../utils/supabase'
import type { CategoryDto, CategoryKind } from '../../../app/types/database'

const FALLBACK_CATEGORIES: CategoryDto[] = [
  { id: 'sys-inc-1', kind: 'INCOME', name: 'Venta', isSystem: true },
  { id: 'sys-inc-2', kind: 'INCOME', name: 'Ingreso de capital / base', isSystem: true },
  { id: 'sys-inc-3', kind: 'INCOME', name: 'Cobro de fiado', isSystem: true },
  { id: 'sys-inc-4', kind: 'INCOME', name: 'Otro ingreso', isSystem: true },
  { id: 'sys-exp-1', kind: 'EXPENSE', name: 'Salario', isSystem: true },
  { id: 'sys-exp-2', kind: 'EXPENSE', name: 'Proveedor / Mercancía', isSystem: true },
  { id: 'sys-exp-3', kind: 'EXPENSE', name: 'Gasto operativo', isSystem: true },
  { id: 'sys-exp-4', kind: 'EXPENSE', name: 'Servicios', isSystem: true },
  { id: 'sys-exp-5', kind: 'EXPENSE', name: 'Retiro de efectivo', isSystem: true },
  { id: 'sys-exp-6', kind: 'EXPENSE', name: 'Otro egreso', isSystem: true },
]

export default defineEventHandler(async (event): Promise<{ items: CategoryDto[] }> => {
  const { client } = await requireAuthenticatedSupabase(event)
  const query = getQuery(event)
  const kindParam = typeof query.kind === 'string' ? query.kind.trim().toUpperCase() : ''
  const validKind: CategoryKind | null =
    kindParam === 'INCOME' || kindParam === 'EXPENSE' ? kindParam : null

  let dbQuery = client
    .from('categories')
    .select('id, kind, name, is_system')
    .order('is_system', { ascending: false })
    .order('name', { ascending: true })

  if (validKind) {
    dbQuery = dbQuery.eq('kind', validKind)
  }

  const { data, error } = await dbQuery

  // Graceful fallback if categories table hasn't been created in Supabase yet
  if (error || !data || data.length === 0) {
    const items = validKind
      ? FALLBACK_CATEGORIES.filter((c) => c.kind === validKind)
      : FALLBACK_CATEGORIES
    return { items }
  }

  return {
    items: data.map((row) => ({
      id: row.id,
      kind: row.kind as CategoryKind,
      name: row.name,
      isSystem: Boolean(row.is_system),
    })),
  }
})
