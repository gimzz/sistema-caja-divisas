<script setup lang="ts">
import type {
  BanknoteInputDto,
  CurrencyCode,
  CustomerDirectoryItemDto,
  DashboardSummaryResponse,
  ExchangeRateSyncResponse,
} from '~/types/database'

const route = useRoute()
const { formatUsd, formatVes, formatRate, dateParamToDateTimeLocal, dateTimeLocalToIso } =
  useFormatters()

const [{ data: dashboardData, refresh: refreshDashboard }, { data: customersData, refresh: refreshCustomers }] =
  await Promise.all([
    useFetch<DashboardSummaryResponse>('/api/dashboard'),
    useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
  ])

const initialCurrency: CurrencyCode = route.query.currency === 'EUR' ? 'EUR' : 'USDT'

const currencyCode = ref<CurrencyCode>(initialCurrency)
const rateValue = ref<number>(0)
const amountVes = ref<number>(0)
const amountUsd = ref<number>(0)
const customerId = ref<string | null>(null)
const supplierFullName = ref('')
const supplierPhone = ref('')
const supplierNotes = ref('')
const description = ref('')
const banknotes = ref<BanknoteInputDto[]>([])
const allowNegativeBalance = ref(false)
const createdAtLocal = ref(
  dateParamToDateTimeLocal(typeof route.query.date === 'string' ? route.query.date : null),
)

const isSyncingRates = ref(false)
const isSubmitting = ref(false)
const errorMessage = ref<string | null>(null)
const successResult = ref<{
  amountVes: number
  amountUsd: number
  banknotesInserted: number
  newBankBalanceVes: number
} | null>(null)

function applyDefaultRate() {
  const queryRate = Number(route.query.rate)
  if (Number.isFinite(queryRate) && queryRate > 0 && currencyCode.value === initialCurrency) {
    rateValue.value = queryRate
    return
  }

  const latest = dashboardData.value?.latestRates?.[currencyCode.value]
  if (latest) {
    rateValue.value = latest.rateValue
  }
}

applyDefaultRate()

watch(currencyCode, () => {
  const latest = dashboardData.value?.latestRates?.[currencyCode.value]
  if (latest) {
    rateValue.value = latest.rateValue
  }
})

async function syncRatesFromApi() {
  isSyncingRates.value = true
  try {
    const res = await $fetch<ExchangeRateSyncResponse>('/api/exchange-rates/sync')
    await refreshDashboard()
    const liveVal = res.rates[currencyCode.value]?.rateValue
    if (liveVal && liveVal > 0) {
      rateValue.value = liveVal
    }
  } finally {
    isSyncingRates.value = false
  }
}

const banknotesSum = computed(() =>
  banknotes.value.reduce((acc, item) => acc + item.denomination, 0),
)

watch(banknotesSum, (sum) => {
  if (sum > 0) {
    amountUsd.value = sum
    if (rateValue.value > 0 && amountVes.value === 0) {
      amountVes.value = Number((sum * rateValue.value).toFixed(2))
    }
  }
})

const currentBankBalance = computed(() => dashboardData.value?.bankBalanceVes ?? 0)
const exceedsBankBalance = computed(() => amountVes.value > currentBankBalance.value)

function calculateVesFromUsd() {
  if (amountUsd.value > 0 && rateValue.value > 0) {
    amountVes.value = Number((amountUsd.value * rateValue.value).toFixed(2))
  }
}

function calculateUsdFromVes() {
  if (amountVes.value > 0 && rateValue.value > 0) {
    amountUsd.value = Math.floor(amountVes.value / rateValue.value)
  }
}

function resetForm() {
  amountVes.value = 0
  amountUsd.value = 0
  customerId.value = null
  supplierFullName.value = ''
  supplierPhone.value = ''
  supplierNotes.value = ''
  description.value = ''
  banknotes.value = []
  allowNegativeBalance.value = false
  errorMessage.value = null
}

async function handleSubmit() {
  errorMessage.value = null
  successResult.value = null

  if (amountVes.value <= 0) {
    errorMessage.value = 'Ingresa el monto en Bs.D descontado del banco.'
    return
  }
  if (amountUsd.value <= 0) {
    errorMessage.value = 'Ingresa el monto de USD físicos adquiridos.'
    return
  }
  if (!customerId.value && !supplierFullName.value.trim()) {
    errorMessage.value = 'Debes indicar o seleccionar el proveedor / cambista.'
    return
  }
  if (banknotes.value.length === 0) {
    errorMessage.value = 'Debes registrar los seriales de los billetes USD adquiridos.'
    return
  }

  const latestSaved = dashboardData.value?.latestRates?.[currencyCode.value]
  const matchesSavedRate =
    latestSaved && Math.abs(latestSaved.rateValue - Number(rateValue.value)) < 0.00005

  isSubmitting.value = true
  try {
    const response = await $fetch<{
      success: boolean
      result: {
        amountVes: number
        amountUsd: number
        banknotesInserted: number
        newBankBalanceVes: number
      }
    }>('/api/usd-purchases', {
      method: 'POST',
      body: {
        amountVes: Number(amountVes.value),
        amountUsd: Number(amountUsd.value),
        appliedRateId: matchesSavedRate ? latestSaved.id : null,
        currencyCode: currencyCode.value,
        rateValue: rateValue.value > 0 ? Number(rateValue.value) : null,
        customerId: customerId.value,
        supplierFullName: supplierFullName.value.trim() || null,
        supplierPhone: supplierPhone.value.trim() || null,
        supplierNotes: supplierNotes.value.trim() || null,
        description: description.value.trim() || null,
        banknotes: banknotes.value,
        allowNegativeBalance: allowNegativeBalance.value,
        createdAt: dateTimeLocalToIso(createdAtLocal.value),
      },
    })

    successResult.value = response.result
    resetForm()
    await Promise.all([refreshDashboard(), refreshCustomers()])
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo registrar la compra de divisas.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">
          Comprar USD con Banco Bs.D
        </h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Descuenta bolívares del banco, suma efectivo USD a caja y registra cada serial en la fecha exacta.
        </p>
      </div>
      <NuxtLink to="/" class="btn-secondary text-sm">Volver</NuxtLink>
    </div>

    <!-- Live bank balance banner -->
    <div class="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-white dark:border-slate-700">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Saldo disponible en Banco (Bs.D)
          </p>
          <p class="mt-0.5 text-2xl font-extrabold text-white">
            {{ formatVes(currentBankBalance) }}
          </p>
        </div>
        <div v-if="rateValue > 0 && currentBankBalance > 0" class="text-right">
          <p class="text-xs text-slate-400">Máximo estimable a tasa {{ formatRate(rateValue) }}</p>
          <p class="text-lg font-extrabold text-emerald-400">
            {{ formatUsd(currentBankBalance / rateValue) }}
          </p>
        </div>
      </div>
    </div>

    <!-- Success confirmation -->
    <div
      v-if="successResult"
      class="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200"
    >
      <p class="text-base font-extrabold">Reposición de USD registrada</p>
      <p class="mt-1 text-sm">
        Se descontaron <strong>{{ formatVes(successResult.amountVes) }}</strong> del banco y se agregaron
        <strong>{{ formatUsd(successResult.amountUsd) }}</strong> ({{ successResult.banknotesInserted }} billetes) a caja.
        Nuevo saldo bancario: <strong>{{ formatVes(successResult.newBankBalanceVes) }}</strong>.
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <NuxtLink to="/" class="btn-primary text-sm">Ver Resumen</NuxtLink>
        <NuxtLink to="/calendar" class="btn-secondary text-sm">Ver en Calendario</NuxtLink>
        <button type="button" class="btn-secondary text-sm" @click="successResult = null">
          Nueva compra
        </button>
      </div>
    </div>

    <form class="space-y-5" @submit.prevent="handleSubmit">
      <!-- Date, Rate & amounts -->
      <section class="card space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-base font-bold text-slate-900 dark:text-white">Fecha, Tasa y Montos</h2>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn-secondary min-h-[36px] px-2.5 py-1 text-xs"
              :disabled="isSyncingRates"
              @click="syncRatesFromApi"
            >
              ↻ {{ isSyncingRates ? 'Sincronizando...' : 'Traer BCV / USDT' }}
            </button>
            <div class="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                class="rounded-lg px-3.5 py-1.5 text-xs font-bold transition"
                :class="
                  currencyCode === 'USDT'
                    ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300'
                "
                @click="currencyCode = 'USDT'"
              >
                USDT
              </button>
              <button
                type="button"
                class="rounded-lg px-3.5 py-1.5 text-xs font-bold transition"
                :class="
                  currencyCode === 'EUR'
                    ? 'bg-blue-600 text-white dark:bg-blue-500 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300'
                "
                @click="currencyCode = 'EUR'"
              >
                Euro (BCV)
              </button>
            </div>
          </div>
        </div>

        <div>
          <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Fecha y hora de la compra de dólares
          </label>
          <input v-model="createdAtLocal" type="datetime-local" required class="field-input sm:max-w-xs">
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Tasa {{ currencyCode }} (Bs.D)
            </label>
            <input
              v-model.number="rateValue"
              type="number"
              step="0.0001"
              min="0"
              inputmode="decimal"
              placeholder="Ej: 64.5000"
              class="field-input font-bold"
            >
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Bs.D a descontar *
            </label>
            <input
              v-model.number="amountVes"
              type="number"
              step="0.01"
              min="0"
              inputmode="decimal"
              placeholder="Ej: 6450.00"
              class="field-input font-bold"
            >
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              USD recibidos *
            </label>
            <input
              v-model.number="amountUsd"
              type="number"
              step="1"
              min="0"
              inputmode="numeric"
              placeholder="Ej: 100"
              class="field-input font-bold text-emerald-700 dark:text-emerald-400"
            >
          </div>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="btn-secondary min-h-[38px] py-1.5 text-xs"
            :disabled="rateValue <= 0 || amountUsd <= 0"
            @click="calculateVesFromUsd"
          >
            Calcular Bs.D = USD × Tasa
          </button>
          <button
            type="button"
            class="btn-secondary min-h-[38px] py-1.5 text-xs"
            :disabled="rateValue <= 0 || amountVes <= 0"
            @click="calculateUsdFromVes"
          >
            Calcular USD = Bs.D ÷ Tasa
          </button>
        </div>

        <div
          v-if="exceedsBankBalance"
          class="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200"
        >
          <p class="font-bold">
            El monto ({{ formatVes(amountVes) }}) supera el saldo actual registrado en banco ({{ formatVes(currentBankBalance) }}).
          </p>
          <label class="flex items-center gap-2 text-xs font-medium">
            <input v-model="allowNegativeBalance" type="checkbox" class="h-4 w-4 rounded border-amber-400">
            Permitir saldo bancario negativo (usar solo si el banco tiene fondos previos no registrados)
          </label>
        </div>
      </section>

      <!-- Supplier / exchanger -->
      <CustomerQuickSelect
        :customers="customersData?.items ?? []"
        :customer-id="customerId"
        :full-name="supplierFullName"
        :phone="supplierPhone"
        :notes="supplierNotes"
        entity-label="Proveedor / Cambista"
        :required="true"
        @update:customer-id="customerId = $event"
        @update:full-name="supplierFullName = $event"
        @update:phone="supplierPhone = $event"
        @update:notes="supplierNotes = $event"
      />

      <!-- Banknotes serials -->
      <BanknoteInputList v-model="banknotes" :target-usd="amountUsd" />

      <!-- Notes -->
      <section class="card">
        <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Referencia de transferencia / Nota (opcional)
        </label>
        <input
          v-model="description"
          type="text"
          maxlength="500"
          placeholder="Ej: Compra de efectivo a tasa del día - Transferencia Banesco #99412"
          class="field-input"
        >
      </section>

      <p
        v-if="errorMessage"
        class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
      >
        {{ errorMessage }}
      </p>

      <button
        type="submit"
        class="btn-primary w-full py-4 text-base sm:text-lg"
        :disabled="isSubmitting"
      >
        {{ isSubmitting ? 'Registrando operación...' : 'Confirmar Compra de USD' }}
      </button>
    </form>
  </div>
</template>
