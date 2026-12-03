<script setup lang="ts">
import type {
  CategoryDto,
  CustomerDirectoryItemDto,
  ExchangeRateHistoryItemDto,
  PaginatedTransactionsResponse,
  PaymentMethod,
  TransactionDetailDto,
  TransactionType,
} from '~/types/database'

const props = withDefaults(
  defineProps<{
    title?: string
    defaultPageSize?: number
    showCalendarLink?: boolean
    showMovementsLink?: boolean
    compactFiltersDefault?: boolean
    customers: CustomerDirectoryItemDto[]
    exchangeRates: ExchangeRateHistoryItemDto[]
    categories?: CategoryDto[]
  }>(),
  {
    title: 'Historial de Movimientos',
    defaultPageSize: 10,
    showCalendarLink: false,
    showMovementsLink: false,
    compactFiltersDefault: false,
    categories: () => [],
  },
)

const emit = defineEmits<{
  mutated: []
}>()

const {
  formatUsd,
  formatVes,
  formatRate,
  formatDateTime,
  transactionTypeLabel,
  paymentMethodLabel,
} = useFormatters()

// Filters & pagination state
const page = ref(1)
const pageSize = ref(props.defaultPageSize)
const typeFilter = ref<'ALL' | 'INFLOW' | 'OUTFLOW' | 'TRANSFERS' | 'USD_PURCHASE' | 'USD_SALE'>('ALL')
const paymentMethodFilter = ref<'ALL' | PaymentMethod>('ALL')
const categoryFilter = ref<string>('ALL')
const fromDate = ref('')
const toDate = ref('')
const searchInput = ref('')
const debouncedSearch = ref('')
const filtersExpanded = ref(!props.compactFiltersDefault)

const categoryOptions = computed(() => {
  const defaults = [
    'Venta',
    'Ingreso de capital / base',
    'Cobro de fiado',
    'Otro ingreso',
    'Salario',
    'Proveedor / Mercancía',
    'Gasto operativo',
    'Servicios',
    'Retiro de efectivo',
    'Otro egreso',
  ]
  const extra = (props.categories ?? []).map((c) => c.name)
  return Array.from(new Set([...defaults, ...extra]))
})

let searchTimer: ReturnType<typeof setTimeout> | null = null
watch(searchInput, (value) => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    debouncedSearch.value = value.trim()
    page.value = 1
  }, 250)
})

// Reset to page 1 on any filter or pageSize change
watch([typeFilter, paymentMethodFilter, categoryFilter, fromDate, toDate, pageSize], () => {
  page.value = 1
})

const hasActiveFilters = computed(
  () =>
    typeFilter.value !== 'ALL' ||
    paymentMethodFilter.value !== 'ALL' ||
    categoryFilter.value !== 'ALL' ||
    fromDate.value !== '' ||
    toDate.value !== '' ||
    searchInput.value.trim() !== '',
)

function clearFilters() {
  typeFilter.value = 'ALL'
  paymentMethodFilter.value = 'ALL'
  categoryFilter.value = 'ALL'
  fromDate.value = ''
  toDate.value = ''
  searchInput.value = ''
  debouncedSearch.value = ''
  page.value = 1
}

const { data, pending, refresh } = await useFetch<PaginatedTransactionsResponse>(
  '/api/transactions',
  {
    query: computed(() => ({
      page: page.value,
      pageSize: pageSize.value,
      type: typeFilter.value === 'ALL' ? undefined : typeFilter.value,
      paymentMethod: paymentMethodFilter.value === 'ALL' ? undefined : paymentMethodFilter.value,
      category: categoryFilter.value === 'ALL' ? undefined : categoryFilter.value,
      from: fromDate.value || undefined,
      to: toDate.value || undefined,
      q: debouncedSearch.value || undefined,
    })),
  },
)

defineExpose({ refresh })

// CRUD modal state
const editingTransaction = ref<TransactionDetailDto | null>(null)
const deletingTransaction = ref<TransactionDetailDto | null>(null)
const isDeleting = ref(false)
const deleteError = ref<string | null>(null)

const totalRecords = computed(() => data.value?.total ?? 0)
const totalPages = computed(() => data.value?.totalPages ?? 1)

const rangeLabel = computed(() => {
  if (totalRecords.value === 0) return '0 registros'
  const start = (page.value - 1) * pageSize.value + 1
  const end = Math.min(page.value * pageSize.value, totalRecords.value)
  return `Mostrando ${start}–${end} de ${totalRecords.value}`
})

const visiblePageNumbers = computed<Array<number | 'ellipsis'>>(() => {
  const total = totalPages.value
  const current = page.value
  if (total <= 5) {
    return Array.from({ length: total }, (_, idx) => idx + 1)
  }

  const pages: Array<number | 'ellipsis'> = [1]
  if (current > 3) pages.push('ellipsis')

  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  for (let p = start; p <= end; p++) {
    pages.push(p)
  }

  if (current < total - 2) pages.push('ellipsis')
  pages.push(total)
  return pages
})

function goToPage(target: number) {
  if (target < 1 || target > totalPages.value || target === page.value) return
  page.value = target
}

function isInflow(type: TransactionType): boolean {
  return type === 'SALE' || type === 'INCOME'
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

async function handleTransactionUpdated() {
  await refresh()
  emit('mutated')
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
    if ((data.value?.items.length ?? 0) <= 1 && page.value > 1) {
      page.value -= 1
    }
    await refresh()
    emit('mutated')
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
  <section class="card space-y-4">
    <!-- Header row -->
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="min-w-0">
        <h2 class="text-base font-extrabold text-slate-900 dark:text-white sm:text-lg">
          {{ title }}
        </h2>
        <p class="text-xs text-slate-500 dark:text-slate-400">
          {{ pending ? 'Actualizando listado...' : rangeLabel }}
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="compactFiltersDefault"
          type="button"
          class="btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
          @click="filtersExpanded = !filtersExpanded"
        >
          {{ filtersExpanded ? 'Ocultar filtros' : 'Filtros' }}
          <span
            v-if="hasActiveFilters"
            class="h-2 w-2 rounded-full bg-emerald-500"
          />
        </button>

        <NuxtLink
          v-if="showMovementsLink"
          to="/movements"
          class="text-xs font-bold text-emerald-700 hover:underline dark:text-emerald-400"
        >
          Ver todos →
        </NuxtLink>

        <NuxtLink
          v-if="showCalendarLink"
          to="/calendar"
          class="text-xs font-bold text-emerald-700 hover:underline dark:text-emerald-400"
        >
          Ver Calendario →
        </NuxtLink>
      </div>
    </div>

    <!-- Filters Bar -->
    <div
      v-if="filtersExpanded"
      class="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50"
    >
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
        <!-- Text / serial search -->
        <div class="sm:col-span-2 lg:col-span-4">
          <label class="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Buscar (nombre, motivo o serial)
          </label>
          <input
            v-model="searchInput"
            type="text"
            placeholder="Ej: María, zapato o PF1234..."
            class="field-input min-h-[44px] py-2 text-sm"
          >
        </div>

        <!-- Type filter -->
        <div class="lg:col-span-2">
          <label class="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Tipo
          </label>
          <select v-model="typeFilter" class="field-input min-h-[44px] py-2 text-sm">
            <option value="ALL">Todos</option>
            <option value="INFLOW">Ingresos</option>
            <option value="OUTFLOW">Egresos</option>
            <option value="TRANSFERS">Transferencias (Bs ⇄ $)</option>
            <option value="USD_PURCHASE">Compra USD (Bs → $)</option>
            <option value="USD_SALE">Venta USD ($ → Bs)</option>
          </select>
        </div>

        <!-- Payment method / currency filter -->
        <div class="lg:col-span-2">
          <label class="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Moneda
          </label>
          <select v-model="paymentMethodFilter" class="field-input min-h-[44px] py-2 text-sm">
            <option value="ALL">Todas ($ y Bs)</option>
            <option value="USD_CASH">Dólares ($)</option>
            <option value="VES_BANK">Bolívares (Bs)</option>
            <option value="MIXED">Mixto ($ + Bs)</option>
          </select>
        </div>

        <!-- Category filter -->
        <div class="lg:col-span-2">
          <label class="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Categoría
          </label>
          <select v-model="categoryFilter" class="field-input min-h-[44px] py-2 text-sm">
            <option value="ALL">Todas</option>
            <option v-for="cat in categoryOptions" :key="cat" :value="cat">
              {{ cat }}
            </option>
          </select>
        </div>

        <!-- From date -->
        <div class="lg:col-span-1">
          <label class="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Desde
          </label>
          <input v-model="fromDate" type="date" class="field-input min-h-[44px] px-2 py-2 text-xs">
        </div>

        <!-- To date -->
        <div class="lg:col-span-1">
          <label class="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Hasta
          </label>
          <input v-model="toDate" type="date" class="field-input min-h-[44px] px-2 py-2 text-xs">
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div class="flex items-center gap-2">
          <label class="text-xs font-medium text-slate-500 dark:text-slate-400">
            Por página:
          </label>
          <select
            v-model.number="pageSize"
            class="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <option :value="10">10</option>
            <option :value="20">20</option>
            <option :value="50">50</option>
          </select>
        </div>

        <button
          v-if="hasActiveFilters"
          type="button"
          class="rounded-lg px-2.5 py-1 text-xs font-bold text-emerald-700 transition hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
          @click="clearFilters"
        >
          ✕ Limpiar filtros
        </button>
      </div>
    </div>

    <!-- Loading skeleton -->
    <div v-if="pending && !data" class="space-y-2.5">
      <div class="h-16 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
      <div class="h-16 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
      <div class="h-16 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
    </div>

    <!-- Empty state -->
    <div
      v-else-if="!data || data.items.length === 0"
      class="rounded-2xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400"
    >
      <p v-if="hasActiveFilters">
        No se encontraron movimientos con los filtros actuales.
      </p>
      <p v-else>
        Aún no hay movimientos registrados. Comienza registrando tu primer <strong>Ingreso</strong> en USD o Bs.D.
      </p>
      <button
        v-if="hasActiveFilters"
        type="button"
        class="btn-secondary mt-3 min-h-[38px] text-xs"
        @click="clearFilters"
      >
        Limpiar filtros
      </button>
    </div>

    <!-- Transactions list -->
    <div v-else class="divide-y divide-slate-100 dark:divide-slate-800">
      <article
        v-for="tx in data.items"
        :key="tx.id"
        class="flex flex-wrap items-start justify-between gap-3 py-3.5"
      >
        <div class="min-w-0 flex-1 space-y-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded-lg px-2 py-0.5 text-xs font-bold" :class="txBadgeClass(tx.transactionType)">
              {{ transactionTypeLabel(tx.transactionType) }}
            </span>
            <span
              v-if="tx.categoryName"
              class="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {{ tx.categoryName }}
            </span>
            <span class="text-xs font-medium text-slate-500 dark:text-slate-400">
              {{ paymentMethodLabel(tx.paymentMethod) }}
            </span>
            <span class="text-[11px] text-slate-400 dark:text-slate-500">
              · {{ formatDateTime(tx.createdAt) }}
            </span>
          </div>

          <p class="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
            {{ tx.customerName || 'Movimiento directo de caja / banco' }}
          </p>

          <p v-if="tx.description" class="text-xs text-slate-600 dark:text-slate-300">
            {{ tx.description }}
          </p>

          <p
            v-if="tx.appliedRate"
            class="text-xs font-semibold text-blue-700 dark:text-blue-300"
          >
            Tasa {{ tx.appliedRate.currencyCode }}: {{ formatRate(tx.appliedRate.rateValue) }} Bs.D
          </p>

          <!-- Compact banknote serial chips -->
          <div v-if="tx.banknotes && tx.banknotes.length > 0" class="flex flex-wrap gap-1 pt-0.5">
            <span
              v-for="note in tx.banknotes.slice(0, 4)"
              :key="note.id"
              class="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <span class="text-emerald-700 dark:text-emerald-400">${{ note.denomination }}</span>
              {{ note.serialNumber }}
            </span>
            <span
              v-if="tx.banknotes.length > 4"
              class="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400"
            >
              +{{ tx.banknotes.length - 4 }} más
            </span>
          </div>
        </div>

        <!-- Amounts + Edit/Delete -->
        <div class="flex shrink-0 flex-col items-end gap-1.5">
          <div class="text-right">
            <p
              v-if="tx.amountUsd > 0"
              class="text-sm font-extrabold sm:text-base"
              :class="
                isInflow(tx.transactionType) || tx.transactionType === 'USD_PURCHASE'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              "
            >
              {{ isInflow(tx.transactionType) || tx.transactionType === 'USD_PURCHASE' ? '+' : '-' }}
              {{ formatUsd(tx.amountUsd) }}
            </p>
            <p
              v-if="tx.amountVes > 0"
              class="text-sm font-bold"
              :class="
                isInflow(tx.transactionType) || tx.transactionType === 'USD_SALE'
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-rose-600 dark:text-rose-400'
              "
            >
              {{ isInflow(tx.transactionType) || tx.transactionType === 'USD_SALE' ? '+' : '-' }}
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
              class="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              @click="editingTransaction = tx"
            >
              <svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
              Editar
            </button>
            <button
              type="button"
              class="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:bg-rose-500/20 dark:text-rose-300"
              @click="deletingTransaction = tx; deleteError = null"
            >
              <svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              Eliminar
            </button>
          </div>
        </div>
      </article>
    </div>

    <!-- Pagination Footer -->
    <div
      v-if="totalRecords > 0"
      class="flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800 sm:flex-row"
    >
      <div class="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>{{ rangeLabel }}</span>
        <span>·</span>
        <span>Página {{ page }} de {{ totalPages }}</span>
      </div>

      <div class="flex flex-wrap items-center justify-center gap-1.5">
        <button
          type="button"
          class="btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
          :disabled="page <= 1 || pending"
          @click="goToPage(page - 1)"
        >
          ← Anterior
        </button>

        <template v-for="(item, idx) in visiblePageNumbers" :key="`${item}-${idx}`">
          <span
            v-if="item === 'ellipsis'"
            class="px-1.5 text-xs font-bold text-slate-400"
          >
            …
          </span>
          <button
            v-else
            type="button"
            class="min-h-[38px] min-w-[38px] rounded-xl px-2.5 text-xs font-bold transition"
            :class="
              item === page
                ? 'bg-emerald-600 text-white shadow-sm dark:bg-emerald-500 dark:text-slate-950'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            "
            :disabled="pending"
            @click="goToPage(item)"
          >
            {{ item }}
          </button>
        </template>

        <button
          type="button"
          class="btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
          :disabled="page >= totalPages || pending"
          @click="goToPage(page + 1)"
        >
          Siguiente →
        </button>
      </div>
    </div>

    <!-- CRUD Modals -->
    <EditTransactionModal
      :open="Boolean(editingTransaction)"
      :transaction="editingTransaction"
      :customers="customers"
      :exchange-rates="exchangeRates"
      @close="editingTransaction = null"
      @saved="handleTransactionUpdated"
    />

    <ConfirmDeleteModal
      :open="Boolean(deletingTransaction)"
      title="Eliminar movimiento"
      :message="
        deletingTransaction
          ? `¿Estás seguro de eliminar este movimiento (${transactionTypeLabel(deletingTransaction.transactionType)})? Los saldos en efectivo USD y banco Bs.D se recalcularán automáticamente.`
          : ''
      "
      :is-deleting="isDeleting"
      :error-message="deleteError"
      @cancel="deletingTransaction = null; deleteError = null"
      @confirm="confirmDeleteTransaction"
    />
  </section>
</template>
