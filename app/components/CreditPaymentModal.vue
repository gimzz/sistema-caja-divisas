<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type {
  BanknoteInputDto,
  CreditRateSource,
  DashboardSummaryResponse,
  FlushBanknoteResult,
} from '~/types/database'

const { activeModal, modalPreset, closeOperationModal, notifyDataMutated } = useOperationModals()
const {
  formatUsd,
  formatVes,
  formatRate,
  toDateTimeLocalInput,
  dateTimeLocalToIso,
  roundMoney2,
  roundRate4,
} = useFormatters()

const isOpen = computed(() => activeModal.value === 'creditPayment' && Boolean(modalPreset.value.credit))
const credit = computed(() => modalPreset.value.credit ?? null)
const targetInstallment = computed(() => modalPreset.value.installment ?? null)

const latestRates = ref<DashboardSummaryResponse['latestRates']>({ EUR: null, USDT: null })

const paymentMethod = ref<'USD_CASH' | 'VES_BANK'>('VES_BANK')
const amountCreditCurrency = ref<number | null>(null)
const rateSource = ref<CreditRateSource>('USDT')
const appliedRate = ref<number | null>(null)
const paidAtLocal = ref(toDateTimeLocalInput(new Date()))
const showDatePicker = ref(false)
const notes = ref('')

const banknotes = ref<BanknoteInputDto[]>([])
const banknoteListRef = ref<{
  flushPendingSerial: () => FlushBanknoteResult
  clearDraft: () => void
} | null>(null)

const isSubmitting = ref(false)
const errorMessage = ref<string | null>(null)

const numericAmount = computed(() => roundMoney2(Number(amountCreditCurrency.value || 0)))
const numericRate = computed(() => roundRate4(Number(appliedRate.value || 0)))

// Actual cash/bank inflow amount in USD or VES
const actualCashUsd = computed(() => {
  if (!credit.value || paymentMethod.value !== 'USD_CASH' || numericAmount.value <= 0) return 0
  if (credit.value.currency === 'USD') return numericAmount.value
  return numericRate.value > 0 ? roundMoney2(numericAmount.value / numericRate.value) : 0
})

const actualBankVes = computed(() => {
  if (!credit.value || paymentMethod.value !== 'VES_BANK' || numericAmount.value <= 0) return 0
  if (credit.value.currency === 'VES') return numericAmount.value
  return numericRate.value > 0 ? roundMoney2(numericAmount.value * numericRate.value) : 0
})

// Live exchange-rate gap vs initial credit rate & vs previous payment rate
const gapPreview = computed(() => {
  if (!credit.value || numericRate.value <= 0 || numericAmount.value <= 0) return null
  const initRate = credit.value.initialRate
  const diffBsInit = roundRate4(numericRate.value - initRate)
  const pctInit = initRate > 0 ? roundMoney2(((numericRate.value - initRate) / initRate) * 100) : 0
  const usdImpactInit =
    credit.value.currency === 'VES'
      ? roundMoney2(numericAmount.value / numericRate.value - numericAmount.value / initRate)
      : roundMoney2(((numericRate.value - initRate) * numericAmount.value) / numericRate.value)

  const prevPayment =
    credit.value.payments.length > 0
      ? credit.value.payments[credit.value.payments.length - 1]
      : null
  let prevGap: { fromRate: number; diffBs: number; pct: number; usdImpact: number } | null = null
  if (prevPayment && prevPayment.appliedRate > 0) {
    const prevRate = prevPayment.appliedRate
    prevGap = {
      fromRate: prevRate,
      diffBs: roundRate4(numericRate.value - prevRate),
      pct: roundMoney2(((numericRate.value - prevRate) / prevRate) * 100),
      usdImpact:
        credit.value.currency === 'VES'
          ? roundMoney2(numericAmount.value / numericRate.value - numericAmount.value / prevRate)
          : roundMoney2(((numericRate.value - prevRate) * numericAmount.value) / numericRate.value),
    }
  }

  return {
    initRate,
    diffBsInit,
    pctInit,
    usdImpactInit,
    prevGap,
  }
})

function selectRateSource(source: CreditRateSource) {
  rateSource.value = source
  if (source === 'USDT' && latestRates.value.USDT) {
    appliedRate.value = latestRates.value.USDT.rateValue
  } else if (source === 'EUR' && latestRates.value.EUR) {
    appliedRate.value = latestRates.value.EUR.rateValue
  }
}

async function loadLatestRates() {
  try {
    const dashboardRes = await $fetch<DashboardSummaryResponse>('/api/dashboard')
    latestRates.value = dashboardRes.latestRates ?? { EUR: null, USDT: null }
    if (credit.value) {
      if (credit.value.referenceCurrencyCode === 'EUR' && latestRates.value.EUR) {
        rateSource.value = 'EUR'
        appliedRate.value = latestRates.value.EUR.rateValue
      } else if (latestRates.value.USDT) {
        rateSource.value = 'USDT'
        appliedRate.value = latestRates.value.USDT.rateValue
      } else if (latestRates.value.EUR) {
        rateSource.value = 'EUR'
        appliedRate.value = latestRates.value.EUR.rateValue
      } else {
        appliedRate.value = credit.value.initialRate
      }
    }
  } catch {
    if (credit.value && !appliedRate.value) {
      appliedRate.value = credit.value.initialRate
    }
  }
}

watch(isOpen, (open) => {
  if (open && credit.value) {
    paymentMethod.value = credit.value.currency === 'USD' ? 'USD_CASH' : 'VES_BANK'
    amountCreditCurrency.value = targetInstallment.value
      ? targetInstallment.value.remainingAmount
      : credit.value.installments.find((i) => i.status !== 'PAID')?.remainingAmount ??
        credit.value.remainingAmount
    rateSource.value = credit.value.referenceCurrencyCode
    appliedRate.value = credit.value.currentReferenceRate ?? credit.value.initialRate
    paidAtLocal.value = toDateTimeLocalInput(new Date())
    showDatePicker.value = false
    notes.value = ''
    banknotes.value = []
    banknoteListRef.value?.clearDraft()
    errorMessage.value = null
    loadLatestRates()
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
  if (!credit.value) return
  errorMessage.value = null

  let finalBanknotes = banknotes.value
  if (paymentMethod.value === 'USD_CASH' && banknoteListRef.value) {
    const flushed = banknoteListRef.value.flushPendingSerial()
    if (!flushed.ok) {
      errorMessage.value = flushed.error || 'Revisa el número de serial ingresado.'
      return
    }
    finalBanknotes = flushed.notes
  }

  if (numericAmount.value <= 0) {
    errorMessage.value = 'Ingresa un monto de abono mayor a 0.'
    return
  }

  if (numericAmount.value > credit.value.remainingAmount + 0.01) {
    errorMessage.value = `El abono supera el saldo pendiente (${
      credit.value.currency === 'USD'
        ? formatUsd(credit.value.remainingAmount)
        : formatVes(credit.value.remainingAmount)
    }).`
    return
  }

  if (numericRate.value <= 0) {
    errorMessage.value = 'Ingresa una tasa del día mayor a 0.'
    return
  }

  const notesSum = finalBanknotes.reduce((acc, b) => acc + b.denomination, 0)
  if (paymentMethod.value === 'USD_CASH' && notesSum > actualCashUsd.value) {
    errorMessage.value = `La suma de billetes (${formatUsd(notesSum)}) supera el monto recibido en USD (${formatUsd(actualCashUsd.value)}).`
    return
  }

  isSubmitting.value = true
  try {
    await $fetch(`/api/credits/${credit.value.id}/payments`, {
      method: 'POST',
      body: {
        paymentMethod: paymentMethod.value,
        amountCreditCurrency: numericAmount.value,
        appliedRate: numericRate.value,
        rateSource: rateSource.value,
        installmentId: targetInstallment.value?.id ?? null,
        banknotes: paymentMethod.value === 'USD_CASH' ? finalBanknotes : [],
        notes: notes.value.trim() || null,
        paidAt: dateTimeLocalToIso(paidAtLocal.value),
      },
    })

    const receivedText =
      paymentMethod.value === 'USD_CASH'
        ? formatUsd(actualCashUsd.value)
        : formatVes(actualBankVes.value)

    closeOperationModal()
    notifyDataMutated(`✓ Abono registrado (${receivedText}) y sumado a tu caja/banco`)
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo registrar el abono.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isOpen && credit"
      class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-0 backdrop-blur-sm sm:items-center sm:p-4 md:p-6"
      @click.self="!isSubmitting && closeOperationModal()"
    >
      <div
        class="flex max-h-[96dvh] min-h-[88dvh] w-full max-w-none flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0d131c] sm:min-h-0 sm:max-h-[90dvh] sm:max-w-2xl sm:rounded-3xl lg:max-w-3xl"
      >
        <!-- Sticky Header -->
        <div
          class="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-7 sm:py-5"
        >
          <div class="min-w-0">
            <h2 class="truncate text-lg font-extrabold text-slate-900 dark:text-white sm:text-xl">
              Registrar Abono · {{ credit.customerName }}
            </h2>
            <p class="truncate text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
              {{ credit.reason }} · Saldo pendiente:
              <strong>
                {{
                  credit.currency === 'USD'
                    ? formatUsd(credit.remainingAmount)
                    : formatVes(credit.remainingAmount)
                }}
              </strong>
            </p>
          </div>

          <button
            type="button"
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-base font-bold text-slate-600 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            aria-label="Cerrar modal"
            :disabled="isSubmitting"
            @click="closeOperationModal"
          >
            ✕
          </button>
        </div>

        <!-- Scrollable Body -->
        <form
          id="credit-payment-form"
          class="flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7 sm:py-6"
          @submit.prevent="handleSubmit"
        >
          <!-- 1. How are they paying? -->
          <div class="space-y-1.5">
            <label class="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              ¿En qué cuenta entra el pago?
            </label>
            <div class="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5 dark:bg-[#111823]">
              <button
                type="button"
                class="min-h-[48px] rounded-xl px-3 py-2 text-sm font-extrabold transition sm:text-base"
                :class="
                  paymentMethod === 'VES_BANK'
                    ? 'bg-emerald-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                "
                @click="paymentMethod = 'VES_BANK'"
              >
                Bs Banco Bs.D
              </button>
              <button
                type="button"
                class="min-h-[48px] rounded-xl px-3 py-2 text-sm font-extrabold transition sm:text-base"
                :class="
                  paymentMethod === 'USD_CASH'
                    ? 'bg-emerald-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                "
                @click="paymentMethod = 'USD_CASH'"
              >
                $ Efectivo USD
              </button>
            </div>
          </div>

          <!-- 2. Amount to credit + Quick Fill Buttons -->
          <div
            class="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111823] sm:p-5"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Monto a descontar de la deuda ({{ credit.currency }})
              </label>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-if="targetInstallment"
                  type="button"
                  class="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300"
                  @click="amountCreditCurrency = targetInstallment.remainingAmount"
                >
                  Cuota #{{ targetInstallment.installmentNumber }}
                </button>
                <button
                  type="button"
                  class="rounded-lg bg-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  @click="amountCreditCurrency = credit.remainingAmount"
                >
                  Saldo total
                </button>
              </div>
            </div>

            <div class="flex items-center gap-2.5">
              <span class="text-3xl font-extrabold text-emerald-500">
                {{ credit.currency === 'USD' ? '$' : 'Bs' }}
              </span>
              <input
                v-model.number="amountCreditCurrency"
                type="number"
                step="0.01"
                min="0"
                inputmode="decimal"
                placeholder="0.00"
                class="min-h-[48px] w-full bg-transparent text-3xl font-extrabold tracking-tight text-slate-900 placeholder-slate-300 focus:outline-none dark:text-white dark:placeholder-slate-700 sm:text-4xl"
              >
            </div>

            <div
              class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-sm font-bold text-emerald-800 dark:text-emerald-300"
            >
              <span>Entra realmente a {{ paymentMethod === 'USD_CASH' ? 'Efectivo USD' : 'Banco Bs.D' }}:</span>
              <span class="text-base font-extrabold">
                {{ paymentMethod === 'USD_CASH' ? formatUsd(actualCashUsd) : formatVes(actualBankVes) }}
              </span>
            </div>
          </div>

          <!-- 3. Today's Rate + Live Exchange-Rate Gap Preview -->
          <div
            class="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111823]"
          >
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div class="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  class="min-h-[40px] rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition"
                  :class="
                    rateSource === 'USDT'
                      ? 'bg-emerald-500 text-slate-950'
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
                    rateSource === 'EUR'
                      ? 'bg-blue-500 text-white'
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
                    rateSource === 'CUSTOM'
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300'
                  "
                  @click="selectRateSource('CUSTOM')"
                >
                  Pactada
                </button>
              </div>

              <div class="flex items-center justify-end gap-2">
                <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">Tasa cobro:</span>
                <input
                  v-model.number="appliedRate"
                  type="number"
                  step="0.0001"
                  min="0"
                  inputmode="decimal"
                  class="min-h-[44px] w-32 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-right text-base font-extrabold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-[#0d131c] dark:text-white"
                >
                <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">Bs</span>
              </div>
            </div>

            <!-- Live Exchange-Rate Gap Comparison -->
            <div
              v-if="gapPreview"
              class="space-y-1.5 rounded-xl border px-3.5 py-3 text-xs font-semibold"
              :class="
                gapPreview.diffBsInit > 0
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
              "
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Brecha vs día del fiado ({{ formatRate(gapPreview.initRate) }} → {{ formatRate(numericRate) }} Bs):
                </span>
                <span class="font-extrabold">
                  {{ gapPreview.diffBsInit >= 0 ? '+' : '' }}{{ formatRate(gapPreview.diffBsInit) }} Bs
                  ({{ gapPreview.pctInit >= 0 ? '+' : '' }}{{ gapPreview.pctInit }}%)
                </span>
              </div>
              <p class="text-[11px] opacity-90">
                <template v-if="credit.currency === 'VES'">
                  Impacto en poder de compra USD de este cobro:
                  <strong>{{ gapPreview.usdImpactInit >= 0 ? '+' : '' }}{{ formatUsd(gapPreview.usdImpactInit) }}</strong>
                </template>
                <template v-else>
                  Valor USD protegido al indexar en dólares:
                  <strong>{{ gapPreview.usdImpactInit >= 0 ? '+' : '' }}{{ formatUsd(gapPreview.usdImpactInit) }}</strong>
                </template>
              </p>

              <p
                v-if="gapPreview.prevGap"
                class="border-t border-current/15 pt-1.5 text-[11px]"
              >
                Vs cuota/pago anterior ({{ formatRate(gapPreview.prevGap.fromRate) }} → {{ formatRate(numericRate) }} Bs):
                <strong>
                  {{ gapPreview.prevGap.diffBs >= 0 ? '+' : '' }}{{ formatRate(gapPreview.prevGap.diffBs) }} Bs
                  ({{ gapPreview.prevGap.pct >= 0 ? '+' : '' }}{{ gapPreview.prevGap.pct }}%)
                </strong>
              </p>
            </div>
          </div>

          <!-- 4. Banknote serials if paying in USD_CASH -->
          <BanknoteInputList
            v-if="paymentMethod === 'USD_CASH'"
            ref="banknoteListRef"
            v-model="banknotes"
            :target-usd="actualCashUsd > 0 ? actualCashUsd : undefined"
            :allow-partial-target="true"
            title="Seriales USD recibidos (opcional / recomendado)"
            subtitle="Los billetes se suman automáticamente al Resumen y a la sección de Seriales."
          />

          <div
            v-else
            class="rounded-xl border border-blue-500/30 bg-blue-500/10 px-3.5 py-2.5 text-xs font-medium text-blue-800 dark:text-blue-200"
          >
            💡 Al cobrar en <strong>Bs.D</strong>, el sistema activará una alerta para recordarte comprar USD y proteger este monto frente a subidas de tasa.
          </div>

          <!-- Optional Date & Notes -->
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-sm font-bold text-slate-700 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-300"
              @click="showDatePicker = !showDatePicker"
            >
              📅 {{ showDatePicker ? 'Ocultar fecha' : 'Fecha del pago: Hoy' }}
            </button>
          </div>

          <input
            v-if="showDatePicker"
            v-model="paidAtLocal"
            type="datetime-local"
            class="field-input min-h-[48px] text-base"
          >

          <input
            v-model="notes"
            type="text"
            maxlength="500"
            placeholder="Referencia o nota del abono (opcional)"
            class="field-input min-h-[48px] text-base"
          >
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
            form="credit-payment-form"
            class="btn-primary min-h-[54px] w-full text-base sm:text-lg"
            :disabled="isSubmitting"
          >
            {{ isSubmitting ? 'Registrando abono...' : 'Confirmar Abono / Cuota' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
