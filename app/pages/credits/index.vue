<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { CreditDetailDto, CreditsListResponse } from '~/types/database'

const { formatUsd, formatVes, formatRate, formatDateTime } = useFormatters()
const { dataVersion, openCreditPaymentModal } = useOperationModals()

const statusFilter = ref<'PENDING' | 'OVERDUE' | 'PAID' | 'ALL'>('PENDING')
const searchInput = ref('')
const debouncedSearch = ref('')
let searchTimer: ReturnType<typeof setTimeout> | null = null

watch(searchInput, (val) => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    debouncedSearch.value = val.trim()
  }, 220)
})

const { data, pending, refresh } = await useFetch<CreditsListResponse>('/api/credits', {
  query: computed(() => ({
    status: statusFilter.value,
    q: debouncedSearch.value || undefined,
  })),
})

watch(dataVersion, () => {
  refresh()
})

const expandedCreditId = ref<string | null>(null)
const deletingCredit = ref<CreditDetailDto | null>(null)
const isDeleting = ref(false)
const deleteError = ref<string | null>(null)

function toggleExpand(id: string) {
  expandedCreditId.value = expandedCreditId.value === id ? null : id
}

function formatCreditAmount(amount: number, currency: 'USD' | 'VES'): string {
  return currency === 'USD' ? formatUsd(amount) : formatVes(amount)
}

function formatDateKey(dateKey: string | null): string {
  if (!dateKey) return '—'
  const [y, m, d] = dateKey.split('-').map(Number)
  if (!y || !m || !d) return dateKey
  return new Intl.DateTimeFormat('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(y, m - 1, d))
}

function creditStatusBadge(credit: CreditDetailDto): { label: string; cls: string } {
  if (credit.status === 'PAID') {
    return {
      label: 'Pagado',
      cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
    }
  }
  if (credit.isOverdue) {
    return {
      label: `Vencido (${credit.overdueInstallmentsCount})`,
      cls: 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300',
    }
  }
  if (credit.status === 'PARTIAL') {
    return {
      label: 'En cuotas / Parcial',
      cls: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300',
    }
  }
  return {
    label: 'Pendiente',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  }
}

function progressPercent(credit: CreditDetailDto): number {
  if (credit.principalAmount <= 0) return 0
  return Math.min(100, Math.round((credit.paidAmount / credit.principalAmount) * 100))
}

async function confirmDeleteCredit() {
  if (!deletingCredit.value) return
  isDeleting.value = true
  deleteError.value = null
  try {
    await $fetch(`/api/credits/${deletingCredit.value.id}`, { method: 'DELETE' })
    deletingCredit.value = null
    await refresh()
  } catch (err: unknown) {
    deleteError.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo eliminar el fiado.'
  } finally {
    isDeleting.value = false
  }
}

const filterTabs: Array<{ value: 'PENDING' | 'OVERDUE' | 'PAID' | 'ALL'; label: string }> = [
  { value: 'PENDING', label: 'Pendientes' },
  { value: 'OVERDUE', label: 'Vencidos' },
  { value: 'PAID', label: 'Pagados' },
  { value: 'ALL', label: 'Todos' },
]
</script>

<template>
  <div class="space-y-5 sm:space-y-6">
    <!-- Top Header -->
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div class="min-w-0">
        <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">
          Fiados y Deudores
        </h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Control de créditos, plan de cuotas, brecha cambiaria entre pagos y alertas de reposición.
        </p>
      </div>

      <NuxtLink
        to="/credits/new"
        class="btn-primary min-h-[48px] shrink-0 text-sm sm:text-base"
      >
        + Registrar Fiado
      </NuxtLink>
    </div>

    <ModuleHelpBanner
      storage-key="fiados"
      title="¿Cómo funciona el módulo de Fiados?"
      summary="Aquí controlas quién te debe plata, cuántas cuotas faltan y cómo cambia el valor frente a la tasa del dólar."
      :tips="[
        'Toca + Registrar Abono / Cuota cuando una persona te pague: la plata entra directo a tu caja ($) o banco (Bs).',
        'Pulsa Ver cuotas y brecha para ver el calendario de cuotas y cuánto varió la tasa entre cada pago.',
      ]"
    />

    <!-- Smart Devaluation & USD Purchase Alerts -->
    <SmartAlertsBanner :alerts="data?.alerts ?? []" />

    <!-- KPI Summary Strip -->
    <div v-if="data" class="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div
        class="card border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-500/10"
      >
        <p class="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          Total por Cobrar (Equiv. USD)
        </p>
        <p class="mt-1.5 text-2xl font-extrabold text-emerald-900 dark:text-emerald-200 sm:text-3xl">
          {{ formatUsd(data.summary.totalRemainingUsdEquivalent) }}
        </p>
        <p class="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          En USD: {{ formatUsd(data.summary.totalRemainingUsd) }} · En Bs:
          {{ formatVes(data.summary.totalRemainingVes) }}
        </p>
      </div>

      <div class="card">
        <p class="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Deudores Activos
        </p>
        <p class="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white sm:text-3xl">
          {{ data.summary.activeDebtorsCount }}
        </p>
        <p class="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
          {{ data.summary.openCreditsCount }} fiado(s) con saldo pendiente
        </p>
      </div>

      <div
        class="card"
        :class="
          data.summary.overdueCreditsCount > 0
            ? 'border-rose-300 bg-rose-50/70 dark:border-rose-500/40 dark:bg-rose-500/10'
            : ''
        "
      >
        <p
          class="text-xs font-bold uppercase tracking-wider"
          :class="
            data.summary.overdueCreditsCount > 0
              ? 'text-rose-700 dark:text-rose-400'
              : 'text-slate-500 dark:text-slate-400'
          "
        >
          Fiados con Cuotas Vencidas
        </p>
        <p
          class="mt-1.5 text-2xl font-extrabold sm:text-3xl"
          :class="
            data.summary.overdueCreditsCount > 0
              ? 'text-rose-700 dark:text-rose-300'
              : 'text-slate-900 dark:text-white'
          "
        >
          {{ data.summary.overdueCreditsCount }}
        </p>
        <p class="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
          {{
            data.summary.latestReferenceRate
              ? `Tasa ref. actual: ${formatRate(data.summary.latestReferenceRate)} Bs/$`
              : 'Sincroniza tasa en el Resumen'
          }}
        </p>
      </div>
    </div>

    <!-- Filter & Search Bar -->
    <section class="card space-y-3">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="tab in filterTabs"
            :key="tab.value"
            type="button"
            class="min-h-[42px] rounded-xl px-3.5 py-2 text-xs font-extrabold transition sm:text-sm"
            :class="
              statusFilter === tab.value
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            "
            @click="statusFilter = tab.value"
          >
            {{ tab.label }}
          </button>
        </div>

        <input
          v-model="searchInput"
          type="text"
          placeholder="Buscar por deudor, teléfono o motivo..."
          class="field-input min-h-[44px] text-sm sm:max-w-xs"
        >
      </div>
    </section>

    <!-- Loading skeleton -->
    <div v-if="pending && !data" class="space-y-3">
      <div class="h-36 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
      <div class="h-36 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
    </div>

    <!-- Empty state -->
    <section
      v-else-if="!data || data.items.length === 0"
      class="card py-12 text-center"
    >
      <p class="text-base font-bold text-slate-700 dark:text-slate-200">
        No hay fiados en esta vista.
      </p>
      <p class="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Registra ventas o préstamos a crédito para controlar cuotas, vencimientos y brecha cambiaria.
      </p>
      <NuxtLink
        to="/credits/new"
        class="btn-primary mt-4 inline-flex min-h-[46px]"
      >
        + Registrar Primer Fiado
      </NuxtLink>
    </section>

    <!-- Credits List -->
    <div v-else class="space-y-4">
      <article
        v-for="credit in data.items"
        :key="credit.id"
        class="card space-y-4"
        :class="
          credit.isOverdue
            ? 'border-rose-300 dark:border-rose-500/40'
            : ''
        "
      >
        <!-- Summary Header Row -->
        <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div class="min-w-0 flex-1 space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="rounded-lg px-2.5 py-0.5 text-xs font-extrabold"
                :class="creditStatusBadge(credit).cls"
              >
                {{ creditStatusBadge(credit).label }}
              </span>
              <span class="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {{
                  credit.paymentPlan === 'SINGLE'
                    ? 'Pago único'
                    : `${credit.paidInstallmentsCount}/${credit.installmentCount} cuotas pagadas`
                }}
              </span>
              <span class="text-xs text-slate-400 dark:text-slate-500">
                Emitido: {{ formatDateTime(credit.issuedAt) }}
              </span>
            </div>

            <h2 class="text-lg font-extrabold text-slate-900 dark:text-white">
              {{ credit.customerName }}
              <span
                v-if="credit.customerPhone"
                class="ml-1 text-sm font-medium text-slate-500 dark:text-slate-400"
              >
                · {{ credit.customerPhone }}
              </span>
            </h2>

            <p class="text-sm text-slate-600 dark:text-slate-300">
              {{ credit.reason }}
            </p>

            <p class="text-xs font-medium text-slate-500 dark:text-slate-400">
              Tasa al fiar ({{ credit.referenceCurrencyCode }}):
              <strong>{{ formatRate(credit.initialRate) }} Bs/$</strong>
              <template v-if="credit.nextDueDate && credit.status !== 'PAID'">
                · Próximo vencimiento:
                <strong :class="credit.isOverdue ? 'text-rose-600 dark:text-rose-400' : ''">
                  {{ formatDateKey(credit.nextDueDate) }}
                </strong>
              </template>
            </p>
          </div>

          <!-- Balance Column -->
          <div class="shrink-0 text-left sm:text-right">
            <p class="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {{ credit.status === 'PAID' ? 'Total pagado' : 'Debe actualmente' }}
            </p>
            <p
              class="text-2xl font-extrabold"
              :class="
                credit.status === 'PAID'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-900 dark:text-white'
              "
            >
              {{
                formatCreditAmount(
                  credit.status === 'PAID' ? credit.principalAmount : credit.remainingAmount,
                  credit.currency,
                )
              }}
            </p>
            <p class="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Abonado: {{ formatCreditAmount(credit.paidAmount, credit.currency) }} de
              {{ formatCreditAmount(credit.principalAmount, credit.currency) }}
            </p>
          </div>
        </div>

        <!-- Progress bar -->
        <div class="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            class="h-full rounded-full bg-emerald-500 transition-all"
            :style="{ width: `${progressPercent(credit)}%` }"
          />
        </div>

        <!-- Live Exchange-Rate Gap Banner -->
        <div
          v-if="credit.gapVsCurrentRate && Math.abs(credit.gapVsCurrentRate.diffBs) >= 0.01"
          class="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold"
          :class="
            credit.gapVsCurrentRate.diffBs > 0 && credit.currency === 'VES'
              ? 'border-rose-500/35 bg-rose-500/10 text-rose-800 dark:text-rose-200'
              : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200'
          "
        >
          <span>
            Brecha cambiaria ({{ credit.gapVsCurrentRate.label }}):
            {{ formatRate(credit.gapVsCurrentRate.fromRate) }} →
            {{ formatRate(credit.gapVsCurrentRate.toRate) }} Bs/$
          </span>
          <span>
            {{ credit.gapVsCurrentRate.diffBs >= 0 ? '+' : '' }}{{ formatRate(credit.gapVsCurrentRate.diffBs) }} Bs
            ({{ credit.gapVsCurrentRate.percentChange >= 0 ? '+' : '' }}{{ credit.gapVsCurrentRate.percentChange }}%)
            ·
            {{ credit.currency === 'VES' ? 'Impacto USD:' : 'Valor USD protegido:' }}
            {{ credit.gapVsCurrentRate.usdImpact >= 0 ? '+' : '' }}{{ formatUsd(credit.gapVsCurrentRate.usdImpact) }}
          </span>
        </div>

        <!-- Action Buttons -->
        <div class="flex flex-wrap items-center gap-2">
          <button
            v-if="credit.status !== 'PAID'"
            type="button"
            class="btn-primary min-h-[44px] px-4 text-xs sm:text-sm"
            @click="openCreditPaymentModal(credit)"
          >
            + Registrar Abono / Cuota
          </button>

          <button
            type="button"
            class="btn-secondary min-h-[44px] px-4 text-xs sm:text-sm"
            @click="toggleExpand(credit.id)"
          >
            {{
              expandedCreditId === credit.id
                ? 'Ocultar detalle'
                : `Ver cuotas (${credit.installments.length}) y brecha`
            }}
          </button>

          <button
            type="button"
            class="ml-auto inline-flex min-h-[44px] items-center rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:bg-rose-500/15 dark:text-rose-300"
            @click="deletingCredit = credit; deleteError = null"
          >
            Eliminar
          </button>
        </div>

        <!-- Expanded Detail: Installment Schedule + Payment-to-Payment Rate Gap History -->
        <div
          v-if="expandedCreditId === credit.id"
          class="space-y-4 border-t border-slate-200 pt-4 dark:border-slate-800"
        >
          <!-- Installments Table -->
          <div class="space-y-2">
            <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Plan de Cuotas
            </h3>
            <div class="space-y-2">
              <div
                v-for="inst in credit.installments"
                :key="inst.id"
                class="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm"
                :class="
                  inst.status === 'PAID'
                    ? 'border-emerald-500/30 bg-emerald-500/5'
                    : inst.isOverdue
                      ? 'border-rose-500/40 bg-rose-500/10'
                      : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-[#0b1017]'
                "
              >
                <div class="min-w-0 space-y-0.5">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-extrabold text-slate-900 dark:text-white">
                      Cuota #{{ inst.installmentNumber }}
                    </span>
                    <span
                      class="rounded-md px-2 py-0.5 text-[11px] font-bold"
                      :class="
                        inst.status === 'PAID'
                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : inst.isOverdue
                            ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                            : inst.status === 'PARTIAL'
                              ? 'bg-blue-500/20 text-blue-700 dark:text-blue-300'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      "
                    >
                      {{
                        inst.status === 'PAID'
                          ? 'Pagada'
                          : inst.isOverdue
                            ? 'Vencida'
                            : inst.status === 'PARTIAL'
                              ? 'Parcial'
                              : 'Pendiente'
                      }}
                    </span>
                  </div>
                  <p class="text-xs text-slate-500 dark:text-slate-400">
                    Vence: <strong>{{ formatDateKey(inst.dueDate) }}</strong>
                    <template v-if="inst.paidAt">
                      · Pagada el {{ formatDateTime(inst.paidAt) }}
                    </template>
                    <template v-if="inst.appliedRate">
                      · Tasa: <strong>{{ formatRate(inst.appliedRate) }} Bs/$</strong>
                    </template>
                  </p>
                </div>

                <div class="flex items-center gap-3">
                  <div class="text-right">
                    <p class="font-extrabold text-slate-900 dark:text-white">
                      {{ formatCreditAmount(inst.expectedAmount, credit.currency) }}
                    </p>
                    <p
                      v-if="inst.paidAmount > 0 && inst.status !== 'PAID'"
                      class="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400"
                    >
                      Pagado: {{ formatCreditAmount(inst.paidAmount, credit.currency) }}
                    </p>
                  </div>

                  <button
                    v-if="inst.status !== 'PAID'"
                    type="button"
                    class="min-h-[38px] rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400"
                    @click="openCreditPaymentModal(credit, inst)"
                  >
                    Cobrar
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Payments & Step-by-Step Exchange-Rate Gap History -->
          <div v-if="credit.payments.length > 0" class="space-y-2">
            <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Historial de Abonos y Brecha Cambiaria entre Cuotas
            </h3>
            <div class="space-y-2">
              <div
                v-for="(pay, idx) in credit.payments"
                :key="pay.id"
                class="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-[#0b1017]"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="font-bold text-slate-900 dark:text-white">
                    Abono #{{ idx + 1 }} ·
                    {{ pay.paymentMethod === 'USD_CASH' ? 'Efectivo USD' : 'Banco Bs.D' }}
                    <span class="ml-1 font-normal text-slate-500 dark:text-slate-400">
                      ({{ formatDateTime(pay.paidAt) }})
                    </span>
                  </div>
                  <div class="font-extrabold text-emerald-600 dark:text-emerald-400">
                    {{
                      pay.paymentMethod === 'USD_CASH'
                        ? formatUsd(pay.amountUsd)
                        : formatVes(pay.amountVes)
                    }}
                    <span class="ml-1 text-slate-500 dark:text-slate-400">
                      @ {{ formatRate(pay.appliedRate) }} Bs/$
                    </span>
                  </div>
                </div>

                <!-- Gap vs Initial Rate -->
                <div
                  v-if="pay.gapVsInitial"
                  class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300"
                >
                  <span>
                    Vs día del fiado ({{ formatRate(pay.gapVsInitial.fromRate) }} →
                    {{ formatRate(pay.gapVsInitial.toRate) }} Bs):
                  </span>
                  <span
                    class="font-extrabold"
                    :class="
                      pay.gapVsInitial.diffBs > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    "
                  >
                    {{ pay.gapVsInitial.diffBs >= 0 ? '+' : '' }}{{ formatRate(pay.gapVsInitial.diffBs) }} Bs
                    ({{ pay.gapVsInitial.percentChange >= 0 ? '+' : '' }}{{ pay.gapVsInitial.percentChange }}%)
                    · {{ pay.gapVsInitial.usdImpact >= 0 ? '+' : '' }}{{ formatUsd(pay.gapVsInitial.usdImpact) }}
                  </span>
                </div>

                <!-- Gap vs Previous Payment -->
                <div
                  v-if="pay.gapVsPreviousPayment"
                  class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-300"
                >
                  <span>
                    Vs abono anterior ({{ formatRate(pay.gapVsPreviousPayment.fromRate) }} →
                    {{ formatRate(pay.gapVsPreviousPayment.toRate) }} Bs):
                  </span>
                  <span
                    class="font-extrabold"
                    :class="
                      pay.gapVsPreviousPayment.diffBs > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    "
                  >
                    {{ pay.gapVsPreviousPayment.diffBs >= 0 ? '+' : '' }}{{ formatRate(pay.gapVsPreviousPayment.diffBs) }} Bs
                    ({{ pay.gapVsPreviousPayment.percentChange >= 0 ? '+' : '' }}{{ pay.gapVsPreviousPayment.percentChange }}%)
                    · {{ pay.gapVsPreviousPayment.usdImpact >= 0 ? '+' : '' }}{{ formatUsd(pay.gapVsPreviousPayment.usdImpact) }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </article>
    </div>

    <ConfirmDeleteModal
      :open="Boolean(deletingCredit)"
      title="Eliminar registro de fiado"
      :message="
        deletingCredit
          ? `¿Estás seguro de eliminar el fiado de ${deletingCredit.customerName} (${deletingCredit.reason})? Los abonos ya ingresados a caja/banco permanecen en tu historial de movimientos.`
          : ''
      "
      :is-deleting="isDeleting"
      :error-message="deleteError"
      @cancel="deletingCredit = null; deleteError = null"
      @confirm="confirmDeleteCredit"
    />
  </div>
</template>
