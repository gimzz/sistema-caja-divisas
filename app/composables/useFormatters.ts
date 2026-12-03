import type { BanknoteStatus, PaymentMethod, TransactionType } from '~/types/database'

export function useFormatters() {
  const formatUsd = (amount: number | string | null | undefined): string => {
    const num = Number(amount ?? 0)
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number.isFinite(num) ? num : 0)
  }

  const formatVes = (amount: number | string | null | undefined): string => {
    const num = Number(amount ?? 0)
    const formatted = new Intl.NumberFormat('es-VE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number.isFinite(num) ? num : 0)
    return `Bs. ${formatted}`
  }

  const formatRate = (rate: number | string | null | undefined): string => {
    if (rate === null || rate === undefined) return '—'
    const num = Number(rate)
    if (!Number.isFinite(num)) return '—'
    return new Intl.NumberFormat('es-VE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(num)
  }

  const formatDateTime = (iso: string | null | undefined): string => {
    if (!iso) return '—'
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return '—'
    return new Intl.DateTimeFormat('es-VE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  }

  const formatTimeOnly = (iso: string | null | undefined): string => {
    if (!iso) return '—'
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return '—'
    return new Intl.DateTimeFormat('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  }

  const pad2 = (n: number) => String(n).padStart(2, '0')

  /** Converts a Date or ISO string into local YYYY-MM-DDTHH:mm for <input type="datetime-local"> */
  const toDateTimeLocalInput = (value?: Date | string | null): string => {
    const date = value ? new Date(value) : new Date()
    if (Number.isNaN(date.getTime())) return toDateTimeLocalInput(new Date())
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  }

  /** Builds a local datetime-local string from a YYYY-MM-DD query param (using current time of day) */
  const dateParamToDateTimeLocal = (dateStr?: string | null): string => {
    if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const now = new Date()
      return `${dateStr}T${pad2(now.getHours())}:${pad2(now.getMinutes())}`
    }
    return toDateTimeLocalInput(new Date())
  }

  /** Converts a local YYYY-MM-DDTHH:mm input value to an ISO UTC string */
  const dateTimeLocalToIso = (localValue: string | null | undefined): string | null => {
    if (!localValue) return null
    const parsed = new Date(localValue)
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
  }

  /** Extracts local YYYY-MM-DD date key from a Date or ISO string */
  const toLocalDateKey = (value: Date | string): string => {
    const date = typeof value === 'string' ? new Date(value) : value
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
  }

  const transactionTypeLabel = (type: TransactionType | null | undefined): string => {
    switch (type) {
      case 'SALE':
        return 'Venta'
      case 'INCOME':
        return 'Ingreso'
      case 'USD_PURCHASE':
        return 'Compra USD'
      case 'USD_SALE':
        return 'Venta USD'
      case 'EXPENSE':
        return 'Gasto'
      case 'CASH_OUT':
        return 'Salida de Caja'
      default:
        return 'Movimiento'
    }
  }

  const paymentMethodLabel = (method: PaymentMethod | null | undefined): string => {
    switch (method) {
      case 'USD_CASH':
        return 'Efectivo USD'
      case 'VES_BANK':
        return 'Banco Bs.D'
      case 'MIXED':
        return 'Pago Mixto'
      default:
        return '—'
    }
  }

  const banknoteStatusLabel = (status: BanknoteStatus): string => {
    switch (status) {
      case 'IN_HAND':
        return 'En Caja'
      case 'SPENT':
        return 'Entregado'
      case 'COUNTERFEIT':
        return 'Falso'
    }
  }

  /** Integer-scaled rounding for money (2 decimal places) */
  const roundMoney2 = (value: number): number =>
    Number.isFinite(value) ? Math.round((value + Number.EPSILON) * 100) / 100 : 0

  /** Integer-scaled rounding for exchange rates (4 decimal places) */
  const roundRate4 = (value: number): number =>
    Number.isFinite(value) ? Math.round((value + Number.EPSILON) * 10000) / 10000 : 0

  return {
    formatUsd,
    formatVes,
    formatRate,
    formatDateTime,
    formatTimeOnly,
    toDateTimeLocalInput,
    dateParamToDateTimeLocal,
    dateKeyToDateTimeLocal: dateParamToDateTimeLocal,
    dateTimeLocalToIso,
    toLocalDateKey,
    roundMoney2,
    roundRate4,
    transactionTypeLabel,
    paymentMethodLabel,
    banknoteStatusLabel,
  }
}
