<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type {
  BanknoteInputDto,
  BanknoteSearchResultDto,
  CurrencyCode,
  CustomerDirectoryItemDto,
  DashboardSummaryResponse,
  FlushBanknoteResult,
} from '~/types/database'
import type { TransferDirection } from '~/composables/useOperationModals'

type RateMode = 'USDT' | 'EUR' | 'CUSTOM'

const { activeModal, modalPreset, closeOperationModal, notifyDataMutated } = useOperationModals()
const {
  formatUsd,
  formatVes,
  formatRate,
  toDateTimeLocalInput,
  dateTimeLocalToIso,
  dateKeyToDateTimeLocal,
  roundMoney2,
  roundRate4,
} = useFormatters()

const isOpen = computed(() => activeModal.value === 'transfer')

// Live context loaded on modal open
const availableBankVes = ref(0)
const availableUsdCash = ref(0)
const latestRates = ref<DashboardSummaryResponse['latestRates']>({ EUR: null, USDT: null })
const customers = ref<CustomerDirectoryItemDto[]>([])
const inHandBanknotes = ref<BanknoteSearchResultDto[]>([])

// Direction & core amounts
const direction = ref<TransferDirection>('VES_TO_USD')
const rateMode = ref<RateMode>('USDT')
const rateValueInput = ref<number | null>(null)
const amountVes = ref<number | null>(null)
const amountUsd = ref<number | null>(null)
const lastEditedField = ref<'ves' | 'usd'>('usd')

// Date & optional collapsible toggles
const createdAtLocal = ref(toDateTimeLocalInput(new Date()))
const showDatePicker = ref(false)

const showChangeSection = ref(false)
const changeUsd = ref<number>(0)
const changeVes = ref<number>(0)
const changeBanknoteIds = ref<string[]>([])
const changeBanknotesTotal = ref<number>(0)
const receivedChangeBanknotes = ref<BanknoteInputDto[]>([])
const receivedChangeListRef = ref<{
  flushPendingSerial: () => FlushBanknoteResult
  clearDraft: () => void
} | null>(null)

const showExtrasSection = ref(false)
const commissionVes = ref<number>(0)
const description = ref('')

// Compact Counterparty selector
const personMode = ref<'new' | 'existing'>('new')
const customerId = ref<string | null>(null)
const counterpartyFullName = ref('')
const counterpartyPhone = ref('')
const counterpartyNotes = ref('')
const showPersonExtras = ref(false)

// Banknotes: incoming (Compra USD) or outgoing (Venta USD)
const receivedBanknotes = ref<BanknoteInputDto[]>([])
const receivedBanknotesListRef = ref<{
  flushPendingSerial: () => FlushBanknoteResult
  clearDraft: () => void
} | null>(null)
const spentBanknoteIds = ref<string[]>([])
const spentBanknotesTotal = ref<number>(0)

const allowNegativeBalance = ref(false)
const isSubmitting = ref(false)
const errorMessage = ref<string | null>(null)

const isBuyingUsd = computed(() => direction.value === 'VES_TO_USD')
const numericUsd = computed(() => roundMoney2(Number(amountUsd.value || 0)))
const numericVes = computed(() => roundMoney2(Number(amountVes.value || 0)))
const numericChangeUsd = computed(() =>
  showChangeSection.value ? roundMoney2(Number(changeUsd.value || 0)) : 0,
)
const numericChangeVes = computed(() =>
  showChangeSection.value ? roundMoney2(Number(changeVes.value || 0)) : 0,
)
const numericCommissionVes = computed(() =>
  showExtrasSection.value ? roundMoney2(Number(commissionVes.value || 0)) : 0,
)

const netUsd = computed(() => roundMoney2(Math.max(0, numericUsd.value - numericChangeUsd.value)))
const totalVesOutBuy = computed(() =>
  roundMoney2(numericVes.value + numericCommissionVes.value + numericChangeVes.value),
)
const netVesInSell = computed(() =>
  roundMoney2(Math.max(0, numericVes.value - numericCommissionVes.value - numericChangeVes.value)),
)

const activeRateNumeric = computed(() => {
  const n = Number(rateValueInput.value || 0)
  return Number.isFinite(n) && n > 0 ? roundRate4(n) : 0
})

const effectiveRate = computed(() => {
  if (netUsd.value <= 0) return 0
  if (isBuyingUsd.value) {
    return totalVesOutBuy.value > 0 ? roundRate4(totalVesOutBuy.value / netUsd.value) : 0
  }
  return netVesInSell.value > 0 ? roundRate4(netVesInSell.value / netUsd.value) : 0
})

// Reference rate for gain/loss spread pill
const referenceRate = computed(() => {
  const usdt = latestRates.value.USDT?.rateValue ?? 0
  const eur = latestRates.value.EUR?.rateValue ?? 0
  if (rateMode.value === 'EUR' && eur > 0) return { label: 'Euro BCV', value: eur }
  if (usdt > 0) return { label: 'USDT', value: usdt }
  if (eur > 0) return { label: 'Euro BCV', value: eur }
  return null
})

const spreadAnalysis = computed(() => {
  if (!referenceRate.value || effectiveRate.value <= 0 || netUsd.value <= 0) return null
  const ref = referenceRate.value.value
  const diffVes = isBuyingUsd.value
    ? roundMoney2((ref - effectiveRate.value) * netUsd.value)
    : roundMoney2((effectiveRate.value - ref) * netUsd.value)
  const diffUsd = roundMoney2(diffVes / ref)
  return {
    refLabel: referenceRate.value.label,
    diffVes,
    diffUsd,
    isGain: diffVes >= 0.01,
    isLoss: diffVes <= -0.01,
  }
})

const exceedsBalance = computed(() => {
  if (isBuyingUsd.value) return totalVesOutBuy.value > availableBankVes.value
  return netUsd.value > availableUsdCash.value
})

const dateChipLabel = computed(() => {
  const todayStr = toDateTimeLocalInput(new Date()).slice(0, 10)
  const selectedDay = createdAtLocal.value.slice(0, 10)
  if (!selectedDay || selectedDay === todayStr) return 'Hoy'
  const [y, m, d] = selectedDay.split('-')
  return `${d}/${m}/${y}`
})

function syncPairFromRate() {
  const r = activeRateNumeric.value
  if (r <= 0 || rateMode.value === 'CUSTOM') return
  if (lastEditedField.value === 'ves' && numericVes.value > 0) {
    amountUsd.value = roundMoney2(numericVes.value / r)
  } else if (lastEditedField.value === 'usd' && numericUsd.value > 0) {
    amountVes.value = roundMoney2(numericUsd.value * r)
  }
}

function selectRateMode(mode: RateMode) {
  rateMode.value = mode
  if (mode === 'USDT' && latestRates.value.USDT) {
    rateValueInput.value = latestRates.value.USDT.rateValue
    syncPairFromRate()
  } else if (mode === 'EUR' && latestRates.value.EUR) {
    rateValueInput.value = latestRates.value.EUR.rateValue
    syncPairFromRate()
  } else if (mode === 'CUSTOM' && effectiveRate.value > 0) {
    rateValueInput.value = effectiveRate.value
  }
}

function onVesInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value
  const val = raw === '' ? null : Number(raw)
  amountVes.value = val
  lastEditedField.value = 'ves'

  if (val !== null && val > 0) {
    if (rateMode.value !== 'CUSTOM' && activeRateNumeric.value > 0) {
      amountUsd.value = roundMoney2(val / activeRateNumeric.value)
    } else if (rateMode.value === 'CUSTOM' && numericUsd.value > 0) {
      rateValueInput.value = roundRate4(val / numericUsd.value)
    }
  } else if (rateMode.value !== 'CUSTOM') {
    amountUsd.value = null
  }
}

function onUsdInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value
  const val = raw === '' ? null : Number(raw)
  amountUsd.value = val
  lastEditedField.value = 'usd'

  if (val !== null && val > 0) {
    if (rateMode.value !== 'CUSTOM' && activeRateNumeric.value > 0) {
      amountVes.value = roundMoney2(val * activeRateNumeric.value)
    } else if (rateMode.value === 'CUSTOM' && numericVes.value > 0) {
      rateValueInput.value = roundRate4(numericVes.value / val)
    }
  } else if (rateMode.value !== 'CUSTOM') {
    amountVes.value = null
  }
}

function onRateInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value
  const val = raw === '' ? null : Number(raw)
  rateValueInput.value = val
  if (val && val > 0) {
    if (lastEditedField.value === 'ves' && numericVes.value > 0) {
      amountUsd.value = roundMoney2(numericVes.value / val)
    } else if (numericUsd.value > 0) {
      amountVes.value = roundMoney2(numericUsd.value * val)
    }
  }
}

function swapDirection() {
  direction.value = isBuyingUsd.value ? 'USD_TO_VES' : 'VES_TO_USD'
  errorMessage.value = null
  receivedBanknotes.value = []
  receivedBanknotesListRef.value?.clearDraft()
  spentBanknoteIds.value = []
  spentBanknotesTotal.value = 0
  changeBanknoteIds.value = []
  changeBanknotesTotal.value = 0
  receivedChangeBanknotes.value = []
  receivedChangeListRef.value?.clearDraft()
}

function handleSpentPickedTotal(total: number) {
  spentBanknotesTotal.value = total
  if (total > Number(amountUsd.value || 0)) {
    amountUsd.value = total
    lastEditedField.value = 'usd'
    if (activeRateNumeric.value > 0) {
      amountVes.value = roundMoney2(total * activeRateNumeric.value)
    }
  }
}

function handleChangePickedTotal(total: number) {
  changeBanknotesTotal.value = total
  if (total > Number(changeUsd.value || 0)) {
    changeUsd.value = total
  }
}

async function loadContext() {
  try {
    const [dashboardRes, customersRes, notesRes] = await Promise.all([
      $fetch<DashboardSummaryResponse>('/api/dashboard'),
      $fetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
      $fetch<{ items: BanknoteSearchResultDto[] }>('/api/banknotes/search', {
        query: { status: 'IN_HAND', limit: 200 },
      }),
    ])
    availableBankVes.value = dashboardRes.bankBalanceVes ?? 0
    availableUsdCash.value = dashboardRes.usdCashBalance ?? 0
    latestRates.value = dashboardRes.latestRates ?? { EUR: null, USDT: null }
    customers.value = customersRes.items ?? []
    inHandBanknotes.value = notesRes.items ?? []

    // Apply rate from preset or latest stored rate
    const preset = modalPreset.value
    if (preset.rate && preset.rate > 0) {
      rateValueInput.value = preset.rate
    } else if (rateMode.value === 'USDT' && latestRates.value.USDT) {
      rateValueInput.value = latestRates.value.USDT.rateValue
    } else if (rateMode.value === 'EUR' && latestRates.value.EUR) {
      rateValueInput.value = latestRates.value.EUR.rateValue
    }
  } catch {
    // Non-blocking
  }
}

function resetForm() {
  const preset = modalPreset.value
  direction.value = preset.direction ?? 'VES_TO_USD'
  rateMode.value = preset.currency === 'EUR' ? 'EUR' : 'USDT'
  rateValueInput.value = preset.rate ?? null
  amountVes.value = null
  amountUsd.value = null
  lastEditedField.value = 'usd'

  createdAtLocal.value = preset.date
    ? dateKeyToDateTimeLocal(preset.date)
    : toDateTimeLocalInput(new Date())
  showDatePicker.value = Boolean(preset.date)

  showChangeSection.value = false
  changeUsd.value = 0
  changeVes.value = 0
  changeBanknoteIds.value = []
  changeBanknotesTotal.value = 0
  receivedChangeBanknotes.value = []
  receivedChangeListRef.value?.clearDraft()

  showExtrasSection.value = false
  commissionVes.value = 0
  description.value = ''

  personMode.value = 'new'
  customerId.value = null
  counterpartyFullName.value = ''
  counterpartyPhone.value = ''
  counterpartyNotes.value = ''
  showPersonExtras.value = false

  receivedBanknotes.value = []
  receivedBanknotesListRef.value?.clearDraft()
  spentBanknoteIds.value = []
  spentBanknotesTotal.value = 0

  allowNegativeBalance.value = false
  errorMessage.value = null
}

watch(isOpen, (open) => {
  if (open) {
    resetForm()
    loadContext()
  }
})

watch(showChangeSection, (enabled) => {
  if (!enabled) {
    changeUsd.value = 0
    changeVes.value = 0
    changeBanknoteIds.value = []
    changeBanknotesTotal.value = 0
    receivedChangeBanknotes.value = []
    receivedChangeListRef.value?.clearDraft()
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

  if (numericVes.value <= 0 || numericUsd.value <= 0) {
    errorMessage.value = 'Ingresa tanto el monto en Bs.D como el monto en USD mayores a 0.'
    return
  }

  if (numericChangeUsd.value >= numericUsd.value) {
    errorMessage.value = 'El vuelto en USD debe ser menor al monto USD de la operación.'
    return
  }

  const resolvedCurrencyCode: CurrencyCode | null =
    rateMode.value === 'USDT' ? 'USDT' : rateMode.value === 'EUR' ? 'EUR' : null
  const resolvedRateValue =
    activeRateNumeric.value > 0
      ? activeRateNumeric.value
      : effectiveRate.value > 0
        ? effectiveRate.value
        : null

  if (isBuyingUsd.value) {
    // Auto-include any pending serial typed without clicking "+ Otro billete"
    let finalNotes = receivedBanknotes.value
    if (receivedBanknotesListRef.value) {
      const flushed = receivedBanknotesListRef.value.flushPendingSerial()
      if (!flushed.ok) {
        errorMessage.value = flushed.error || 'Revisa el número de serial ingresado.'
        return
      }
      finalNotes = flushed.notes
    }

    if (finalNotes.length === 0) {
      errorMessage.value = 'Escribe al menos un serial de los billetes USD recibidos.'
      return
    }

    const sumNotes = finalNotes.reduce((acc, b) => acc + b.denomination, 0)
    if (roundMoney2(sumNotes) !== numericUsd.value) {
      errorMessage.value = `Los billetes ingresados (${formatUsd(sumNotes)}) deben sumar exactamente ${formatUsd(numericUsd.value)}.`
      return
    }

    const hasCounterparty =
      (personMode.value === 'existing' && Boolean(customerId.value)) ||
      (personMode.value === 'new' && counterpartyFullName.value.trim().length > 0)
    if (!hasCounterparty) {
      errorMessage.value = 'Indica el nombre del cambista o persona que entrega los dólares.'
      return
    }

    if (changeBanknotesTotal.value > numericChangeUsd.value) {
      errorMessage.value = 'Los billetes seleccionados para vuelto superan el vuelto USD.'
      return
    }

    isSubmitting.value = true
    try {
      await $fetch('/api/usd-purchases', {
        method: 'POST',
        body: {
          amountVes: numericVes.value,
          commissionVes: numericCommissionVes.value,
          amountUsd: numericUsd.value,
          changeUsd: numericChangeUsd.value,
          changeVes: numericChangeVes.value,
          changeBanknoteIds: showChangeSection.value ? changeBanknoteIds.value : [],
          currencyCode: resolvedCurrencyCode,
          rateValue: resolvedCurrencyCode ? resolvedRateValue : null,
          customerId: personMode.value === 'existing' ? customerId.value : null,
          supplierFullName:
            personMode.value === 'new' ? counterpartyFullName.value.trim() || null : null,
          supplierPhone:
            personMode.value === 'new' && showPersonExtras.value
              ? counterpartyPhone.value.trim() || null
              : null,
          supplierNotes:
            personMode.value === 'new' && showPersonExtras.value
              ? counterpartyNotes.value.trim() || null
              : null,
          description: showExtrasSection.value ? description.value.trim() || null : null,
          banknotes: finalNotes,
          allowNegativeBalance: allowNegativeBalance.value,
          createdAt: dateTimeLocalToIso(createdAtLocal.value),
        },
      })

      closeOperationModal()
      notifyDataMutated(`✓ Transferencia guardada: +${formatUsd(netUsd.value)} (${formatVes(totalVesOutBuy.value)})`)
    } catch (err: unknown) {
      errorMessage.value =
        (err as { data?: { message?: string }; message?: string })?.data?.message ||
        'No se pudo registrar la compra de USD.'
    } finally {
      isSubmitting.value = false
    }
    return
  }

  // USD_TO_VES (Vender USD: Efectivo $ -> Banco Bs.D)
  let finalChangeNotes = receivedChangeBanknotes.value
  if (showChangeSection.value && numericChangeUsd.value > 0 && receivedChangeListRef.value) {
    const flushedChange = receivedChangeListRef.value.flushPendingSerial()
    if (!flushedChange.ok) {
      errorMessage.value = flushedChange.error || 'Revisa el serial del billete de vuelto.'
      return
    }
    finalChangeNotes = flushedChange.notes
  }

  if (spentBanknotesTotal.value > numericUsd.value) {
    errorMessage.value = 'Los billetes físicos seleccionados superan el monto USD entregado.'
    return
  }

  const changeNotesSum = finalChangeNotes.reduce((acc, b) => acc + b.denomination, 0)
  if (changeNotesSum > numericChangeUsd.value) {
    errorMessage.value = 'Los billetes de vuelto superan el vuelto USD indicado.'
    return
  }

  const hasCounterparty =
    (personMode.value === 'existing' && Boolean(customerId.value)) ||
    (personMode.value === 'new' && counterpartyFullName.value.trim().length > 0)
  if (finalChangeNotes.length > 0 && !hasCounterparty) {
    errorMessage.value = 'Indica la persona/cambista para asociar los billetes de vuelto recibidos.'
    return
  }

  isSubmitting.value = true
  try {
    await $fetch('/api/usd-sales', {
      method: 'POST',
      body: {
        amountUsd: numericUsd.value,
        amountVes: numericVes.value,
        commissionVes: numericCommissionVes.value,
        changeUsd: numericChangeUsd.value,
        changeVes: numericChangeVes.value,
        spentBanknoteIds: spentBanknoteIds.value,
        changeBanknotes: showChangeSection.value ? finalChangeNotes : [],
        currencyCode: resolvedCurrencyCode,
        rateValue: resolvedCurrencyCode ? resolvedRateValue : null,
        customerId: personMode.value === 'existing' ? customerId.value : null,
        counterpartyFullName:
          personMode.value === 'new' ? counterpartyFullName.value.trim() || null : null,
        counterpartyPhone:
          personMode.value === 'new' && showPersonExtras.value
            ? counterpartyPhone.value.trim() || null
            : null,
        counterpartyNotes:
          personMode.value === 'new' && showPersonExtras.value
            ? counterpartyNotes.value.trim() || null
            : null,
        description: showExtrasSection.value ? description.value.trim() || null : null,
        allowNegativeBalance: allowNegativeBalance.value,
        createdAt: dateTimeLocalToIso(createdAtLocal.value),
      },
    })

    closeOperationModal()
    notifyDataMutated(`✓ Venta USD guardada: -${formatUsd(netUsd.value)} → +${formatVes(netVesInSell.value)}`)
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo registrar la venta de USD.'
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
              class="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-lg font-extrabold text-emerald-600 dark:text-emerald-400"
            >
              ⇄
            </span>
            <div>
              <h2 class="text-lg font-extrabold text-slate-900 dark:text-white sm:text-xl">
                Nueva Transferencia
              </h2>
              <p class="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
                {{ isBuyingUsd ? 'Banco Bs.D → Efectivo $' : 'Efectivo $ → Banco Bs.D' }}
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

        <!-- Scrollable Modal Body -->
        <form
          id="transfer-modal-form"
          class="flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7 sm:py-6"
          @submit.prevent="handleSubmit"
        >
          <!-- 1. Direction Switcher -->
          <div class="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5 dark:bg-[#111823]">
            <button
              type="button"
              class="min-h-[46px] rounded-xl px-3 py-2 text-sm font-extrabold transition"
              :class="
                isBuyingUsd
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              "
              @click="isBuyingUsd ? null : swapDirection()"
            >
              Comprar USD (Bs → $)
            </button>
            <button
              type="button"
              class="min-h-[46px] rounded-xl px-3 py-2 text-sm font-extrabold transition"
              :class="
                !isBuyingUsd
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              "
              @click="!isBuyingUsd ? null : swapDirection()"
            >
              Vender USD ($ → Bs)
            </button>
          </div>

          <!-- 2. Spacious Dual Account Stack (ENVIASTE / RECIBISTE) -->
          <div class="relative space-y-2.5">
            <!-- ENVIASTE Card -->
            <div
              class="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111823] sm:p-5"
            >
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <span class="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Enviaste · {{ isBuyingUsd ? 'Banco Bs.D' : 'Efectivo $' }}
                </span>
                <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Disp: {{ isBuyingUsd ? formatVes(availableBankVes) : formatUsd(availableUsdCash) }}
                </span>
              </div>

              <div class="flex items-center gap-2.5">
                <span class="text-2xl font-extrabold text-slate-400">
                  {{ isBuyingUsd ? 'Bs' : '$' }}
                </span>
                <input
                  v-if="isBuyingUsd"
                  :value="amountVes ?? ''"
                  type="number"
                  step="0.01"
                  min="0"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full bg-transparent text-3xl font-extrabold tracking-tight text-slate-900 placeholder-slate-300 focus:outline-none dark:text-white dark:placeholder-slate-700 sm:text-4xl"
                  @input="onVesInput"
                >
                <input
                  v-else
                  :value="amountUsd ?? ''"
                  type="number"
                  step="0.01"
                  min="0"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full bg-transparent text-3xl font-extrabold tracking-tight text-slate-900 placeholder-slate-300 focus:outline-none dark:text-white dark:placeholder-slate-700 sm:text-4xl"
                  @input="onUsdInput"
                >
              </div>
            </div>

            <!-- Overlapping Swap Button -->
            <div class="pointer-events-none absolute inset-x-0 top-1/2 z-10 flex -translate-y-1/2 justify-end pr-4">
              <button
                type="button"
                class="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-emerald-500 text-base font-extrabold text-slate-950 shadow-md transition hover:scale-105 hover:bg-emerald-400 dark:border-[#0d131c]"
                title="Invertir sentido"
                @click="swapDirection"
              >
                ⇅
              </button>
            </div>

            <!-- RECIBISTE Card -->
            <div
              class="rounded-2xl border border-emerald-500/35 bg-emerald-50/40 p-4 dark:bg-emerald-500/[0.06] sm:p-5"
            >
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <span class="text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Recibiste · {{ isBuyingUsd ? 'Efectivo $' : 'Banco Bs.D' }}
                </span>
                <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Saldo: {{ isBuyingUsd ? formatUsd(availableUsdCash) : formatVes(availableBankVes) }}
                </span>
              </div>

              <div class="flex items-center gap-2.5">
                <span class="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
                  {{ isBuyingUsd ? '$' : 'Bs' }}
                </span>
                <input
                  v-if="isBuyingUsd"
                  :value="amountUsd ?? ''"
                  type="number"
                  step="0.01"
                  min="0"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full bg-transparent text-3xl font-extrabold tracking-tight text-emerald-700 placeholder-emerald-300 focus:outline-none dark:text-emerald-300 dark:placeholder-emerald-900 sm:text-4xl"
                  @input="onUsdInput"
                >
                <input
                  v-else
                  :value="amountVes ?? ''"
                  type="number"
                  step="0.01"
                  min="0"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full bg-transparent text-3xl font-extrabold tracking-tight text-emerald-700 placeholder-emerald-300 focus:outline-none dark:text-emerald-300 dark:placeholder-emerald-900 sm:text-4xl"
                  @input="onVesInput"
                >
              </div>
            </div>
          </div>

          <!-- 3. Inline Quick Rate Selector + Live Spread -->
          <div
            class="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111823]"
          >
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div class="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  class="min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-extrabold transition"
                  :class="
                    rateMode === 'USDT'
                      ? 'bg-emerald-500 text-slate-950 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  "
                  @click="selectRateMode('USDT')"
                >
                  USDT
                </button>
                <button
                  type="button"
                  class="min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-extrabold transition"
                  :class="
                    rateMode === 'EUR'
                      ? 'bg-blue-500 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  "
                  @click="selectRateMode('EUR')"
                >
                  Euro BCV
                </button>
                <button
                  type="button"
                  class="min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-extrabold transition"
                  :class="
                    rateMode === 'CUSTOM'
                      ? 'bg-slate-900 text-white shadow-sm dark:bg-white dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300'
                  "
                  @click="selectRateMode('CUSTOM')"
                >
                  Personalizada
                </button>
              </div>

              <div class="flex items-center justify-end gap-2">
                <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">1$ =</span>
                <input
                  :value="rateValueInput ?? ''"
                  type="number"
                  step="0.0001"
                  min="0"
                  inputmode="decimal"
                  placeholder="Tasa"
                  class="min-h-[44px] w-32 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-right text-base font-extrabold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-[#0d131c] dark:text-white"
                  @input="onRateInput"
                >
                <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">Bs</span>
              </div>
            </div>

            <!-- Live effective rate & spread pill -->
            <div
              v-if="spreadAnalysis"
              class="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold"
              :class="
                spreadAnalysis.isGain
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : spreadAnalysis.isLoss
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              "
            >
              <span>Tasa efectiva: {{ formatRate(effectiveRate) }} Bs/$</span>
              <span>
                {{
                  spreadAnalysis.isGain
                    ? `Ganancia vs ${spreadAnalysis.refLabel}: +${formatUsd(Math.abs(spreadAnalysis.diffUsd))}`
                    : spreadAnalysis.isLoss
                      ? `Diferencia vs ${spreadAnalysis.refLabel}: -${formatUsd(Math.abs(spreadAnalysis.diffUsd))}`
                      : `Igual a ${spreadAnalysis.refLabel}`
                }}
              </span>
            </div>
          </div>

          <!-- Quick Action Chips: Date, Vuelto, Comisión/Nota -->
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:text-sm"
              :class="
                showDatePicker
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-300'
              "
              @click="showDatePicker = !showDatePicker"
            >
              📅 {{ dateChipLabel }}
            </button>

            <button
              type="button"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:text-sm"
              :class="
                showChangeSection
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-300'
              "
              @click="showChangeSection = !showChangeSection"
            >
              {{ showChangeSection ? '✓ Vuelto / Cambio' : '+ Vuelto / Cambio' }}
            </button>

            <button
              type="button"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:text-sm"
              :class="
                showExtrasSection
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-300'
              "
              @click="showExtrasSection = !showExtrasSection"
            >
              {{ showExtrasSection ? '✓ Comisión / Nota' : '+ Comisión / Nota' }}
            </button>
          </div>

          <div v-if="showDatePicker">
            <input
              v-model="createdAtLocal"
              type="datetime-local"
              required
              class="field-input min-h-[48px] text-base"
            >
          </div>

          <!-- Collapsible Commission & Note -->
          <div v-if="showExtrasSection" class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              v-model.number="commissionVes"
              type="number"
              step="0.01"
              min="0"
              inputmode="decimal"
              placeholder="Comisión bancaria (Bs.D)"
              class="field-input min-h-[46px] text-base font-bold"
            >
            <input
              v-model="description"
              type="text"
              maxlength="500"
              placeholder="Nota u observación (opcional)"
              class="field-input min-h-[46px] text-base"
            >
          </div>

          <!-- 4. Spacious Counterparty (Cambista / Persona) -->
          <div
            class="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111823]"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-bold text-slate-700 dark:text-slate-200">
                {{ isBuyingUsd ? 'Cambista / Proveedor' : 'Comprador / Persona' }}
                <span v-if="isBuyingUsd" class="text-rose-500">*</span>
              </span>
              <div class="inline-flex rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  class="min-h-[36px] rounded-lg px-3 py-1 text-xs font-bold transition"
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
                  class="min-h-[36px] rounded-lg px-3 py-1 text-xs font-bold transition"
                  :class="
                    personMode === 'existing'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  "
                  @click="personMode = 'existing'; counterpartyFullName = ''"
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

            <div v-else class="space-y-2.5">
              <div class="flex gap-2">
                <input
                  v-model="counterpartyFullName"
                  type="text"
                  maxlength="150"
                  placeholder="Nombre (ej: Casa de Cambio / Carlos)"
                  class="field-input min-h-[48px] flex-1 text-base"
                >
                <button
                  type="button"
                  class="min-h-[48px] shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  @click="showPersonExtras = !showPersonExtras"
                >
                  {{ showPersonExtras ? '−' : '+ Tel' }}
                </button>
              </div>

              <div v-if="showPersonExtras" class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  v-model="counterpartyPhone"
                  type="tel"
                  maxlength="40"
                  placeholder="Teléfono (opcional)"
                  class="field-input min-h-[44px] text-sm"
                >
                <input
                  v-model="counterpartyNotes"
                  type="text"
                  maxlength="500"
                  placeholder="Nota (opcional)"
                  class="field-input min-h-[44px] text-sm"
                >
              </div>
            </div>
          </div>

          <!-- 5. Banknote Serials -->
          <BanknoteInputList
            v-if="isBuyingUsd"
            ref="receivedBanknotesListRef"
            v-model="receivedBanknotes"
            :target-usd="numericUsd > 0 ? numericUsd : undefined"
            title="Seriales USD recibidos"
            subtitle="Escribe el serial y pulsa Confirmar (o Enter si son varios billetes)."
          />

          <BanknotePickerList
            v-else-if="inHandBanknotes.length > 0"
            v-model="spentBanknoteIds"
            :available-banknotes="inHandBanknotes"
            title="Billetes físicos que entregas (opcional)"
            subtitle="Toca los seriales en caja que salen en esta venta."
            @update:selected-total="handleSpentPickedTotal"
          />

          <!-- Collapsible Vuelto / Cambio -->
          <div
            v-if="showChangeSection"
            class="space-y-3.5 rounded-2xl border border-amber-500/30 bg-amber-50/50 p-4 dark:bg-amber-500/10"
          >
            <p class="text-xs font-extrabold uppercase tracking-wide text-amber-700 dark:text-amber-300">
              {{ isBuyingUsd ? 'Vuelto que entregas' : 'Vuelto que recibes / ajustas' }}
            </p>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label class="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Vuelto USD
                </label>
                <input
                  v-model.number="changeUsd"
                  type="number"
                  step="0.01"
                  min="0"
                  inputmode="decimal"
                  class="field-input min-h-[46px] text-base font-bold"
                >
              </div>
              <div>
                <label class="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Vuelto Bs.D
                </label>
                <input
                  v-model.number="changeVes"
                  type="number"
                  step="0.01"
                  min="0"
                  inputmode="decimal"
                  class="field-input min-h-[46px] text-base font-bold"
                >
              </div>
            </div>

            <BanknotePickerList
              v-if="isBuyingUsd && numericChangeUsd > 0 && inHandBanknotes.length > 0"
              v-model="changeBanknoteIds"
              :available-banknotes="inHandBanknotes"
              title="Billetes que entregas de vuelto"
              subtitle="Se marcarán como Entregados al guardar."
              @update:selected-total="handleChangePickedTotal"
            />

            <BanknoteInputList
              v-else-if="!isBuyingUsd && numericChangeUsd > 0"
              ref="receivedChangeListRef"
              v-model="receivedChangeBanknotes"
              :target-usd="numericChangeUsd"
              :allow-partial-target="true"
              title="Seriales USD recibidos de vuelto"
              subtitle="Se incluirán automáticamente al confirmar."
            />
          </div>

          <!-- Negative balance safeguard (only shown when needed) -->
          <label
            v-if="exceedsBalance"
            class="flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-50 px-3.5 py-2.5 text-sm font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"
          >
            <input
              v-model="allowNegativeBalance"
              type="checkbox"
              class="h-5 w-5 rounded border-amber-400 text-emerald-500"
            >
            Supera el saldo actual. Permitir saldo negativo en esta operación.
          </label>
        </form>

        <!-- Sticky Spacious Footer -->
        <div
          class="shrink-0 space-y-3 border-t border-slate-200 bg-white px-5 py-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-[#0d131c] sm:px-7 sm:py-4"
        >
          <p
            v-if="errorMessage"
            class="rounded-xl border border-rose-500/30 bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
          >
            {{ errorMessage }}
          </p>

          <button
            type="submit"
            form="transfer-modal-form"
            class="btn-primary min-h-[52px] w-full text-base"
            :disabled="isSubmitting"
          >
            {{
              isSubmitting
                ? 'Guardando transferencia...'
                : isBuyingUsd
                  ? 'Confirmar Compra USD'
                  : 'Confirmar Venta USD'
            }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
