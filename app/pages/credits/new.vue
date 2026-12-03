<script setup lang="ts">
import { computed, ref } from 'vue'
import type {
  CreditCurrency,
  CreditPaymentPlan,
  CreditRateSource,
  CustomerDirectoryItemDto,
  DashboardSummaryResponse,
} from '~/types/database'

const { notifyDataMutated } = useOperationModals()
const {
  formatUsd,
  formatVes,
  formatRate,
  toDateTimeLocalInput,
  dateTimeLocalToIso,
  toLocalDateKey,
  roundMoney2,
  roundRate4,
} = useFormatters()

const [{ data: dashboardData }, { data: customersData }] = await Promise.all([
  useFetch<DashboardSummaryResponse>('/api/dashboard'),
  useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
])

const latestRates = computed(
  () => dashboardData.value?.latestRates ?? { EUR: null, USDT: null },
)
const customers = computed(() => customersData.value?.items ?? [])

const defaultRateSource: CreditRateSource = latestRates.value.USDT
  ? 'USDT'
  : latestRates.value.EUR
    ? 'EUR'
    : 'CUSTOM'
const defaultRateValue =
  latestRates.value.USDT?.rateValue ?? latestRates.value.EUR?.rateValue ?? null

const currency = ref<CreditCurrency>('USD')
const principalAmount = ref<number | null>(null)
const referenceCurrencyCode = ref<CreditRateSource>(defaultRateSource)
const initialRate = ref<number | null>(defaultRateValue)

const personMode = ref<'new' | 'existing'>('new')
const customerId = ref<string | null>(null)
const customerFullName = ref('')
const customerPhone = ref('')
const reason = ref('')
const notes = ref('')
const showNotes = ref(false)

function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  if (!y || !m || !d) return dateKey
  return toLocalDateKey(new Date(y, m - 1, d + days))
}

function formatDateKeyShort(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  if (!y || !m || !d) return dateKey
  return new Intl.DateTimeFormat('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(y, m - 1, d))
}

const now = new Date()
const issuedAtLocal = ref(toDateTimeLocalInput(now))
const showIssuedPicker = ref(false)
const paymentPlan = ref<CreditPaymentPlan>('SINGLE')
const installmentCount = ref<number>(3)
const frequencyDays = ref<7 | 15 | 30>(15)
const firstDueDate = ref(addDays(toLocalDateKey(now), 7))

const isSubmitting = ref(false)
const errorMessage = ref<string | null>(null)

const numericPrincipal = computed(() => roundMoney2(Number(principalAmount.value || 0)))
const numericRate = computed(() => roundRate4(Number(initialRate.value || 0)))

const equivalentDisplay = computed(() => {
  if (numericPrincipal.value <= 0 || numericRate.value <= 0) return ''
  if (currency.value === 'USD') {
    return formatVes(roundMoney2(numericPrincipal.value * numericRate.value))
  }
  return formatUsd(roundMoney2(numericPrincipal.value / numericRate.value))
})

const schedulePreview = computed(() => {
  const count =
    paymentPlan.value === 'SINGLE'
      ? 1
      : Math.max(2, Math.min(60, Number(installmentCount.value || 2)))
  const freq = paymentPlan.value === 'SINGLE' ? 0 : frequencyDays.value
  const firstDate = firstDueDate.value || toLocalDateKey(new Date())
  const lastDate = addDays(firstDate, (count - 1) * freq)
  const perInstallment =
    numericPrincipal.value > 0 ? roundMoney2(numericPrincipal.value / count) : 0
  return {
    count,
    freq,
    firstDateLabel: formatDateKeyShort(firstDate),
    lastDateLabel: formatDateKeyShort(lastDate),
    perInstallment,
  }
})

const issuedChipLabel = computed(() => {
  const todayStr = toLocalDateKey(new Date())
  const selectedDay = issuedAtLocal.value.slice(0, 10)
  if (!selectedDay || selectedDay === todayStr) return 'Hoy'
  return formatDateKeyShort(selectedDay)
})

function selectRateSource(source: CreditRateSource) {
  referenceCurrencyCode.value = source
  if (source === 'USDT' && latestRates.value.USDT) {
    initialRate.value = latestRates.value.USDT.rateValue
  } else if (source === 'EUR' && latestRates.value.EUR) {
    initialRate.value = latestRates.value.EUR.rateValue
  }
}

async function handleSubmit() {
  errorMessage.value = null

  if (numericPrincipal.value <= 0) {
    errorMessage.value = 'Escribe cuánto fiaste (mayor a 0).'
    return
  }

  if (numericRate.value <= 0) {
    errorMessage.value = 'Escribe la tasa del día (Bs/$) para medir la brecha cambiaria.'
    return
  }

  const hasCustomer =
    (personMode.value === 'existing' && Boolean(customerId.value)) ||
    (personMode.value === 'new' && customerFullName.value.trim().length > 0)
  if (!hasCustomer) {
    errorMessage.value = 'Indica a quién le fiaste (elige un cliente o escribe el nombre).'
    return
  }

  if (reason.value.trim().length < 2) {
    errorMessage.value = 'Escribe brevemente por qué fue el fiado (producto o motivo).'
    return
  }

  const count =
    paymentPlan.value === 'SINGLE'
      ? 1
      : Math.max(2, Math.min(60, Number(installmentCount.value || 2)))
  const freq = paymentPlan.value === 'SINGLE' ? 0 : frequencyDays.value

  isSubmitting.value = true
  try {
    await $fetch('/api/credits', {
      method: 'POST',
      body: {
        currency: currency.value,
        principalAmount: numericPrincipal.value,
        initialRate: numericRate.value,
        referenceCurrencyCode: referenceCurrencyCode.value,
        paymentPlan: paymentPlan.value,
        installmentCount: count,
        frequencyDays: freq,
        issuedAt: dateTimeLocalToIso(issuedAtLocal.value),
        firstDueDate: firstDueDate.value,
        customerId: personMode.value === 'existing' ? customerId.value : null,
        customerFullName: personMode.value === 'new' ? customerFullName.value.trim() : null,
        customerPhone: personMode.value === 'new' ? customerPhone.value.trim() || null : null,
        reason: reason.value.trim(),
        notes: showNotes.value ? notes.value.trim() || null : null,
      },
    })

    const amountText =
      currency.value === 'USD'
        ? formatUsd(numericPrincipal.value)
        : formatVes(numericPrincipal.value)
    notifyDataMutated(`✓ Fiado anotado (${amountText})`)
    await navigateTo('/credits')
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo guardar el fiado.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-2xl space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">
          Anotar Nuevo Fiado
        </h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Registra una venta a crédito o préstamo con pago único o cuotas y control de tasa.
        </p>
      </div>
      <NuxtLink to="/credits" class="btn-secondary min-h-[44px] px-4 text-xs sm:text-sm">
        ← Ver Fiados
      </NuxtLink>
    </div>

    <ModuleHelpBanner
      storage-key="nuevo-fiado"
      title="¿Cómo funciona anotar un Fiado?"
      summary="El fiado NO suma plata a tu caja todavía; queda guardado en Fiados para recordarte quién te debe y cuándo paga."
      :tips="[
        'Guardamos la tasa del día en que fiaste para mostrarte si el bolívar subió cuando te vayan pagando las cuotas.',
        'Puedes poner Pago único (una sola fecha) o Cuotas (semanal, quincenal o mensual) y el sistema calcula las fechas solo.',
      ]"
    />

    <form class="space-y-5" @submit.prevent="handleSubmit">
      <!-- 1. Currency + Amount + Rate -->
      <section class="card space-y-4">
        <label class="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          1. ¿En qué moneda fiaste?
        </label>
        <div class="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5 dark:bg-[#0b1017]">
          <button
            type="button"
            class="min-h-[48px] rounded-xl px-3 py-2 text-sm font-extrabold transition sm:text-base"
            :class="
              currency === 'VES'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            "
            @click="currency = 'VES'"
          >
            Bs Bolívares
          </button>
          <button
            type="button"
            class="min-h-[48px] rounded-xl px-3 py-2 text-sm font-extrabold transition sm:text-base"
            :class="
              currency === 'USD'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            "
            @click="currency = 'USD'"
          >
            $ Dólares
          </button>
        </div>

        <div>
          <div class="mb-1.5 flex items-center justify-between gap-2">
            <label class="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              ¿Cuánto fiaste? ({{ currency === 'USD' ? '$' : 'Bs' }})
            </label>
            <span v-if="equivalentDisplay" class="text-xs font-bold text-slate-500 dark:text-slate-400">
              Equivale a: {{ equivalentDisplay }}
            </span>
          </div>
          <div
            class="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 focus-within:border-emerald-500 dark:border-slate-800 dark:bg-[#0b1017]"
          >
            <span class="text-3xl font-extrabold text-emerald-500">
              {{ currency === 'USD' ? '$' : 'Bs' }}
            </span>
            <input
              v-model.number="principalAmount"
              type="number"
              step="0.01"
              min="0"
              inputmode="decimal"
              placeholder="0.00"
              class="min-h-[48px] w-full bg-transparent text-3xl font-extrabold tracking-tight text-slate-900 placeholder-slate-300 focus:outline-none dark:text-white dark:placeholder-slate-700 sm:text-4xl"
            >
          </div>
        </div>

        <!-- Reference Rate -->
        <div class="space-y-2.5 border-t border-slate-200 pt-3.5 dark:border-slate-800">
          <div class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div class="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-[#0b1017]">
              <button
                type="button"
                class="min-h-[42px] rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition"
                :class="
                  referenceCurrencyCode === 'USDT'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-300'
                "
                @click="selectRateSource('USDT')"
              >
                USDT
              </button>
              <button
                type="button"
                class="min-h-[42px] rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition"
                :class="
                  referenceCurrencyCode === 'EUR'
                    ? 'bg-blue-500 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                "
                @click="selectRateSource('EUR')"
              >
                Euro BCV
              </button>
              <button
                type="button"
                class="min-h-[42px] rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition"
                :class="
                  referenceCurrencyCode === 'CUSTOM'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300'
                "
                @click="selectRateSource('CUSTOM')"
              >
                Pactada
              </button>
            </div>

            <div class="flex items-center justify-end gap-2">
              <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Tasa hoy (1$ =):
              </span>
              <input
                v-model.number="initialRate"
                type="number"
                step="0.0001"
                min="0"
                inputmode="decimal"
                placeholder="Ej: 64.50"
                class="min-h-[46px] w-32 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-right text-base font-extrabold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-[#0b1017] dark:text-white"
              >
              <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">Bs</span>
            </div>
          </div>
          <p class="text-xs text-slate-500 dark:text-slate-400">
            Tasa guardada al fiar: <strong>{{ numericRate > 0 ? `${formatRate(numericRate)} Bs/$` : '—' }}</strong>.
          </p>
        </div>
      </section>

      <!-- 2. Who & Why -->
      <section class="card space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-sm font-extrabold text-slate-900 dark:text-white">
            2. ¿A quién le fiaste? <span class="text-rose-500">*</span>
          </span>
          <div class="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              class="min-h-[38px] rounded-lg px-3 py-1 text-xs font-bold transition"
              :class="
                personMode === 'new'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400'
              "
              @click="personMode = 'new'; customerId = null"
            >
              Nuevo
            </button>
            <button
              type="button"
              class="min-h-[38px] rounded-lg px-3 py-1 text-xs font-bold transition"
              :class="
                personMode === 'existing'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400'
              "
              @click="personMode = 'existing'; customerFullName = ''"
            >
              Ya registrado ({{ customers.length }})
            </button>
          </div>
        </div>

        <select
          v-if="personMode === 'existing'"
          v-model="customerId"
          class="field-input min-h-[48px] text-base"
        >
          <option :value="null">-- Elige una persona --</option>
          <option v-for="c in customers" :key="c.id" :value="c.id">
            {{ c.fullName }} {{ c.phone ? `(${c.phone})` : '' }}
          </option>
        </select>

        <div v-else class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <input
            v-model="customerFullName"
            type="text"
            maxlength="150"
            placeholder="Nombre y apellido *"
            class="field-input min-h-[48px] text-base"
          >
          <input
            v-model="customerPhone"
            type="tel"
            maxlength="40"
            placeholder="Teléfono / WhatsApp (opcional)"
            class="field-input min-h-[48px] text-base"
          >
        </div>

        <div>
          <label class="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            ¿Por qué fue? (Qué se llevó o motivo) *
          </label>
          <input
            v-model="reason"
            type="text"
            required
            maxlength="500"
            placeholder="Ej: 1 par de zapatos, mercado, préstamo..."
            class="field-input min-h-[48px] text-base"
          >
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-sm font-bold text-slate-700 dark:border-slate-800 dark:bg-[#0b1017] dark:text-slate-300"
            @click="showIssuedPicker = !showIssuedPicker"
          >
            📅 Fecha de emisión: {{ issuedChipLabel }}
          </button>
          <button
            type="button"
            class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-sm font-bold text-slate-700 dark:border-slate-800 dark:bg-[#0b1017] dark:text-slate-300"
            @click="showNotes = !showNotes"
          >
            {{ showNotes ? '✓ Nota' : '+ Agregar nota' }}
          </button>
        </div>

        <input
          v-if="showIssuedPicker"
          v-model="issuedAtLocal"
          type="datetime-local"
          class="field-input min-h-[48px] text-base"
        >
        <input
          v-if="showNotes"
          v-model="notes"
          type="text"
          maxlength="500"
          placeholder="Nota opcional"
          class="field-input min-h-[48px] text-base"
        >
      </section>

      <!-- 3. Plan de Pago -->
      <section class="card space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-sm font-extrabold text-slate-900 dark:text-white">
            3. ¿Cómo te va a pagar? (Plan de pago)
          </span>
          <div class="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-[#0b1017]">
            <button
              type="button"
              class="min-h-[44px] rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition sm:text-sm"
              :class="
                paymentPlan === 'SINGLE'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              "
              @click="paymentPlan = 'SINGLE'"
            >
              Pago único
            </button>
            <button
              type="button"
              class="min-h-[44px] rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition sm:text-sm"
              :class="
                paymentPlan === 'INSTALLMENTS'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              "
              @click="paymentPlan = 'INSTALLMENTS'"
            >
              Por cuotas
            </button>
          </div>
        </div>

        <div v-if="paymentPlan === 'SINGLE'">
          <label class="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Fecha estimada en que te paga
          </label>
          <input
            v-model="firstDueDate"
            type="date"
            required
            class="field-input min-h-[48px] text-base"
          >
        </div>

        <div v-else class="space-y-4">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div class="space-y-2">
              <label class="block text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                ¿En cuántas cuotas?
              </label>
              <div class="flex flex-wrap items-center gap-1.5">
                <button
                  v-for="preset in [2, 3, 4, 6]"
                  :key="preset"
                  type="button"
                  class="min-h-[46px] min-w-[46px] rounded-xl border text-sm font-extrabold transition"
                  :class="
                    installmentCount === preset
                      ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                      : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-[#0b1017] dark:text-slate-200'
                  "
                  @click="installmentCount = preset"
                >
                  {{ preset }}
                </button>
                <input
                  v-model.number="installmentCount"
                  type="number"
                  min="2"
                  max="60"
                  inputmode="numeric"
                  class="field-input min-h-[46px] w-20 text-center text-base font-extrabold"
                >
              </div>
            </div>

            <div class="space-y-2">
              <label class="block text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Fecha de la 1.ª cuota
              </label>
              <input
                v-model="firstDueDate"
                type="date"
                required
                class="field-input min-h-[46px] text-base"
              >
            </div>
          </div>

          <div class="space-y-1.5">
            <label class="block text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              ¿Cada cuánto paga?
            </label>
            <div class="grid grid-cols-3 gap-2">
              <button
                type="button"
                class="min-h-[48px] rounded-xl border px-2 py-2 text-xs font-extrabold transition sm:text-sm"
                :class="
                  frequencyDays === 7
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#0b1017] dark:text-slate-300'
                "
                @click="frequencyDays = 7"
              >
                Semanal (7d)
              </button>
              <button
                type="button"
                class="min-h-[48px] rounded-xl border px-2 py-2 text-xs font-extrabold transition sm:text-sm"
                :class="
                  frequencyDays === 15
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#0b1017] dark:text-slate-300'
                "
                @click="frequencyDays = 15"
              >
                Quincenal (15d)
              </button>
              <button
                type="button"
                class="min-h-[48px] rounded-xl border px-2 py-2 text-xs font-extrabold transition sm:text-sm"
                :class="
                  frequencyDays === 30
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#0b1017] dark:text-slate-300'
                "
                @click="frequencyDays = 30"
              >
                Mensual (30d)
              </button>
            </div>
          </div>

          <div class="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-sm text-emerald-900 dark:text-emerald-200">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-extrabold">
                {{ schedulePreview.count }} cuotas de
                {{
                  currency === 'USD'
                    ? formatUsd(schedulePreview.perInstallment)
                    : formatVes(schedulePreview.perInstallment)
                }}
              </span>
              <span class="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                Cada {{ schedulePreview.freq }} días
              </span>
            </div>
            <p class="mt-1 text-xs font-medium text-emerald-800 dark:text-emerald-300/90">
              Primera cuota: <strong>{{ schedulePreview.firstDateLabel }}</strong> ·
              Última cuota: <strong>{{ schedulePreview.lastDateLabel }}</strong>
            </p>
          </div>
        </div>
      </section>

      <p
        v-if="errorMessage"
        class="rounded-2xl border border-rose-500/30 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
      >
        {{ errorMessage }}
      </p>

      <div class="flex flex-col-reverse gap-2.5 sm:flex-row">
        <NuxtLink to="/credits" class="btn-secondary min-h-[52px] sm:w-40">
          Cancelar
        </NuxtLink>
        <button
          type="submit"
          class="btn-primary min-h-[54px] flex-1 text-base sm:text-lg"
          :disabled="isSubmitting"
        >
          {{ isSubmitting ? 'Guardando fiado...' : 'Guardar Fiado' }}
        </button>
      </div>
    </form>
  </div>
</template>
