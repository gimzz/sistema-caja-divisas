<script setup lang="ts">
import {
  ALLOWED_DENOMINATIONS,
  type DashboardSummaryResponse,
  type TransactionType,
} from '~/types/database'

const { formatUsd, formatVes, formatDateTime, transactionTypeLabel, paymentMethodLabel } =
  useFormatters()

const { data, pending, error, refresh } = await useFetch<DashboardSummaryResponse>('/api/dashboard')

const openingModalOpen = ref(false)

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

function txBadgeClass(type: TransactionType): string {
  switch (type) {
    case 'SALE':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
    case 'USD_PURCHASE':
      return 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
    case 'OPENING_BALANCE':
    case 'ADJUSTMENT':
      return 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300'
    case 'CASH_OUT':
    case 'EXPENSE':
      return 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
  }
}

function isInflow(type: TransactionType): boolean {
  return type === 'SALE' || type === 'OPENING_BALANCE' || type === 'ADJUSTMENT'
}
</script>

<template>
  <div class="space-y-5 sm:space-y-6">
    <!-- Top title & responsive quick actions -->
    <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div class="min-w-0">
        <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">Resumen de Caja</h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Saldos en tiempo real de efectivo USD y banco Bs.D.
        </p>
      </div>

      <div class="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <NuxtLink to="/sales/new" class="btn-primary text-xs sm:text-sm">
          + Nueva Venta
        </NuxtLink>
        <NuxtLink to="/cash-out/new" class="btn-secondary text-xs sm:text-sm">
          − Registrar Salida
        </NuxtLink>
        <button
          type="button"
          class="btn-secondary text-xs sm:text-sm"
          @click="openingModalOpen = true"
        >
          Saldo Inicial
        </button>
        <NuxtLink to="/banknotes" class="btn-secondary text-xs sm:text-sm">
          Buscar Serial
        </NuxtLink>
      </div>
    </div>

    <!-- Error state -->
    <div
      v-if="error"
      class="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200"
    >
      <p class="font-bold">No se pudo cargar el resumen.</p>
      <p class="mt-1">{{ loadErrorMessage }}</p>
      <button type="button" class="btn-secondary mt-3 text-xs" @click="refresh()">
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
          class="card border-emerald-200 bg-gradient-to-br from-emerald-600 to-emerald-700 text-white dark:border-emerald-500/30 dark:from-emerald-700 dark:to-emerald-900"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-xs font-semibold uppercase tracking-wider text-emerald-100">
                Efectivo USD en Caja
              </p>
              <p class="mt-2 break-words text-3xl font-extrabold tracking-tight sm:text-4xl">
                {{ formatUsd(data.usdCashBalance) }}
              </p>
            </div>
            <span class="shrink-0 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold">
              {{ data.totalBanknotesInHand }} billetes
            </span>
          </div>

          <p
            v-if="data.untrackedUsdCashBalance !== 0"
            class="mt-2 text-xs text-emerald-100"
          >
            Serializados: <strong>{{ formatUsd(data.trackedUsdCashBalance) }}</strong> ·
            Saldo base sin serial: <strong>{{ formatUsd(data.untrackedUsdCashBalance) }}</strong>
          </p>

          <div
            v-if="data.counterfeitBanknotesCount > 0"
            class="mt-4 rounded-xl bg-rose-600/90 px-3 py-2 text-xs font-bold text-white"
          >
            Alerta: {{ data.counterfeitBanknotesCount }} billete(s) marcado(s) como FALSO.
            <NuxtLink to="/banknotes" class="ml-1 underline">Revisar</NuxtLink>
          </div>

          <div class="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              class="inline-flex items-center rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/25"
              @click="openingModalOpen = true"
            >
              + Cargar / Ajustar USD
            </button>
            <NuxtLink
              to="/cash-out/new"
              class="inline-flex items-center rounded-xl bg-slate-950/25 px-3 py-2 text-xs font-bold text-white transition hover:bg-slate-950/40"
            >
              Registrar Salida →
            </NuxtLink>
          </div>
        </div>

        <!-- VES Bank Card -->
        <div
          class="card border-slate-700 bg-gradient-to-br from-slate-800 to-slate-900 text-white dark:border-slate-700 dark:from-slate-800 dark:to-slate-950"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Saldo en Banco (Bs.D)
              </p>
              <p class="mt-2 break-words text-3xl font-extrabold tracking-tight sm:text-4xl">
                {{ formatVes(data.bankBalanceVes) }}
              </p>
            </div>
            <button
              type="button"
              class="shrink-0 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20"
              @click="refresh()"
            >
              Actualizar
            </button>
          </div>

          <div class="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              class="inline-flex items-center rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/20"
              @click="openingModalOpen = true"
            >
              + Cargar / Ajustar Bs.D
            </button>
            <NuxtLink
              to="/usd-purchase/new"
              class="inline-flex items-center rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
            >
              Comprar USD con Bs.D →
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
            Ver todos los seriales →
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
        @rate-saved="refresh()"
      />

      <!-- Recent transactions -->
      <section class="card space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-base font-extrabold text-slate-900 dark:text-white">
            Últimos Movimientos
          </h2>
          <span class="text-xs text-slate-400 dark:text-slate-500">Últimos 12 registros</span>
        </div>

        <div
          v-if="data.recentTransactions.length === 0"
          class="py-6 text-center text-sm text-slate-400 dark:text-slate-500"
        >
          Aún no hay transacciones registradas. Puedes cargar tu <strong>Saldo Inicial</strong> o registrar tu primera venta.
        </div>

        <div v-else class="divide-y divide-slate-100 dark:divide-slate-800">
          <div
            v-for="tx in data.recentTransactions"
            :key="tx.id"
            class="flex flex-wrap items-center justify-between gap-2 py-3"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="rounded-lg px-2 py-0.5 text-xs font-bold" :class="txBadgeClass(tx.transactionType)">
                  {{ transactionTypeLabel(tx.transactionType) }}
                </span>
                <span class="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {{ paymentMethodLabel(tx.paymentMethod) }}
                </span>
              </div>
              <p class="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {{ tx.customerName || 'Operación de caja / banco' }}
              </p>
              <p v-if="tx.description" class="text-xs text-slate-500 dark:text-slate-400">
                {{ tx.description }}
              </p>
              <p class="text-[11px] text-slate-400 dark:text-slate-500">
                {{ formatDateTime(tx.createdAt) }}
              </p>
            </div>

            <div class="shrink-0 text-right">
              <p
                v-if="tx.amountUsd > 0"
                class="text-sm font-extrabold"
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
                  isInflow(tx.transactionType)
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-rose-600 dark:text-rose-400'
                "
              >
                {{ isInflow(tx.transactionType) ? '+' : '-' }} {{ formatVes(tx.amountVes) }}
              </p>
              <p
                v-if="tx.changeUsd > 0 || tx.changeVes > 0"
                class="text-[11px] font-semibold text-amber-600 dark:text-amber-400"
              >
                Vuelto:
                <span v-if="tx.changeUsd > 0">-{{ formatUsd(tx.changeUsd) }}</span>
                <span v-if="tx.changeVes > 0" class="ml-1">-{{ formatVes(tx.changeVes) }}</span>
              </p>
            </div>
          </div>
        </div>
      </section>
    </template>

    <!-- Opening Balance / Adjustment Modal -->
    <OpeningBalanceModal
      :open="openingModalOpen"
      @close="openingModalOpen = false"
      @saved="refresh()"
    />
  </div>
</template>
