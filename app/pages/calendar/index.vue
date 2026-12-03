<script setup lang="ts">
import type {
  CustomerDirectoryItemDto,
  ExchangeRateHistoryItemDto,
  PaginatedTransactionsResponse,
  TransactionDetailDto,
  TransactionType,
} from '~/types/database'

const {
  formatUsd,
  formatVes,
  formatRate,
  formatTimeOnly,
  toLocalDateKey,
  transactionTypeLabel,
  paymentMethodLabel,
} = useFormatters()
const { dataVersion } = useOperationModals()

const historyPanelRef = ref<{ refresh: () => Promise<void> } | null>(null)

const now = new Date()
const currentYear = ref(now.getFullYear())
const currentMonth = ref(now.getMonth()) // 0-11
const selectedDateKey = ref(toLocalDateKey(now))
const viewMode = ref<'calendar' | 'list'>('calendar')

// CRUD modals state (for calendar day detail)
const editingTransaction = ref<TransactionDetailDto | null>(null)
const deletingTransaction = ref<TransactionDetailDto | null>(null)
const isDeleting = ref(false)
const deleteError = ref<string | null>(null)

const monthParam = computed(
  () => `${currentYear.value}-${String(currentMonth.value + 1).padStart(2, '0')}`,
)

const monthLabel = computed(() => {
  const date = new Date(currentYear.value, currentMonth.value, 1)
  return new Intl.DateTimeFormat('es-VE', { month: 'long', year: 'numeric' }).format(date)
})

const [{ data: txData, refresh: refreshTransactions }, { data: customersData, refresh: refreshCustomers }, { data: ratesData, refresh: refreshRates }] =
  await Promise.all([
    useFetch<PaginatedTransactionsResponse>('/api/transactions', {
      query: computed(() => ({ month: monthParam.value, limit: 1000 })),
    }),
    useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
    useFetch<{ items: ExchangeRateHistoryItemDto[] }>('/api/exchange-rates'),
  ])

watch(dataVersion, () => {
  refreshTransactions()
  refreshCustomers()
  refreshRates()
  historyPanelRef.value?.refresh()
})

function isInflowType(type: TransactionType) {
  return type === 'SALE' || type === 'INCOME'
}

function isOutflowType(type: TransactionType) {
  return type === 'EXPENSE' || type === 'CASH_OUT'
}

interface DaySummary {
  dateKey: string
  dayNumber: number
  isCurrentMonth: boolean
  isToday: boolean
  inflowUsd: number
  inflowVes: number
  outflowUsd: number
  outflowVes: number
  purchaseUsd: number
  purchaseVes: number
  saleUsd: number
  saleVes: number
  transferCount: number
  transactions: TransactionDetailDto[]
}

const transactionsByDate = computed(() => {
  const map = new Map<string, TransactionDetailDto[]>()
  for (const tx of txData.value?.items ?? []) {
    const key = toLocalDateKey(tx.createdAt)
    const list = map.get(key)
    if (list) list.push(tx)
    else map.set(key, [tx])
  }
  return map
})

const currentMonthTransactions = computed(() => {
  const prefix = monthParam.value
  return (txData.value?.items ?? []).filter((tx) => toLocalDateKey(tx.createdAt).startsWith(prefix))
})

const monthStats = computed(() => {
  let inflowUsd = 0
  let inflowVes = 0
  let outflowUsd = 0
  let outflowVes = 0
  let purchaseUsd = 0
  let purchaseVes = 0
  let saleUsd = 0
  let saleVes = 0
  let transferCount = 0

  for (const tx of currentMonthTransactions.value) {
    if (isInflowType(tx.transactionType)) {
      inflowUsd += tx.amountUsd - tx.changeUsd
      inflowVes += tx.amountVes - tx.changeVes
    } else if (isOutflowType(tx.transactionType)) {
      outflowUsd += tx.amountUsd
      outflowVes += tx.amountVes
    } else if (tx.transactionType === 'USD_PURCHASE') {
      purchaseUsd += Math.max(0, tx.amountUsd - tx.changeUsd)
      purchaseVes += tx.amountVes + tx.changeVes
      transferCount += 1
    } else if (tx.transactionType === 'USD_SALE') {
      saleUsd += Math.max(0, tx.amountUsd - tx.changeUsd)
      saleVes += Math.max(0, tx.amountVes - tx.changeVes)
      transferCount += 1
    }
  }

  return {
    inflowUsd,
    inflowVes,
    outflowUsd,
    outflowVes,
    purchaseUsd,
    purchaseVes,
    saleUsd,
    saleVes,
    transferCount,
  }
})

const weekDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

const calendarCells = computed<DaySummary[]>(() => {
  const firstDayOfMonth = new Date(currentYear.value, currentMonth.value, 1)
  const daysInMonth = new Date(currentYear.value, currentMonth.value + 1, 0).getDate()
  const startWeekday = (firstDayOfMonth.getDay() + 6) % 7
  const todayKey = toLocalDateKey(new Date())

  const cells: DaySummary[] = []
  const totalSlots = Math.ceil((startWeekday + daysInMonth) / 7) * 7

  for (let i = 0; i < totalSlots; i++) {
    const dayOffset = i - startWeekday + 1
    const date = new Date(currentYear.value, currentMonth.value, dayOffset)
    const dateKey = toLocalDateKey(date)
    const isCurrentMonth = date.getMonth() === currentMonth.value
    const dayTxs = transactionsByDate.value.get(dateKey) ?? []

    let inflowUsd = 0
    let inflowVes = 0
    let outflowUsd = 0
    let outflowVes = 0
    let purchaseUsd = 0
    let purchaseVes = 0
    let saleUsd = 0
    let saleVes = 0
    let transferCount = 0

    for (const tx of dayTxs) {
      if (isInflowType(tx.transactionType)) {
        inflowUsd += tx.amountUsd - tx.changeUsd
        inflowVes += tx.amountVes - tx.changeVes
      } else if (isOutflowType(tx.transactionType)) {
        outflowUsd += tx.amountUsd
        outflowVes += tx.amountVes
      } else if (tx.transactionType === 'USD_PURCHASE') {
        purchaseUsd += Math.max(0, tx.amountUsd - tx.changeUsd)
        purchaseVes += tx.amountVes + tx.changeVes
        transferCount += 1
      } else if (tx.transactionType === 'USD_SALE') {
        saleUsd += Math.max(0, tx.amountUsd - tx.changeUsd)
        saleVes += Math.max(0, tx.amountVes - tx.changeVes)
        transferCount += 1
      }
    }

    cells.push({
      dateKey,
      dayNumber: date.getDate(),
      isCurrentMonth,
      isToday: dateKey === todayKey,
      inflowUsd,
      inflowVes,
      outflowUsd,
      outflowVes,
      purchaseUsd,
      purchaseVes,
      saleUsd,
      saleVes,
      transferCount,
      transactions: dayTxs,
    })
  }

  return cells
})

const selectedDayTransactions = computed(
  () => transactionsByDate.value.get(selectedDateKey.value) ?? [],
)

const selectedDatePretty = computed(() => {
  const [y, m, d] = selectedDateKey.value.split('-').map(Number)
  if (!y || !m || !d) return selectedDateKey.value
  return new Intl.DateTimeFormat('es-VE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(y, m - 1, d))
})

function prevMonth() {
  if (currentMonth.value === 0) {
    currentMonth.value = 11
    currentYear.value -= 1
  } else {
    currentMonth.value -= 1
  }
}

function nextMonth() {
  if (currentMonth.value === 11) {
    currentMonth.value = 0
    currentYear.value += 1
  } else {
    currentMonth.value += 1
  }
}

function goToday() {
  const today = new Date()
  currentYear.value = today.getFullYear()
  currentMonth.value = today.getMonth()
  selectedDateKey.value = toLocalDateKey(today)
}

function selectDay(cell: DaySummary) {
  selectedDateKey.value = cell.dateKey
  if (!cell.isCurrentMonth) {
    const [y, m] = cell.dateKey.split('-').map(Number)
    if (y && m) {
      currentYear.value = y
      currentMonth.value = m - 1
    }
  }
}

function txBadgeClass(type: TransactionType): string {
  switch (type) {
    case 'SALE':
    case 'INCOME':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
    case 'USD_PURCHASE':
      return 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
    case 'USD_SALE':
      return 'bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300'
    case 'CASH_OUT':
    case 'EXPENSE':
      return 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
  }
}

async function confirmDeleteTransaction() {
  if (!deletingTransaction.value) return
  isDeleting.value = true
  deleteError.value = null

  try {
    await $fetch(`/api/transactions/${deletingTransaction.value.id}`, {
      method: 'DELETE',
    })
    deletingTransaction.value = null
    await refreshTransactions()
  } catch (err: unknown) {
    deleteError.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo eliminar el movimiento.'
  } finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <div class="space-y-5">
    <!-- Title & Mode Switcher -->
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div class="min-w-0">
        <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">
          Calendario y Movimientos
        </h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Revisa ingresos, egresos y transferencias entre cuentas por fecha, o explora el historial completo con paginación y filtros.
        </p>
      </div>

      <div class="inline-flex rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
        <button
          type="button"
          class="min-h-[40px] flex-1 rounded-lg px-4 py-1.5 text-xs font-bold transition sm:flex-none sm:text-sm"
          :class="
            viewMode === 'calendar'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
              : 'text-slate-600 dark:text-slate-300'
          "
          @click="viewMode = 'calendar'"
        >
          Calendario
        </button>
        <button
          type="button"
          class="min-h-[40px] flex-1 rounded-lg px-4 py-1.5 text-xs font-bold transition sm:flex-none sm:text-sm"
          :class="
            viewMode === 'list'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
              : 'text-slate-600 dark:text-slate-300'
          "
          @click="viewMode = 'list'"
        >
          Lista Paginada
        </button>
      </div>
    </div>

    <!-- Discreet Module Mini-Tutorial -->
    <ModuleHelpBanner
      storage-key="calendario"
      title="¿Cómo usar el Calendario?"
      summary="Mira de un vistazo qué días entraron ventas, salieron gastos o compraste dólares."
      :tips="[
        'Toca cualquier día del calendario para ver el detalle de ese día y editar o eliminar movimientos.',
        'También puedes agregar un ingreso, egreso o transferencia directamente con la fecha de ese día.',
      ]"
    />

    <!-- ================================================================ -->
    <!-- CALENDAR MODE                                                    -->
    <!-- ================================================================ -->
    <template v-if="viewMode === 'calendar'">
      <!-- Monthly KPI Strip -->
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div class="card border-emerald-200 bg-emerald-50/60 py-3.5 dark:border-emerald-500/30 dark:bg-emerald-500/10">
          <p class="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
            Ingresos del Mes
          </p>
          <p class="mt-1 text-xl font-extrabold text-emerald-900 dark:text-emerald-200">
            {{ formatUsd(monthStats.inflowUsd) }}
          </p>
          <p class="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {{ formatVes(monthStats.inflowVes) }}
          </p>
        </div>

        <div class="card border-rose-200 bg-rose-50/60 py-3.5 dark:border-rose-500/30 dark:bg-rose-500/10">
          <p class="text-xs font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-400">
            Egresos del Mes
          </p>
          <p class="mt-1 text-xl font-extrabold text-rose-900 dark:text-rose-200">
            {{ formatUsd(monthStats.outflowUsd) }}
          </p>
          <p class="text-xs font-semibold text-rose-700 dark:text-rose-300">
            {{ formatVes(monthStats.outflowVes) }}
          </p>
        </div>

        <div class="card border-blue-200 bg-blue-50/60 py-3.5 dark:border-blue-500/30 dark:bg-blue-500/10">
          <p class="text-xs font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-400">
            Transferencias ({{ monthStats.transferCount }})
          </p>
          <p class="mt-1 text-xl font-extrabold text-blue-900 dark:text-blue-200">
            +{{ formatUsd(monthStats.purchaseUsd) }}
            <span v-if="monthStats.saleUsd > 0" class="text-sm font-bold text-cyan-700 dark:text-cyan-300">
              / -{{ formatUsd(monthStats.saleUsd) }}
            </span>
          </p>
          <p class="text-xs font-semibold text-blue-700 dark:text-blue-300">
            Compra: {{ formatVes(monthStats.purchaseVes) }}
            <span v-if="monthStats.saleVes > 0"> · Venta: {{ formatVes(monthStats.saleVes) }}</span>
          </p>
        </div>
      </div>

      <!-- Month Selector + Calendar Grid -->
      <section class="card space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-lg font-extrabold capitalize text-slate-900 dark:text-white">
            {{ monthLabel }}
          </h2>
          <div class="flex items-center gap-1.5">
            <button type="button" class="btn-secondary min-h-[38px] px-3 py-1.5 text-xs" @click="prevMonth">
              ← Ant.
            </button>
            <button type="button" class="btn-secondary min-h-[38px] px-3 py-1.5 text-xs" @click="goToday">
              Hoy
            </button>
            <button type="button" class="btn-secondary min-h-[38px] px-3 py-1.5 text-xs" @click="nextMonth">
              Sig. →
            </button>
          </div>
        </div>

        <!-- Legend -->
        <div class="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Ingresos
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-full bg-rose-500" /> Egresos
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-full bg-blue-500" /> Transferencias
          </span>
        </div>

        <!-- Weekday headers -->
        <div class="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
          <div v-for="day in weekDays" :key="day" class="py-1">{{ day }}</div>
        </div>

        <!-- Days grid -->
        <div class="grid grid-cols-7 gap-1 sm:gap-2">
          <button
            v-for="cell in calendarCells"
            :key="cell.dateKey"
            type="button"
            class="flex min-h-[68px] flex-col items-start justify-between rounded-xl border p-1.5 text-left transition sm:min-h-[92px] sm:p-2"
            :class="[
              selectedDateKey === cell.dateKey
                ? 'border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-500/30 dark:border-emerald-400 dark:bg-emerald-500/15'
                : cell.isToday
                  ? 'border-blue-400 bg-blue-50/40 dark:border-blue-500/60 dark:bg-blue-500/10'
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700',
              !cell.isCurrentMonth ? 'opacity-40' : '',
            ]"
            @click="selectDay(cell)"
          >
            <div class="flex w-full items-center justify-between">
              <span
                class="text-xs font-extrabold sm:text-sm"
                :class="
                  cell.isToday
                    ? 'text-blue-700 dark:text-blue-400'
                    : 'text-slate-900 dark:text-slate-100'
                "
              >
                {{ cell.dayNumber }}
              </span>
              <span
                v-if="cell.transactions.length > 0"
                class="hidden rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300 sm:inline"
              >
                {{ cell.transactions.length }}
              </span>
            </div>

            <div class="mt-1 flex w-full flex-col gap-0.5">
              <!-- Mobile dots -->
              <div class="flex flex-wrap gap-1 sm:hidden">
                <span
                  v-if="cell.inflowUsd > 0 || cell.inflowVes > 0"
                  class="h-2 w-2 rounded-full bg-emerald-500"
                />
                <span
                  v-if="cell.outflowUsd > 0 || cell.outflowVes > 0"
                  class="h-2 w-2 rounded-full bg-rose-500"
                />
                <span
                  v-if="cell.transferCount > 0"
                  class="h-2 w-2 rounded-full bg-blue-500"
                />
              </div>

              <!-- Desktop concise amounts -->
              <div class="hidden w-full flex-col gap-0.5 sm:flex">
                <span
                  v-if="cell.inflowUsd > 0 || cell.inflowVes > 0"
                  class="truncate rounded bg-emerald-100/80 px-1 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                >
                  +{{ cell.inflowUsd > 0 ? `$${cell.inflowUsd.toFixed(0)}` : '' }}
                  {{ cell.inflowVes > 0 ? `Bs.${Math.round(cell.inflowVes)}` : '' }}
                </span>
                <span
                  v-if="cell.outflowUsd > 0 || cell.outflowVes > 0"
                  class="truncate rounded bg-rose-100/80 px-1 py-0.5 text-[10px] font-bold text-rose-800 dark:bg-rose-500/20 dark:text-rose-300"
                >
                  -{{ cell.outflowUsd > 0 ? `$${cell.outflowUsd.toFixed(0)}` : '' }}
                  {{ cell.outflowVes > 0 ? `Bs.${Math.round(cell.outflowVes)}` : '' }}
                </span>
                <span
                  v-if="cell.purchaseUsd > 0"
                  class="truncate rounded bg-blue-100/80 px-1 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-500/20 dark:text-blue-300"
                >
                  Compra ${{ cell.purchaseUsd.toFixed(0) }}
                </span>
                <span
                  v-if="cell.saleUsd > 0"
                  class="truncate rounded bg-cyan-100/80 px-1 py-0.5 text-[10px] font-bold text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300"
                >
                  Venta ${{ cell.saleUsd.toFixed(0) }}
                </span>
              </div>
            </div>
          </button>
        </div>
      </section>

      <!-- Selected Day Detail Panel -->
      <section class="card space-y-4">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Operaciones del día seleccionado
            </p>
            <h2 class="text-lg font-extrabold capitalize text-slate-900 dark:text-white">
              {{ selectedDatePretty }}
            </h2>
          </div>

          <div class="flex flex-wrap gap-2">
            <NuxtLink
              :to="{ path: '/sales/new', query: { date: selectedDateKey } }"
              class="btn-primary min-h-[40px] px-3.5 py-1.5 text-xs"
            >
              + Ingreso
            </NuxtLink>
            <NuxtLink
              :to="{ path: '/cash-out/new', query: { date: selectedDateKey } }"
              class="btn-secondary min-h-[40px] px-3.5 py-1.5 text-xs"
            >
              − Egreso
            </NuxtLink>
            <NuxtLink
              :to="{ path: '/transfers/new', query: { date: selectedDateKey } }"
              class="btn-secondary min-h-[40px] px-3.5 py-1.5 text-xs"
            >
              ⇄ Transferencia
            </NuxtLink>
          </div>
        </div>

        <div
          v-if="selectedDayTransactions.length === 0"
          class="rounded-2xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400"
        >
          No hay movimientos registrados el {{ selectedDateKey }}.
        </div>

        <div v-else class="space-y-3">
          <article
            v-for="tx in selectedDayTransactions"
            :key="tx.id"
            class="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50"
          >
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="rounded-lg px-2.5 py-0.5 text-xs font-bold" :class="txBadgeClass(tx.transactionType)">
                    {{ transactionTypeLabel(tx.transactionType) }}
                  </span>
                  <span class="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {{ paymentMethodLabel(tx.paymentMethod) }} · {{ formatTimeOnly(tx.createdAt) }}
                  </span>
                </div>

                <p class="text-sm font-bold text-slate-900 dark:text-white">
                  {{ tx.customerName || 'Operación directa de caja / banco' }}
                </p>

                <p v-if="tx.description" class="text-xs text-slate-600 dark:text-slate-300">
                  {{ tx.description }}
                </p>

                <div
                  v-if="tx.transactionType === 'USD_PURCHASE'"
                  class="mt-1 inline-flex flex-wrap items-center gap-2 rounded-xl bg-blue-100/70 px-2.5 py-1 text-xs font-bold text-blue-900 dark:bg-blue-500/20 dark:text-blue-200"
                >
                  <span>Recibidos: {{ formatUsd(tx.amountUsd) }}</span>
                  <span>·</span>
                  <span>Enviados: {{ formatVes(tx.amountVes) }}</span>
                  <template v-if="tx.appliedRate">
                    <span>·</span>
                    <span>
                      Tasa {{ tx.appliedRate.currencyCode }}: {{ formatRate(tx.appliedRate.rateValue) }} Bs.D
                    </span>
                  </template>
                </div>

                <div
                  v-else-if="tx.transactionType === 'USD_SALE'"
                  class="mt-1 inline-flex flex-wrap items-center gap-2 rounded-xl bg-cyan-100/70 px-2.5 py-1 text-xs font-bold text-cyan-900 dark:bg-cyan-500/20 dark:text-cyan-200"
                >
                  <span>Entregados: {{ formatUsd(tx.amountUsd) }}</span>
                  <span>·</span>
                  <span>Recibidos: {{ formatVes(tx.amountVes) }}</span>
                  <template v-if="tx.appliedRate">
                    <span>·</span>
                    <span>
                      Tasa {{ tx.appliedRate.currencyCode }}: {{ formatRate(tx.appliedRate.rateValue) }} Bs.D
                    </span>
                  </template>
                </div>
              </div>

              <div class="flex flex-col items-end gap-2">
                <div class="text-right">
                  <p
                    v-if="tx.amountUsd > 0"
                    class="text-base font-extrabold"
                    :class="
                      isInflowType(tx.transactionType) || tx.transactionType === 'USD_PURCHASE'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    "
                  >
                    {{ isInflowType(tx.transactionType) || tx.transactionType === 'USD_PURCHASE' ? '+' : '-' }}
                    {{ formatUsd(tx.amountUsd) }}
                  </p>
                  <p
                    v-if="tx.amountVes > 0"
                    class="text-sm font-bold"
                    :class="
                      isInflowType(tx.transactionType) || tx.transactionType === 'USD_SALE'
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-600 dark:text-rose-400'
                    "
                  >
                    {{ isInflowType(tx.transactionType) || tx.transactionType === 'USD_SALE' ? '+' : '-' }}
                    {{ formatVes(tx.amountVes) }}
                  </p>
                  <p
                    v-if="tx.changeUsd > 0 || tx.changeVes > 0"
                    class="text-[11px] font-semibold text-amber-600 dark:text-amber-400"
                  >
                    Vuelto:
                    <span v-if="tx.changeUsd > 0">
                      {{
                        tx.transactionType === 'USD_SALE' ||
                        tx.transactionType === 'EXPENSE' ||
                        tx.transactionType === 'CASH_OUT'
                          ? '+'
                          : '-'
                      }}{{ formatUsd(tx.changeUsd) }}
                    </span>
                    <span v-if="tx.changeVes > 0" class="ml-1">-{{ formatVes(tx.changeVes) }}</span>
                  </p>
                </div>

                <div class="flex items-center gap-1.5">
                  <button
                    type="button"
                    class="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    @click="editingTransaction = tx"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    class="inline-flex min-h-[34px] items-center gap-1 rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:bg-rose-500/20 dark:text-rose-300"
                    @click="deletingTransaction = tx; deleteError = null"
                  >
                    Eliminar
                  </button>
                </div>
              </div>
            </div>
          </article>
        </div>
      </section>
    </template>

    <!-- ================================================================ -->
    <!-- PAGINATED & FILTERABLE FULL LIST MODE                            -->
    <!-- ================================================================ -->
    <TransactionsHistoryPanel
      v-else
      ref="historyPanelRef"
      title="Historial Completo de Movimientos"
      :default-page-size="20"
      :compact-filters-default="false"
      :customers="customersData?.items ?? []"
      :exchange-rates="ratesData?.items ?? []"
      @mutated="refreshTransactions()"
    />

    <!-- Edit & Delete Modals (Calendar Day Detail) -->
    <EditTransactionModal
      :open="Boolean(editingTransaction)"
      :transaction="editingTransaction"
      :customers="customersData?.items ?? []"
      :exchange-rates="ratesData?.items ?? []"
      @close="editingTransaction = null"
      @saved="refreshTransactions()"
    />

    <ConfirmDeleteModal
      :open="Boolean(deletingTransaction)"
      title="Eliminar movimiento"
      :message="
        deletingTransaction
          ? `¿Estás seguro de eliminar este movimiento (${transactionTypeLabel(deletingTransaction.transactionType)})? Los saldos en USD, Bs.D y billetes asociados se recalcularán automáticamente.`
          : ''
      "
      :is-deleting="isDeleting"
      :error-message="deleteError"
      @cancel="deletingTransaction = null; deleteError = null"
      @confirm="confirmDeleteTransaction"
    />
  </div>
</template>
