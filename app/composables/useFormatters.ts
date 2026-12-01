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

  const transactionTypeLabel = (type: TransactionType | null | undefined): string => {
    switch (type) {
      case 'SALE':
        return 'Venta'
      case 'USD_PURCHASE':
        return 'Compra USD'
      case 'EXPENSE':
        return 'Gasto'
      case 'CASH_OUT':
        return 'Salida de Caja'
      case 'OPENING_BALANCE':
        return 'Saldo Inicial'
      case 'ADJUSTMENT':
        return 'Ajuste'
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

  return {
    formatUsd,
    formatVes,
    formatRate,
    formatDateTime,
    transactionTypeLabel,
    paymentMethodLabel,
    banknoteStatusLabel,
  }
}
