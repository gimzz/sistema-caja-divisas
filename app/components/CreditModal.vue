<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type {
  CreditCurrency,
  CreditPaymentPlan,
  CreditRateSource,
  CustomerDirectoryItemDto,
  DashboardSummaryResponse,
} from '~/types/database'

const { activeModal, modalPreset, closeOperationModal, notifyDataMutated } = useOperationModals()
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

const isOpen = computed(() => activeModal.value === 'credit')

const customers = ref<CustomerDirectoryItemDto[]>([])
const latestRates = ref<DashboardSummaryResponse['latestRates']>({ EUR: null, USDT: null })

// Core fields
const currency = ref<CreditCurrency>('USD')
const principalAmount = ref<number | null>(null)
const referenceCurrencyCode = ref<CreditRateSource>('USDT')
const initialRate = ref<number | null>(null)

// Who & Why
const personMode = ref<'new' | 'existing'>('new')
const customerId = ref<string | null>(null)
const customerFullName = ref('')
const customerPhone = ref('')
const reason = ref('')
const notes = ref('')
const showNotes = ref(false)

// Dates & Payment Plan
const issuedAtLocal = ref(toDateTimeLocalInput(new Date()))
const showIssuedPicker = ref(false)
const paymentPlan = ref<CreditPaymentPlan>('SINGLE')
const installmentCount = ref<number>(3)
const frequencyDays = ref<7 | 15 | 30>(15)
const firstDueDate = ref(toLocalDateKey(new Date()))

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

function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  if (!y || !m || !d) return dateKey
  const date = new Date(y, m - 1, d + days)
  return toLocalDateKey(date)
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

const schedulePreview = computed(() => {
  const count = paymentPlan.value === 'SINGLE' ? 1 : Math.max(2, Math.min(60, Number(installmentCount.value || 2)))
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

async function loadContext() {
  try {
    const [dashboardRes, customersRes] = await Promise.all([
      $fetch<DashboardSummaryResponse>('/api/dashboard'),
      $fetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
    ])
    latestRates.value = dashboardRes.latestRates ?? { EUR: null, USDT: null }
    customers.value = customersRes.items ?? []

    if (!initialRate.value || initialRate.value <= 0) {
      if (latestRates.value.USDT) {
        referenceCurrencyCode.value = 'USDT'
        initialRate.value = latestRates.value.USDT.rateValue
      } else if (latestRates.value.EUR) {
        referenceCurrencyCode.value = 'EUR'
        initialRate.value = latestRates.value.EUR.rateValue
      }
    }
  } catch {
    // Non-blocking
  }
}

function resetForm() {
  const preset = modalPreset.value
  currency.value = preset.method === 'VES_BANK' ? 'VES' : 'USD'
  principalAmount.value = null
  referenceCurrencyCode.value = preset.currency === 'EUR' ? 'EUR' : 'USDT'
  initialRate.value = preset.rate ?? null

  personMode.value = 'new'
  customerId.value = null
  customerFullName.value = ''
  customerPhone.value = ''
  reason.value = ''
  notes.value = ''
  showNotes.value = false

  const now = new Date()
  issuedAtLocal.value = toDateTimeLocalInput(now)
  showIssuedPicker.value = false
  paymentPlan.value = 'SINGLE'
  installmentCount.value = 3
  frequencyDays.value = 15
  firstDueDate.value = addDays(toLocalDateKey(now), 7)
  errorMessage.value = null
}

watch(isOpen, (open) => {
  if (open) {
    resetForm()
    loadContext()
  }
})

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && isOpen.value && !isSubmitting.value) {
    closeOperationModal()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
})

async function handleSubmit() {
  errorMessage.value = null

  if (numericPrincipal.value <= 0) {
    errorMessage.value = 'Ingresa el monto del fiado mayor a 0.'
    return
  }

  if (numericRate.value <= 0) {
    errorMessage.value = 'Ingresa la tasa de referencia del día (Bs/$) mayor a 0.'
    return
  }

  const hasCustomer =
    (personMode.value === 'existing' && Boolean(customerId.value)) ||
    (personMode.value === 'new' && customerFullName.value.trim().length > 0)
  if (!hasCustomer) {
    errorMessage.value = 'Indica a quién le fiaste (selecciona o escribe el nombre).'
    return
  }

  if (reason.value.trim().length < 2) {
    errorMessage.value = 'Indica brevemente por qué fue el fiado (concepto/producto).'
    return
  }

  if (!firstDueDate.value) {
    errorMessage.value = 'Selecciona la fecha de cobro / primera cuota.'
    return
  }

  const count = paymentPlan.value === 'SINGLE' ? 1 : Math.max(2, Math.min(60, Number(installmentCount.value || 2)))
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
    closeOperationModal()
    notifyDataMutated(
      `✓ Fiado registrado (${amountText} · ${paymentPlan.value === 'SINGLE' ? 'Pago único' : `${count} cuotas`})`,
    )
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo registrar el fiado.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isOpen"
      class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-0 backdrop-blur-sm sm:items-center sm:p-4 md:p-6"
      @click.self="!isSubmitting && closeOperationModal()"
    >
      <div
        class="flex max-h-[96dvh] min-h-[88dvh] w-full max-w-none flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0d131c] sm:min-h-0 sm:max-h-[90dvh] sm:max-w-2xl sm:rounded-3xl lg:max-w-3xl"
      >
        <!-- Sticky Spacious Header -->
        <div
          class="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-7 sm:py-5"
        >
          <div class="flex items-center gap-3">
            <span
              class="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15 text-lg font-extrabold text-amber-600 dark:text-amber-400"
            >
              ⏱
            </span>
            <div>
              <h2 class="text-lg font-extrabold text-slate-900 dark:text-white sm:text-xl">
                Registrar Fiado (Crédito)
              </h2>
              <p class="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
                Control de deudores, plan de cuotas y brecha cambiaria
              </p>
            </div>
          </div>

          <button
            type="button"
            class="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-base font-bold text-slate-600 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            aria-label="Cerrar modal"
            :disabled="isSubmitting"
            @click="closeOperationModal"
          >
            ✕
          </button>
        </div>

        <!-- Smooth Scrollable Body -->
        <form
          id="credit-modal-form"
          class="flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7 sm:py-6"
          @submit.prevent="handleSubmit"
        >
          <!-- 1. Currency Selector -->
          <div class="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5 dark:bg-[#111823]">
            <button
              type="button"
              class="min-h-[48px] rounded-xl px-3 py-2 text-sm font-extrabold transition sm:text-base"
              :class="
                currency === 'VES'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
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
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              "
              @click="currency = 'USD'"
            >
              $ Dólares
            </button>
          </div>

          <!-- 2. Hero Amount + Reference Rate -->
          <div
            class="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111823] sm:p-5"
          >
            <div>
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <label class="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Monto fiado ({{ currency === 'USD' ? 'USD' : 'Bs.D' }})
                </label>
                <span
                  v-if="equivalentDisplay"
                  class="text-xs font-bold text-slate-500 dark:text-slate-400"
                >
                  Equiv: {{ equivalentDisplay }}
                </span>
              </div>
              <div class="flex items-center gap-2.5">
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

            <!-- Reference Rate of the Day -->
            <div class="space-y-2.5 border-t border-slate-200 pt-3.5 dark:border-slate-800">
              <div class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div class="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
                  <button
                    type="button"
                    class="min-h-[40px] rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition"
                    :class="
                      referenceCurrencyCode === 'USDT'
                        ? 'bg-emerald-500 text-slate-950 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    "
                    @click="selectRateSource('USDT')"
                  >
                    USDT
                  </button>
                  <button
                    type="button"
                    class="min-h-[40px] rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition"
                    :class="
                      referenceCurrencyCode === 'EUR'
                        ? 'bg-blue-500 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    "
                    @click="selectRateSource('EUR')"
                  >
                    Euro BCV
                  </button>
                  <button
                    type="button"
                    class="min-h-[40px] rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition"
                    :class="
                      referenceCurrencyCode === 'CUSTOM'
                        ? 'bg-slate-900 text-white shadow-sm dark:bg-white dark:text-slate-950'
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
                    class="min-h-[44px] w-32 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-right text-base font-extrabold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-[#0d131c] dark:text-white"
                  >
                  <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">Bs</span>
                </div>
              </div>
              <p class="text-xs text-slate-500 dark:text-slate-400">
                Se guarda esta tasa base ({{ numericRate > 0 ? `${formatRate(numericRate)} Bs/$` : '—' }}) para medir la brecha cambiaria en cada cuota o abono.
              </p>
            </div>
          </div>

          <!-- 3. ¿A quién le fiaste? -->
          <div
            class="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111823]"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-bold text-slate-800 dark:text-slate-100">
                ¿A quién le fiaste? <span class="text-rose-500">*</span>
              </span>
              <div class="inline-flex rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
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
                  Existente ({{ customers.length }})
                </button>
              </div>
            </div>

            <select
              v-if="personMode === 'existing'"
              v-model="customerId"
              class="field-input min-h-[48px] text-base"
            >
              <option :value="null">-- Seleccionar persona --</option>
              <option v-for="c in customers" :key="c.id" :value="c.id">
                {{ c.fullName }} {{ c.phone ? `(${c.phone})` : '' }}
              </option>
            </select>

            <div v-else class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                v-model="customerFullName"
                type="text"
                maxlength="150"
                placeholder="Nombre completo *"
                class="field-input min-h-[48px] text-base"
              >
              <input
                v-model="customerPhone"
                type="tel"
                maxlength="40"
                placeholder="Teléfono (opcional)"
                class="field-input min-h-[48px] text-base"
              >
            </div>
          </div>

          <!-- 4. ¿Por qué fue? + Fecha -->
          <div class="space-y-3">
            <div>
              <label class="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                ¿Por qué fue? (Concepto / producto) *
              </label>
              <input
                v-model="reason"
                type="text"
                required
                maxlength="500"
                placeholder="Ej: Calzado deportivo, mercancía a crédito, préstamo..."
                class="field-input min-h-[48px] text-base"
              >
            </div>

            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition"
                :class="
                  showIssuedPicker
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-300'
                "
                @click="showIssuedPicker = !showIssuedPicker"
              >
                📅 Emisión: {{ issuedChipLabel }}
              </button>

              <button
                type="button"
                class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition"
                :class="
                  showNotes
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-300'
                "
                @click="showNotes = !showNotes"
              >
                {{ showNotes ? '✓ Nota' : '+ Nota' }}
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
              placeholder="Observación adicional (opcional)"
              class="field-input min-h-[48px] text-base"
            >
          </div>

          <!-- 5. Plan de Pago (Pago único vs Cuotas) -->
          <div
            class="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111823] sm:p-5"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-sm font-extrabold text-slate-900 dark:text-white">
                Plan de Pago
              </span>
              <div class="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  class="min-h-[42px] rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition sm:text-sm"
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
                  class="min-h-[42px] rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition sm:text-sm"
                  :class="
                    paymentPlan === 'INSTALLMENTS'
                      ? 'bg-emerald-500 text-slate-950 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  "
                  @click="paymentPlan = 'INSTALLMENTS'"
                >
                  Cuotas
                </button>
              </div>
            </div>

            <!-- Single payment due date -->
            <div v-if="paymentPlan === 'SINGLE'" class="space-y-1.5">
              <label class="block text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Fecha estimada de cobro
              </label>
              <input
                v-model="firstDueDate"
                type="date"
                required
                class="field-input min-h-[48px] text-base"
              >
            </div>

            <!-- Installments configuration -->
            <div v-else class="space-y-4">
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div class="space-y-2">
                  <label class="block text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                    Cantidad de cuotas
                  </label>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <button
                      v-for="preset in [2, 3, 4, 6]"
                      :key="preset"
                      type="button"
                      class="min-h-[44px] min-w-[44px] rounded-xl border text-sm font-extrabold transition"
                      :class="
                        installmentCount === preset
                          ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                          : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-[#0d131c] dark:text-slate-200'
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
                      class="field-input min-h-[44px] w-20 text-center text-base font-extrabold"
                    >
                  </div>
                </div>

                <div class="space-y-2">
                  <label class="block text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                    Fecha de 1.ª cuota
                  </label>
                  <input
                    v-model="firstDueDate"
                    type="date"
                    required
                    class="field-input min-h-[44px] text-base"
                  >
                </div>
              </div>

              <!-- Frequency selector -->
              <div class="space-y-1.5">
                <label class="block text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                  Frecuencia de cobro
                </label>
                <div class="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    class="min-h-[46px] rounded-xl border px-2 py-2 text-xs font-extrabold transition sm:text-sm"
                    :class="
                      frequencyDays === 7
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#0d131c] dark:text-slate-300'
                    "
                    @click="frequencyDays = 7"
                  >
                    Semanal (7d)
                  </button>
                  <button
                    type="button"
                    class="min-h-[46px] rounded-xl border px-2 py-2 text-xs font-extrabold transition sm:text-sm"
                    :class="
                      frequencyDays === 15
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#0d131c] dark:text-slate-300'
                    "
                    @click="frequencyDays = 15"
                  >
                    Quincenal (15d)
                  </button>
                  <button
                    type="button"
                    class="min-h-[46px] rounded-xl border px-2 py-2 text-xs font-extrabold transition sm:text-sm"
                    :class="
                      frequencyDays === 30
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#0d131c] dark:text-slate-300'
                    "
                    @click="frequencyDays = 30"
                  >
                    Mensual (30d)
                  </button>
                </div>
              </div>

              <!-- Live Schedule Preview -->
              <div
                class="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-sm text-emerald-900 dark:text-emerald-200"
              >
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
          </div>
        </form>

        <!-- Sticky Footer -->
        <div
          class="shrink-0 space-y-3 border-t border-slate-200 bg-white px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-[#0d131c] sm:px-7"
        >
          <p
            v-if="errorMessage"
            class="rounded-xl border border-rose-500/30 bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
          >
            {{ errorMessage }}
          </p>

          <button
            type="submit"
            form="credit-modal-form"
            class="btn-primary min-h-[54px] w-full text-base sm:text-lg"
            :disabled="isSubmitting"
          >
            {{ isSubmitting ? 'Guardando fiado...' : 'Confirmar Fiado' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
