<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  ALLOWED_DENOMINATIONS,
  type CategoryDto,
  type CustomerDirectoryItemDto,
  type DashboardSummaryResponse,
  type ExchangeRateHistoryItemDto,
  type SmartAlertsResponse,
} from '~/types/database'

const { formatUsd, formatVes } = useFormatters()
const { dataVersion } = useOperationModals()

const [
  { data, pending, error, refresh },
  { data: customersData, refresh: refreshCustomers },
  { data: ratesData, refresh: refreshRates },
  { data: alertsData, refresh: refreshAlerts },
  { data: categoriesData },
] = await Promise.all([
  useFetch<DashboardSummaryResponse>('/api/dashboard'),
  useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
  useFetch<{ items: ExchangeRateHistoryItemDto[] }>('/api/exchange-rates'),
  useFetch<SmartAlertsResponse>('/api/alerts'),
  useFetch<{ items: CategoryDto[] }>('/api/categories'),
])

const historyPanelRef = ref<{ refresh: () => Promise<void> } | null>(null)

const loadErrorMessage = computed(() => {
  if (!error.value) return ''
  const errData = error.value.data as { message?: string } | undefined
  return errData?.message || error.value.message
})

const denominationItems = computed(() =>
  ALLOWED_DENOMINATIONS.map((denom) => {
    const key = String(denom) as keyof DashboardSummaryResponse['denominationBreakdown']
    const count = data.value?.denominationBreakdown?.[key] ?? 0
    return {
      denomination: denom,
      count,
      subtotal: denom * count,
    }
  }),
)

async function refreshAll() {
  await Promise.all([
    refresh(),
    refreshCustomers(),
    refreshRates(),
    refreshAlerts(),
    historyPanelRef.value?.refresh(),
  ])
}

watch(dataVersion, () => {
  refreshAll()
})
</script>

<template>
  <div class="space-y-5 sm:space-y-6">
    <!-- Top title & responsive quick actions -->
    <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div class="min-w-0">
        <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">Resumen de tu Caja</h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Cuánto tienes ahorita en dólares en efectivo ($) y en tu banco en bolívares (Bs).
        </p>
      </div>

      <div class="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <NuxtLink to="/sales/new" class="btn-primary text-xs sm:text-sm">
          + Nuevo Ingreso
        </NuxtLink>
        <NuxtLink to="/cash-out/new" class="btn-secondary text-xs sm:text-sm">
          − Nuevo Egreso
        </NuxtLink>
        <NuxtLink to="/transfers/new" class="btn-secondary text-xs sm:text-sm">
          ⇄ Transferencia
        </NuxtLink>
        <NuxtLink to="/credits/new" class="btn-secondary text-xs sm:text-sm">
          ⏱ Nuevo Fiado
        </NuxtLink>
      </div>
    </div>

    <!-- Discreet Module Mini-Tutorial -->
    <ModuleHelpBanner
      storage-key="resumen"
      title="Bienvenido a tu Resumen de Caja"
      summary="Aquí ves al instante cuánta plata tienes en dólares ($) y en bolívares (Bs), tus billetes por denominación y alertas de tasa."
      :tips="[
        'Usa los botones de arriba para anotar entradas (Ingresos), pagos (Egresos), cambios Bs ⇄ $ (Transferencias) o ventas fiadas (Fiados).',
        'Si cobras en bolívares, mira la Calculadora de abajo para saber cuántos dólares puedes comprar hoy con tu saldo del banco.',
      ]"
    />

    <!-- Smart USD Replenishment & Devaluation Alerts -->
    <SmartAlertsBanner :alerts="alertsData?.alerts ?? []" />

    <!-- Error state -->
    <div
      v-if="error"
      class="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200"
    >
      <p class="font-bold">No se pudo cargar el resumen.</p>
      <p class="mt-1">{{ loadErrorMessage }}</p>
      <button type="button" class="btn-secondary mt-3 text-xs" @click="refreshAll()">
        Reintentar
      </button>
    </div>

    <!-- Loading skeleton -->
    <div v-else-if="pending && !data" class="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div class="h-44 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
      <div class="h-44 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
    </div>

    <template v-else-if="data">
      <!-- Primary balance cards -->
      <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <!-- USD Cash Card -->
        <div
          class="card border-emerald-200 bg-gradient-to-br from-emerald-600 to-emerald-700 text-white dark:border-emerald-500/35 dark:from-[#0c261d] dark:via-[#0d1f1a] dark:to-[#111823]"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-xs font-semibold uppercase tracking-wider text-emerald-100 dark:text-emerald-400">
                Efectivo USD en Caja
              </p>
              <p class="mt-2 break-words text-3xl font-extrabold tracking-tight sm:text-4xl">
                {{ formatUsd(data.usdCashBalance) }}
              </p>
            </div>
            <span
              class="shrink-0 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold dark:border dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
            >
              {{ data.totalBanknotesInHand }} billetes
            </span>
          </div>

          <p v-if="data.untrackedUsdCashBalance !== 0" class="mt-2 text-xs text-emerald-100 dark:text-emerald-200/80">
            Con serial: <strong>{{ formatUsd(data.trackedUsdCashBalance) }}</strong> ·
            Sin serial: <strong>{{ formatUsd(data.untrackedUsdCashBalance) }}</strong>
          </p>

          <div
            v-if="data.counterfeitBanknotesCount > 0"
            class="mt-4 rounded-xl bg-rose-600/90 px-3 py-2 text-xs font-bold text-white"
          >
            Alerta: {{ data.counterfeitBanknotesCount }} billete(s) marcado(s) como FALSO.
            <NuxtLink to="/banknotes" class="ml-1 underline">Revisar</NuxtLink>
          </div>

          <div class="mt-4 flex flex-wrap gap-2">
            <NuxtLink
              :to="{ path: '/sales/new', query: { method: 'USD_CASH' } }"
              class="inline-flex min-h-[40px] items-center rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/25 dark:bg-emerald-500/20 dark:text-emerald-200 dark:hover:bg-emerald-500/30"
            >
              + Ingreso $
            </NuxtLink>
            <NuxtLink
              :to="{ path: '/transfers/new', query: { direction: 'USD_TO_VES' } }"
              class="inline-flex min-h-[40px] items-center rounded-xl bg-lime-400 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-lime-300"
            >
              Vender $ ($ → Bs)
            </NuxtLink>
            <NuxtLink
              :to="{ path: '/cash-out/new', query: { method: 'USD_CASH' } }"
              class="inline-flex min-h-[40px] items-center rounded-xl bg-slate-950/25 px-3 py-2 text-xs font-bold text-white transition hover:bg-slate-950/40 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              − Egreso
            </NuxtLink>
          </div>
        </div>

        <!-- VES Bank Card -->
        <div
          class="card border-slate-700 bg-gradient-to-br from-slate-800 to-slate-900 text-white dark:border-slate-800 dark:from-[#121b27] dark:to-[#0c121b]"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-xs font-semibold uppercase tracking-wider text-slate-300 dark:text-slate-400">
                Banco en Bolívares (Bs)
              </p>
              <p class="mt-2 break-words text-3xl font-extrabold tracking-tight sm:text-4xl">
                {{ formatVes(data.bankBalanceVes) }}
              </p>
            </div>
            <button
              type="button"
              class="shrink-0 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20"
              @click="refreshAll()"
            >
              Actualizar
            </button>
          </div>

          <div class="mt-4 flex flex-wrap gap-2">
            <NuxtLink
              :to="{ path: '/sales/new', query: { method: 'VES_BANK' } }"
              class="inline-flex min-h-[40px] items-center rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/20"
            >
              + Ingreso Bs
            </NuxtLink>
            <NuxtLink
              :to="{ path: '/transfers/new', query: { direction: 'VES_TO_USD' } }"
              class="inline-flex min-h-[40px] items-center rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
            >
              Comprar $ (Bs → $) →
            </NuxtLink>
          </div>
        </div>
      </div>

      <!-- Denomination breakdown -->
      <section class="card space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-base font-extrabold text-slate-900 dark:text-white">
            Desglose de Billetes en Caja
          </h2>
          <NuxtLink
            to="/banknotes"
            class="text-xs font-bold text-emerald-700 hover:underline dark:text-emerald-400"
          >
            Gestionar seriales →
          </NuxtLink>
        </div>

        <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          <div
            v-for="item in denominationItems"
            :key="item.denomination"
            class="min-w-0 rounded-xl border px-2.5 py-3 text-center transition"
            :class="
              item.count > 0
                ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-500/10'
                : 'border-slate-200 bg-slate-50 opacity-75 dark:border-slate-800 dark:bg-slate-800/40'
            "
          >
            <p class="text-lg font-extrabold text-slate-900 dark:text-white">
              ${{ item.denomination }}
            </p>
            <p class="mt-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              {{ item.count }} {{ item.count === 1 ? 'billete' : 'billetes' }}
            </p>
            <p class="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
              {{ formatUsd(item.subtotal) }}
            </p>
          </div>
        </div>
      </section>

      <!-- Interactive purchasing power calculator (BCV EUR + USDT) -->
      <CurrencyCalculator
        :bank-balance-ves="data.bankBalanceVes"
        :latest-rates="data.latestRates"
        @rate-saved="refreshAll()"
      />

      <!-- Server-paginated & filterable recent movements -->
      <TransactionsHistoryPanel
        ref="historyPanelRef"
        title="Últimos Movimientos"
        :default-page-size="10"
        :show-movements-link="true"
        :show-calendar-link="true"
        :compact-filters-default="true"
        :customers="customersData?.items ?? []"
        :exchange-rates="ratesData?.items ?? []"
        :categories="categoriesData?.items ?? []"
        @mutated="refreshAll()"
      />
    </template>
  </div>
</template>
