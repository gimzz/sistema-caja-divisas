<script setup lang="ts">
import type {
  CurrencyCode,
  DashboardSummaryResponse,
  ExchangeRateSyncResponse,
  SyncedCurrencyRateDto,
} from '~/types/database'

const props = defineProps<{
  bankBalanceVes: number
  latestRates: DashboardSummaryResponse['latestRates']
}>()

const emit = defineEmits<{
  rateSaved: []
}>()

const { formatUsd, formatVes, formatRate, formatDateTime } = useFormatters()
const { openTransferModal } = useOperationModals()

const selectedCurrency = ref<CurrencyCode>('USDT')
const customRateInput = ref<string>('')
const isSavingRate = ref(false)
const isSyncing = ref(false)
const ratesManagerOpen = ref(false)
const syncedMeta = ref<Record<CurrencyCode, SyncedCurrencyRateDto | null>>({
  EUR: null,
  USDT: null,
})
const feedbackMessage = ref<{ type: 'success' | 'error' | 'info'; text: string } | null>(null)

function getEffectiveRate(code: CurrencyCode) {
  const synced = syncedMeta.value[code]
  if (synced && synced.rateValue !== null) {
    return {
      rateValue: synced.rateValue,
      recordedAt: synced.recordedAt,
      source: synced.source,
      syncedFromLive: synced.syncedFromLive,
      warning: synced.warning,
    }
  }
  const stored = props.latestRates[code]
  if (stored) {
    return {
      rateValue: stored.rateValue,
      recordedAt: stored.recordedAt,
      source: 'Registrada en base de datos',
      syncedFromLive: false,
      warning: null,
    }
  }
  return null
}

function syncInputToCurrency() {
  const effective = getEffectiveRate(selectedCurrency.value)
  customRateInput.value = effective ? String(effective.rateValue) : ''
}

watch(
  () => [
    selectedCurrency.value,
    props.latestRates.EUR?.rateValue,
    props.latestRates.USDT?.rateValue,
    syncedMeta.value.EUR?.rateValue,
    syncedMeta.value.USDT?.rateValue,
  ],
  () => {
    syncInputToCurrency()
  },
  { immediate: true },
)

const activeRateMeta = computed(() => getEffectiveRate(selectedCurrency.value))
const eurDisplay = computed(() => getEffectiveRate('EUR'))
const usdtDisplay = computed(() => getEffectiveRate('USDT'))

const activeRateNumber = computed(() => {
  const parsed = Number(customRateInput.value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
})

const purchasableUsdExact = computed(() => {
  if (activeRateNumber.value <= 0 || props.bankBalanceVes <= 0) return 0
  return props.bankBalanceVes / activeRateNumber.value
})

const purchasableUsdWhole = computed(() => Math.floor(purchasableUsdExact.value))

const remainingVesAfterWhole = computed(() => {
  if (activeRateNumber.value <= 0 || purchasableUsdWhole.value <= 0) return props.bankBalanceVes
  return Math.max(0, props.bankBalanceVes - purchasableUsdWhole.value * activeRateNumber.value)
})

async function syncLiveRates(silent = false) {
  isSyncing.value = true
  if (!silent) feedbackMessage.value = null

  try {
    const response = await $fetch<ExchangeRateSyncResponse>('/api/exchange-rates/sync')
    syncedMeta.value = {
      EUR: response.rates.EUR,
      USDT: response.rates.USDT,
    }
    syncInputToCurrency()
    emit('rateSaved')

    if (!silent) {
      const anyLive = response.rates.EUR.syncedFromLive || response.rates.USDT.syncedFromLive
      feedbackMessage.value = anyLive
        ? {
            type: 'success',
            text: 'Tasas sincronizadas desde fuente oficial BCV / mercado USDT.',
          }
        : {
            type: 'info',
            text: 'La API externa no respondió a tiempo; se muestran las últimas tasas guardadas.',
          }
    }
  } catch {
    if (!silent) {
      feedbackMessage.value = {
        type: 'error',
        text: 'No se pudo consultar la API externa. Puedes ingresar y guardar la tasa manualmente.',
      }
    }
  } finally {
    isSyncing.value = false
  }
}

onMounted(() => {
  syncLiveRates(true)
})

async function saveCurrentRate() {
  feedbackMessage.value = null
  if (activeRateNumber.value <= 0) {
    feedbackMessage.value = { type: 'error', text: 'Ingresa una tasa mayor a 0.' }
    return
  }

  isSavingRate.value = true
  try {
    const res = await $fetch<{
      success: boolean
      rate: { id: string; currencyCode: CurrencyCode; rateValue: number; recordedAt: string }
    }>('/api/exchange-rates', {
      method: 'POST',
      body: {
        currencyCode: selectedCurrency.value,
        rateValue: activeRateNumber.value,
      },
    })
    syncedMeta.value[selectedCurrency.value] = {
      id: res.rate.id,
      currencyCode: selectedCurrency.value,
      rateValue: res.rate.rateValue,
      recordedAt: res.rate.recordedAt,
      source: 'Ajuste manual guardado',
      syncedFromLive: false,
      fallbackUsed: false,
      warning: null,
    }
    feedbackMessage.value = {
      type: 'success',
      text: `Tasa ${selectedCurrency.value} guardada (${formatRate(activeRateNumber.value)} Bs.D).`,
    }
    emit('rateSaved')
  } catch (err: unknown) {
    const message =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo guardar la tasa.'
    feedbackMessage.value = { type: 'error', text: message }
  } finally {
    isSavingRate.value = false
  }
}
</script>

<template>
  <section class="card space-y-5">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div class="min-w-0">
        <h2 class="text-lg font-extrabold text-slate-900 dark:text-white">
          Calculadora de Poder de Compra (USD)
        </h2>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Tasas BCV (Euro) y USDT sincronizadas para estimar cuántos dólares puedes reponer desde el banco.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn-secondary min-h-[40px] px-3 py-1.5 text-xs"
          :disabled="isSyncing"
          @click="syncLiveRates(false)"
        >
          <span :class="isSyncing ? 'animate-spin' : ''">↻</span>
          {{ isSyncing ? 'Sincronizando...' : 'Sincronizar BCV / USDT' }}
        </button>
        <button
          type="button"
          class="btn-secondary min-h-[40px] px-3 py-1.5 text-xs"
          @click="ratesManagerOpen = true"
        >
          Editar / Historial
        </button>

        <!-- Currency toggle -->
        <div class="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            class="min-w-[78px] rounded-lg px-3.5 py-2 text-xs font-bold transition sm:text-sm"
            :class="
              selectedCurrency === 'USDT'
                ? 'bg-emerald-600 text-white shadow-sm dark:bg-emerald-500 dark:text-slate-950'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            "
            @click="selectedCurrency = 'USDT'"
          >
            USDT
          </button>
          <button
            type="button"
            class="min-w-[88px] rounded-lg px-3.5 py-2 text-xs font-bold transition sm:text-sm"
            :class="
              selectedCurrency === 'EUR'
                ? 'bg-blue-600 text-white shadow-sm dark:bg-blue-500 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            "
            @click="selectedCurrency = 'EUR'"
          >
            Euro (BCV)
          </button>
        </div>
      </div>
    </div>

    <!-- Reference rates summary cards -->
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <button
        type="button"
        class="rounded-xl border px-4 py-3 text-left transition"
        :class="
          selectedCurrency === 'USDT'
            ? 'border-emerald-500 bg-emerald-50/70 dark:border-emerald-400/60 dark:bg-emerald-500/10'
            : 'border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-800/50'
        "
        @click="selectedCurrency = 'USDT'"
      >
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Tasa USDT
          </p>
          <span
            v-if="usdtDisplay"
            class="truncate rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 shadow-sm dark:bg-slate-900 dark:text-slate-300"
          >
            {{ usdtDisplay.source }}
          </span>
        </div>
        <p class="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
          {{ usdtDisplay ? `${formatRate(usdtDisplay.rateValue)} Bs.D` : 'Sin registrar' }}
        </p>
        <p v-if="usdtDisplay?.recordedAt" class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Actualizada: {{ formatDateTime(usdtDisplay.recordedAt) }}
        </p>
      </button>

      <button
        type="button"
        class="rounded-xl border px-4 py-3 text-left transition"
        :class="
          selectedCurrency === 'EUR'
            ? 'border-blue-500 bg-blue-50/70 dark:border-blue-400/60 dark:bg-blue-500/10'
            : 'border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-800/50'
        "
        @click="selectedCurrency = 'EUR'"
      >
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Tasa Euro (BCV)
          </p>
          <span
            v-if="eurDisplay"
            class="truncate rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 shadow-sm dark:bg-slate-900 dark:text-slate-300"
          >
            {{ eurDisplay.source }}
          </span>
        </div>
        <p class="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
          {{ eurDisplay ? `${formatRate(eurDisplay.rateValue)} Bs.D` : 'Sin registrar' }}
        </p>
        <p v-if="eurDisplay?.recordedAt" class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Actualizada: {{ formatDateTime(eurDisplay.recordedAt) }}
        </p>
      </button>
    </div>

    <!-- Rate manual override + save -->
    <div class="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div class="min-w-0 flex-1">
        <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Tasa aplicada {{ selectedCurrency }} (editable manualmente)
        </label>
        <input
          v-model="customRateInput"
          type="number"
          step="0.0001"
          min="0"
          inputmode="decimal"
          placeholder="Ej: 64.5000"
          class="field-input text-lg font-bold"
        >
      </div>
      <button
        type="button"
        class="btn-secondary min-h-[48px] shrink-0"
        :disabled="isSavingRate || activeRateNumber <= 0"
        @click="saveCurrentRate"
      >
        {{ isSavingRate ? 'Guardando...' : `Guardar tasa ${selectedCurrency}` }}
      </button>
    </div>

    <p
      v-if="feedbackMessage"
      class="rounded-xl px-3.5 py-2.5 text-sm font-medium"
      :class="
        feedbackMessage.type === 'success'
          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
          : feedbackMessage.type === 'info'
            ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
            : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
      "
    >
      {{ feedbackMessage.text }}
    </p>

    <!-- Live calculation result -->
    <div
      class="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-white dark:border-slate-800 dark:bg-[#0b1017] sm:p-5"
    >
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Poder de compra ({{ selectedCurrency }}) con {{ formatVes(bankBalanceVes) }}
          </p>
          <p class="mt-1 break-words text-3xl font-extrabold text-emerald-400">
            {{ formatUsd(purchasableUsdExact) }}
          </p>
          <p class="mt-1 text-xs text-slate-300">
            Tasa aplicada: <strong>{{ formatRate(activeRateNumber) }} Bs.D</strong>
            <span v-if="activeRateMeta?.recordedAt" class="text-slate-400">
              · {{ formatDateTime(activeRateMeta.recordedAt) }}
            </span>
          </p>
          <p class="mt-1 text-xs text-slate-300">
            En efectivo exacto: <strong>${{ purchasableUsdWhole }} USD</strong>
            <span v-if="purchasableUsdWhole > 0">
              (sobran {{ formatVes(remainingVesAfterWhole) }} en banco)
            </span>
          </p>
        </div>

        <button
          type="button"
          class="btn-primary w-full shrink-0 sm:w-auto"
          @click="
            openTransferModal({
              direction: 'VES_TO_USD',
              currency: selectedCurrency,
              rate: activeRateNumber > 0 ? activeRateNumber : undefined,
            })
          "
        >
          Transferir (Bs → $) →
        </button>
      </div>
    </div>

    <ExchangeRatesManagerModal
      :open="ratesManagerOpen"
      @close="ratesManagerOpen = false"
      @updated="syncedMeta = { EUR: null, USDT: null }; emit('rateSaved')"
    />
  </section>
</template>
