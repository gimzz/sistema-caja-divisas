import type { H3Event } from 'h3'
import { createError } from 'h3'
import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'
import type { Database } from '../../app/types/database'

/**
 * Returns an authenticated Supabase server client bound to the caller's JWT.
 * Throws HTTP 401 if the request does not carry a valid authenticated session.
 */
export async function requireAuthenticatedSupabase(event: H3Event) {
  const user = await serverSupabaseUser(event)

  if (!user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Sesión no válida o expirada. Inicia sesión nuevamente.',
    })
  }

  const client = await serverSupabaseClient<Database>(event)
  return { client, user }
}

/**
 * Maps common PostgreSQL / Supabase error codes to clear HTTP errors.
 */
export function handleSupabaseError(error: { code?: string; message?: string; details?: string | null }): never {
  if (error.code === '23505') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Conflict',
      message: 'Ya existe un billete activo en caja con ese número de serial.',
    })
  }

  if (error.code === '23503') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Conflict',
      message: 'No se puede eliminar este registro porque tiene movimientos o billetes asociados.',
    })
  }

  if (error.code === '22P02') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Formato de identificador o dato numérico inválido.',
    })
  }

  if (error.code === 'PGRST116') {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not Found',
      message: 'El registro solicitado no existe.',
    })
  }

  if (error.code === 'PGRST202') {
    throw createError({
      statusCode: 503,
      statusMessage: 'Schema Cache Outdated',
      message:
        'La base de datos requiere actualizar sus funciones SQL. Ejecuta supabase/schema.sql en Supabase SQL Editor para sincronizar el caché.',
    })
  }

  if (error.code === '23514') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Constraint Violation',
      message:
        'El esquema de base de datos no está actualizado para este tipo de operación. Ejecuta supabase/schema.sql en Supabase SQL Editor.',
    })
  }

  if (error.code === 'P0001') {
    const raw = error.message ?? 'Error de validación en la base de datos.'
    let friendly = raw
    let statusCode = 400

    if (raw.includes('Transaction not found')) {
      statusCode = 404
      friendly = 'No se encontró la transacción especificada.'
    } else if (raw.includes('Insufficient VES bank balance')) {
      friendly = 'Saldo insuficiente en el banco (Bs.D) para realizar esta operación.'
    } else if (raw.includes('Insufficient USD cash balance')) {
      friendly = 'Saldo insuficiente en efectivo USD en caja para realizar esta salida.'
    } else if (raw.includes('Duplicate banknote serial numbers')) {
      friendly = 'Hay números de serial duplicados en la misma operación.'
    } else if (raw.includes('does not match amount_usd')) {
      friendly = 'La suma de las denominaciones de los billetes no coincide con el monto en USD.'
    } else if (raw.includes('exceeds amount_usd')) {
      friendly = 'La suma de los billetes seleccionados supera el monto total en USD.'
    } else if (raw.includes('exceeds change_usd')) {
      friendly = 'La suma de los billetes seleccionados para vuelto supera el vuelto en USD.'
    } else if (raw.includes('does not match change_usd')) {
      friendly = 'La suma de los billetes recibidos de vuelto no coincide con el vuelto USD calculado.'
    } else if (raw.includes('Change banknotes are required')) {
      friendly = 'Debes registrar los billetes físicos recibidos de vuelto para completar este egreso.'
    } else if (raw.includes('Expected change_usd')) {
      friendly = 'El vuelto USD calculado no coincide con la diferencia entre los billetes entregados y el egreso.'
    } else if (raw.includes('not currently IN_HAND')) {
      friendly = 'Uno o más billetes seleccionados ya no se encuentran En Caja.'
    } else if (raw.includes('A customer is required')) {
      friendly = 'Debes seleccionar o registrar el cliente para completar esta operación.'
    }

    throw createError({
      statusCode,
      statusMessage: statusCode === 404 ? 'Not Found' : 'Validation Error',
      message: friendly,
    })
  }

  throw createError({
    statusCode: 500,
    statusMessage: 'Database Error',
    message: error.message || 'Error interno al comunicarse con Supabase.',
  })
}
