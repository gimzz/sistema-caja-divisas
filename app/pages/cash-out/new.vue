<script setup lang="ts">
import type {
  BanknoteSearchResultDto,
  CustomerDirectoryItemDto,
  DashboardSummaryResponse,
  PaymentMethod,
} from '~/types/database'

const route = useRoute()
const { formatUsd, formatVes, dateParamToDateTimeLocal, dateTimeLocalToIso } = useFormatters()

const [
  { data: dashboardData, refresh: refreshDashboard },
  { data: inHandNotesData, refresh: refreshInHand },
  { data: customersData },
] = await Promise.all([
  useFetch<DashboardSummaryResponse>('/api/dashboard'),
  useFetch<{ items: BanknoteSearchResultDto[] }>('/api/banknotes/search', {
    query: { status: 'IN_HAND', limit: 200 },
  }),
  useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
])

const transactionType = ref<'CASH_OUT' | 'EXPENSE'>('EXPENSE')
const paymentMethod = ref<PaymentMethod>('USD_CASH')
const amountUsd = ref<number>(0)
const amountVes = ref<number>(0)
const customerId = ref<string | null>(null)
const description = ref('')
const spentBanknoteIds = ref<string[]>([])
const selectedNotesTotal = ref<number>(0)
const allowNegativeBalance = ref(false)
const createdAtLocal = ref(
  dateParamToDateTimeLocal(typeof route.query.date === 'string' ? route.query.date : null),
)

const isSubmitting = ref(false)
const errorMessage = ref<string | null>(null)
const successResult = ref<{
  amountUsd: number
  amountVes: number
  banknotesMarkedSpent: number
  newUsdCashBalance: number
  newBankBalanceVes: number
} | null>(null)

const usesUsd = computed(() => paymentMethod.value === 'USD_CASH' || paymentMethod.value === 'MIXED')
const usesVes = computed(() => paymentMethod.value === 'VES_BANK' || paymentMethod.value === 'MIXED')

watch(selectedNotesTotal, (total) => {
  if (usesUsd.value && total > 0) {
    amountUsd.value = total
  }
})

watch(paymentMethod, (method) => {
  errorMessage.value = null
  if (method === 'USD_CASH') {
    amountVes.value = 0
  } else if (method === 'VES_BANK') {
    amountUsd.value = 0
    spentBanknoteIds.value = []
  }
})

const availableUsd = computed(() => dashboardData.value?.usdCashBalance ?? 0)
const availableVes = computed(() => dashboardData.value?.bankBalanceVes ?? 0)

const exceedsAvailable = computed(
  () =>
    (usesUsd.value && amountUsd.value > availableUsd.value) ||
    (usesVes.value && amountVes.value > availableVes.value),
)

function resetForm() {
  amountUsd.value = 0
  amountVes.value = 0
  customerId.value = null
  description.value = ''
  spentBanknoteIds.value = []
  allowNegativeBalance.value = false
  errorMessage.value = null
}

async function handleSubmit() {
  errorMessage.value = null
  successResult.value = null

  if (description.value.trim().length < 3) {
    errorMessage.value = 'Describe brevemente el motivo de la salida o gasto.'
    return
  }

  if (usesUsd.value && amountUsd.value <= 0) {
    errorMessage.value = 'Ingresa el monto de salida en USD efectivo.'
    return
  }

  if (usesVes.value && amountVes.value <= 0) {
    errorMessage.value = 'Ingresa el monto de salida en Banco (Bs.D).'
    return
  }

  isSubmitting.value = true
  try {
    const response = await $fetch<{
      success: boolean
      result: {
        amountUsd: number
        amountVes: number
        banknotesMarkedSpent: number
        newUsdCashBalance: number
        newBankBalanceVes: number
      }
    }>('/api/cash-outs', {
      method: 'POST',
      body: {
        transactionType: transactionType.value,
        paymentMethod: paymentMethod.value,
        amountUsd: usesUsd.value ? Number(amountUsd.value) : 0,
        amountVes: usesVes.value ? Number(amountVes.value) : 0,
        customerId: customerId.value,
        description: description.value.trim(),
        spentBanknoteIds: usesUsd.value ? spentBanknoteIds.value : [],
        allowNegativeBalance: allowNegativeBalance.value,
        createdAt: dateTimeLocalToIso(createdAtLocal.value),
      },
    })

    successResult.value = response.result
    resetForm()
    await Promise.all([refreshDashboard(), refreshInHand()])
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo registrar el egreso.'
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
          Egresos, Gastos y Salidas de Caja
        </h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Registra pagos a proveedores, gastos operativos o retiros en USD efectivo o Banco Bs.D con fecha exacta.
        </p>
      </div>
      <NuxtLink to="/" class="btn-secondary text-sm">Volver</NuxtLink>
    </div>

    <!-- Current balances strip -->
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div class="card border-emerald-200 bg-emerald-50/70 py-3.5 dark:border-emerald-500/30 dark:bg-emerald-500/10">
        <p class="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
          Disponible Efectivo USD
        </p>
        <p class="mt-1 text-2xl font-extrabold text-emerald-900 dark:text-emerald-200">
          {{ formatUsd(availableUsd) }}
        </p>
      </div>
      <div class="card border-slate-200 bg-slate-100/80 py-3.5 dark:border-slate-700 dark:bg-slate-800/70">
        <p class="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Disponible Banco (Bs.D)
        </p>
        <p class="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
          {{ formatVes(availableVes) }}
        </p>
      </div>
    </div>

    <!-- Success confirmation -->
    <div
      v-if="successResult"
      class="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200"
    >
      <p class="text-base font-extrabold">Egreso registrado correctamente</p>
      <p class="mt-1 text-sm">
        <span v-if="successResult.amountUsd > 0">
          Salida USD: <strong>{{ formatUsd(successResult.amountUsd) }}</strong>
          ({{ successResult.banknotesMarkedSpent }} billetes marcados como Entregados).
        </span>
        <span v-if="successResult.amountVes > 0" class="ml-1">
          Salida Banco: <strong>{{ formatVes(successResult.amountVes) }}</strong>.
        </span>
      </p>
      <p class="mt-1 text-xs">
        Nuevo saldo: <strong>{{ formatUsd(successResult.newUsdCashBalance) }}</strong> en caja ·
        <strong>{{ formatVes(successResult.newBankBalanceVes) }}</strong> en banco.
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <NuxtLink to="/" class="btn-primary text-sm">Ir al Resumen</NuxtLink>
        <NuxtLink to="/calendar" class="btn-secondary text-sm">Ver en Calendario</NuxtLink>
        <button type="button" class="btn-secondary text-sm" @click="successResult = null">
          Registrar otro egreso
        </button>
      </div>
    </div>

    <form class="space-y-5" @submit.prevent="handleSubmit">
      <!-- Outflow category, custom date & currency -->
      <section class="card space-y-4">
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label class="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Categoría
            </label>
            <div class="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                class="min-h-[42px] rounded-lg px-3 py-1.5 text-xs font-bold transition"
                :class="
                  transactionType === 'EXPENSE'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                "
                @click="transactionType = 'EXPENSE'"
              >
                Gasto / Proveedor
              </button>
              <button
                type="button"
                class="min-h-[42px] rounded-lg px-3 py-1.5 text-xs font-bold transition"
                :class="
                  transactionType === 'CASH_OUT'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                "
                @click="transactionType = 'CASH_OUT'"
              >
                Retiro de Caja
              </button>
            </div>
          </div>

          <div>
            <label class="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Fecha y hora del egreso
            </label>
            <input v-model="createdAtLocal" type="datetime-local" required class="field-input py-2.5">
          </div>
        </div>

        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            class="min-h-[50px] rounded-xl border px-4 py-3 text-sm font-bold transition"
            :class="
              paymentMethod === 'USD_CASH'
                ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950'
                : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            "
            @click="paymentMethod = 'USD_CASH'"
          >
            Efectivo USD
          </button>
          <button
            type="button"
            class="min-h-[50px] rounded-xl border px-4 py-3 text-sm font-bold transition"
            :class="
              paymentMethod === 'VES_BANK'
                ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-400 dark:bg-blue-500 dark:text-white'
                : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            "
            @click="paymentMethod = 'VES_BANK'"
          >
            Banco Bs.D
          </button>
          <button
            type="button"
            class="min-h-[50px] rounded-xl border px-4 py-3 text-sm font-bold transition"
            :class="
              paymentMethod === 'MIXED'
                ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-200 dark:bg-slate-100 dark:text-slate-950'
                : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            "
            @click="paymentMethod = 'MIXED'"
          >
            Mixto (USD + Bs.D)
          </button>
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div v-if="usesUsd">
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Monto de salida en USD *
            </label>
            <input
              v-model.number="amountUsd"
              type="number"
              step="0.01"
              min="0"
              inputmode="decimal"
              placeholder="Ej: 50.00"
              class="field-input text-xl font-extrabold text-rose-600 dark:text-rose-400"
            >
          </div>

          <div v-if="usesVes">
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Monto de salida en Bs.D *
            </label>
            <input
              v-model.number="amountVes"
              type="number"
              step="0.01"
              min="0"
              inputmode="decimal"
              placeholder="Ej: 2500.00"
              class="field-input text-xl font-extrabold text-rose-600 dark:text-rose-400"
            >
          </div>
        </div>

        <div
          v-if="exceedsAvailable"
          class="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200"
        >
          <p class="font-bold">El monto ingresado excede el saldo actual registrado.</p>
          <label class="flex items-center gap-2 text-xs font-medium">
            <input v-model="allowNegativeBalance" type="checkbox" class="h-4 w-4 rounded border-amber-400">
            Permitir saldo negativo de forma excepcional
          </label>
        </div>
      </section>

      <!-- Select physical banknotes to mark as SPENT -->
      <BanknotePickerList
        v-if="usesUsd"
        v-model="spentBanknoteIds"
        :available-banknotes="inHandNotesData?.items ?? []"
        @update:selected-total="selectedNotesTotal = $event"
      />

      <!-- Reason & optional beneficiary -->
      <section class="card space-y-4">
        <div>
          <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Motivo / Descripción del egreso *
          </label>
          <input
            v-model="description"
            type="text"
            required
            maxlength="500"
            placeholder="Ej: Pago a proveedor de calzado, alquiler local, retiro propietario..."
            class="field-input"
          >
        </div>

        <div>
          <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Persona / Proveedor asociado (opcional)
          </label>
          <select v-model="customerId" class="field-input">
            <option :value="null">-- Ninguno --</option>
            <option v-for="c in customersData?.items ?? []" :key="c.id" :value="c.id">
              {{ c.fullName }} {{ c.phone ? `(${c.phone})` : '' }}
            </option>
          </select>
        </div>
      </section>

      <p
        v-if="errorMessage"
        class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
      >
        {{ errorMessage }}
      </p>

      <button
        type="submit"
        class="btn-danger w-full py-4 text-base sm:text-lg"
        :disabled="isSubmitting"
      >
        {{ isSubmitting ? 'Registrando egreso...' : 'Confirmar Egreso / Salida' }}
      </button>
    </form>
  </div>
</template>
