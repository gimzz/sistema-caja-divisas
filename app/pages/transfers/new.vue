<script setup lang="ts">
import { computed, ref, watch } from 'vue'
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

const route = useRoute()
const { notifyDataMutated } = useOperationModals()
const {
  formatUsd,
  formatVes,
  formatRate,
  toDateTimeLocalInput,
  dateTimeLocalToIso,
  dateParamToDateTimeLocal,
  roundMoney2,
  roundRate4,
} = useFormatters()

const [{ data: dashboardData }, { data: customersData }, { data: inHandNotesData }] =
  await Promise.all([
    useFetch<DashboardSummaryResponse>('/api/dashboard'),
    useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
    useFetch<{ items: BanknoteSearchResultDto[] }>('/api/banknotes/search', {
      query: { status: 'IN_HAND', limit: 200 },
    }),
  ])

const availableBankVes = computed(() => dashboardData.value?.bankBalanceVes ?? 0)
const availableUsdCash = computed(() => dashboardData.value?.usdCashBalance ?? 0)
const latestRates = computed(
  () => dashboardData.value?.latestRates ?? { EUR: null, USDT: null },
)
const customers = computed(() => customersData.value?.items ?? [])
const inHandBanknotes = computed(() => inHandNotesData.value?.items ?? [])

const initialDirection: TransferDirection =
  route.query.direction === 'USD_TO_VES' ? 'USD_TO_VES' : 'VES_TO_USD'
const initialRateMode: RateMode = route.query.currency === 'EUR' ? 'EUR' : 'USDT'
const queryRateNum = typeof route.query.rate === 'string' ? Number(route.query.rate) : NaN
const initialRateValue =
  Number.isFinite(queryRateNum) && queryRateNum > 0
    ? queryRateNum
    : initialRateMode === 'EUR'
      ? (latestRates.value.EUR?.rateValue ?? latestRates.value.USDT?.rateValue ?? null)
      : (latestRates.value.USDT?.rateValue ?? latestRates.value.EUR?.rateValue ?? null)

const direction = ref<TransferDirection>(initialDirection)
const rateMode = ref<RateMode>(initialRateMode)
const rateValueInput = ref<number | null>(initialRateValue)
const amountVes = ref<number | null>(null)
const amountUsd = ref<number | null>(null)
const lastEditedField = ref<'ves' | 'usd'>('usd')

const createdAtLocal = ref(
  typeof route.query.date === 'string'
    ? dateParamToDateTimeLocal(route.query.date)
    : toDateTimeLocalInput(new Date()),
)
const showDatePicker = ref(Boolean(route.query.date))

// Optional collapsible Vuelto / Cambio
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

// Optional Commission & Note
const showExtrasSection = ref(false)
const commissionVes = ref<number>(0)
const description = ref('')

// Counterparty (Cambista / Persona)
const personMode = ref<'new' | 'existing'>('new')
const customerId = ref<string | null>(null)
const counterpartyFullName = ref('')
const counterpartyPhone = ref('')
const counterpartyNotes = ref('')
const showPersonExtras = ref(false)

// Banknotes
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
  const refVal = referenceRate.value.value
  const diffVes = isBuyingUsd.value
    ? roundMoney2((refVal - effectiveRate.value) * netUsd.value)
    : roundMoney2((effectiveRate.value - refVal) * netUsd.value)
  const diffUsd = roundMoney2(diffVes / refVal)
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

async function handleSubmit() {
  errorMessage.value = null

  if (numericVes.value <= 0 || numericUsd.value <= 0) {
    errorMessage.value = 'Escribe tanto los bolívares (Bs) como los dólares ($).'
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
      errorMessage.value = 'Anota el serial de los billetes en dólares ($) que recibiste.'
      return
    }

    const sumNotes = roundMoney2(finalNotes.reduce((acc, b) => acc + b.denomination, 0))
    if (sumNotes !== numericUsd.value) {
      errorMessage.value = `Los billetes anotados (${formatUsd(sumNotes)}) deben sumar exactamente ${formatUsd(numericUsd.value)}.`
      return
    }

    const hasCounterparty =
      (personMode.value === 'existing' && Boolean(customerId.value)) ||
      (personMode.value === 'new' && counterpartyFullName.value.trim().length > 0)
    if (!hasCounterparty) {
      errorMessage.value = 'Escribe o selecciona quién te vendió los dólares (para trazabilidad de seriales).'
      return
    }

    if (changeBanknotesTotal.value > numericChangeUsd.value) {
      errorMessage.value = 'Los billetes de vuelto superan el monto de vuelto USD.'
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

      notifyDataMutated(
        `✓ Compra de USD guardada: +${formatUsd(netUsd.value)} (${formatVes(totalVesOutBuy.value)})`,
      )
      await navigateTo('/')
    } catch (err: unknown) {
      errorMessage.value =
        (err as { data?: { message?: string }; message?: string })?.data?.message ||
        'No se pudo registrar la compra de dólares.'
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

  const changeNotesSum = roundMoney2(finalChangeNotes.reduce((acc, b) => acc + b.denomination, 0))
  if (changeNotesSum > numericChangeUsd.value) {
    errorMessage.value = 'Los billetes de vuelto superan el vuelto USD indicado.'
    return
  }

  const hasCounterparty =
    (personMode.value === 'existing' && Boolean(customerId.value)) ||
    (personMode.value === 'new' && counterpartyFullName.value.trim().length > 0)
  if (finalChangeNotes.length > 0 && !hasCounterparty) {
    errorMessage.value = 'Escribe o selecciona la persona para guardar los seriales del vuelto.'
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

    notifyDataMutated(
      `✓ Venta de USD guardada: -${formatUsd(netUsd.value)} → +${formatVes(netVesInSell.value)}`,
    )
    await navigateTo('/')
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo registrar la venta de dólares.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-2xl space-y-5">
    <div>
      <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">
        Transferencias (Bs ⇄ $)
      </h1>
      <p class="text-sm text-slate-500 dark:text-slate-400">
        Cambia bolívares de tu banco a dólares en efectivo (o al revés) y mira al instante si ganaste o perdiste frente a la tasa.
      </p>
    </div>

    <ModuleHelpBanner
      storage-key="transferencias"
      title="¿Cómo usar Transferencias?"
      summary="Aquí cambias plata entre tus propias cuentas: Banco en bolívares (Bs) y Dólares en efectivo ($)."
      :tips="[
        'Comprar USD (Bs → $): transfieres bolívares del banco y recibes billetes en dólares (anota sus seriales y quién te los cambió).',
        'Vender USD ($ → Bs): entregas billetes de tu caja y recibes bolívares en tu banco.',
        'Puedes elegir Tasa USDT, Euro BCV o Personalizada para poner exactamente lo que pagaste y lo que recibiste.',
      ]"
    />

    <form class="space-y-5" @submit.prevent="handleSubmit">
      <!-- 1. Direction Switcher -->
      <section class="card space-y-4">
        <div class="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5 dark:bg-[#0b1017]">
          <button
            type="button"
            class="min-h-[48px] rounded-xl px-3 py-2 text-sm font-extrabold transition sm:text-base"
            :class="
              isBuyingUsd
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            "
            @click="isBuyingUsd ? null : swapDirection()"
          >
            Comprar $ (Bs → $)
          </button>
          <button
            type="button"
            class="min-h-[48px] rounded-xl px-3 py-2 text-sm font-extrabold transition sm:text-base"
            :class="
              !isBuyingUsd
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            "
            @click="!isBuyingUsd ? null : swapDirection()"
          >
            Vender $ ($ → Bs)
          </button>
        </div>

        <!-- Dual ENVIASTE / RECIBISTE Cards -->
        <div class="relative space-y-2.5">
          <!-- ENVIASTE -->
          <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-[#0b1017]">
            <div class="mb-1.5 flex items-center justify-between gap-2">
              <span class="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Enviaste · {{ isBuyingUsd ? 'Banco en bolívares (Bs)' : 'Dólares en efectivo ($)' }}
              </span>
              <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Tienes: {{ isBuyingUsd ? formatVes(availableBankVes) : formatUsd(availableUsdCash) }}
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
                class="min-h-[48px] w-full bg-transparent text-3xl font-extrabold tracking-tight text-slate-900 placeholder-slate-300 focus:outline-none dark:text-white dark:placeholder-slate-700 sm:text-4xl"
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
                class="min-h-[48px] w-full bg-transparent text-3xl font-extrabold tracking-tight text-slate-900 placeholder-slate-300 focus:outline-none dark:text-white dark:placeholder-slate-700 sm:text-4xl"
                @input="onUsdInput"
              >
            </div>
          </div>

          <!-- Swap Button -->
          <div class="pointer-events-none absolute inset-x-0 top-1/2 z-10 flex -translate-y-1/2 justify-end pr-4">
            <button
              type="button"
              class="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-emerald-500 text-base font-extrabold text-slate-950 shadow-md transition hover:scale-105 hover:bg-emerald-400 dark:border-[#111823]"
              title="Cambiar sentido"
              @click="swapDirection"
            >
              ⇅
            </button>
          </div>

          <!-- RECIBISTE -->
          <div class="rounded-2xl border border-emerald-500/35 bg-emerald-50/40 p-4 dark:bg-emerald-500/[0.06]">
            <div class="mb-1.5 flex items-center justify-between gap-2">
              <span class="text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Recibiste · {{ isBuyingUsd ? 'Dólares en efectivo ($)' : 'Banco en bolívares (Bs)' }}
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
                class="min-h-[48px] w-full bg-transparent text-3xl font-extrabold tracking-tight text-emerald-700 placeholder-emerald-300 focus:outline-none dark:text-emerald-300 dark:placeholder-emerald-900 sm:text-4xl"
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
                class="min-h-[48px] w-full bg-transparent text-3xl font-extrabold tracking-tight text-emerald-700 placeholder-emerald-300 focus:outline-none dark:text-emerald-300 dark:placeholder-emerald-900 sm:text-4xl"
                @input="onVesInput"
              >
            </div>
          </div>
        </div>
      </section>

      <!-- 2. Rate Selector + Live Conversion / Spread -->
      <section class="card space-y-3">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-[#0b1017]">
            <button
              type="button"
              class="min-h-[42px] rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition sm:text-sm"
              :class="
                rateMode === 'USDT'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              "
              @click="selectRateMode('USDT')"
            >
              Tasa USDT
            </button>
            <button
              type="button"
              class="min-h-[42px] rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition sm:text-sm"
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
              class="min-h-[42px] rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition sm:text-sm"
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
              class="min-h-[46px] w-32 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-right text-base font-extrabold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-[#0b1017] dark:text-white"
              @input="onRateInput"
            >
            <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">Bs</span>
          </div>
        </div>

        <div
          v-if="spreadAnalysis"
          class="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-bold sm:text-sm"
          :class="
            spreadAnalysis.isGain
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : spreadAnalysis.isLoss
                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          "
        >
          <span>Tasa real del cambio: {{ formatRate(effectiveRate) }} Bs/$</span>
          <span>
            {{
              spreadAnalysis.isGain
                ? `Ahorro / Ganancia vs ${spreadAnalysis.refLabel}: +${formatUsd(Math.abs(spreadAnalysis.diffUsd))}`
                : spreadAnalysis.isLoss
                  ? `Diferencia vs ${spreadAnalysis.refLabel}: -${formatUsd(Math.abs(spreadAnalysis.diffUsd))}`
                  : `Igual a tasa ${spreadAnalysis.refLabel}`
            }}
          </span>
        </div>

        <!-- Quick chips: Date, Vuelto, Commission/Note -->
        <div class="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition"
            :class="
              showDatePicker
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-[#0b1017] dark:text-slate-300'
            "
            @click="showDatePicker = !showDatePicker"
          >
            📅 Fecha: {{ dateChipLabel }}
          </button>

          <button
            type="button"
            class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition"
            :class="
              showChangeSection
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-[#0b1017] dark:text-slate-300'
            "
            @click="showChangeSection = !showChangeSection"
          >
            {{ showChangeSection ? '✓ Con vuelto' : '+ Vuelto / Cambio' }}
          </button>

          <button
            type="button"
            class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition"
            :class="
              showExtrasSection
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-[#0b1017] dark:text-slate-300'
            "
            @click="showExtrasSection = !showExtrasSection"
          >
            {{ showExtrasSection ? '✓ Comisión / Nota' : '+ Comisión / Nota' }}
          </button>
        </div>

        <input
          v-if="showDatePicker"
          v-model="createdAtLocal"
          type="datetime-local"
          required
          class="field-input min-h-[48px] text-base"
        >

        <div v-if="showExtrasSection" class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <input
            v-model.number="commissionVes"
            type="number"
            step="0.01"
            min="0"
            inputmode="decimal"
            placeholder="Comisión bancaria (Bs)"
            class="field-input min-h-[48px] text-base font-bold"
          >
          <input
            v-model="description"
            type="text"
            maxlength="500"
            placeholder="Nota u observación (opcional)"
            class="field-input min-h-[48px] text-base"
          >
        </div>
      </section>

      <!-- 3. Counterparty -->
      <section class="card space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="text-sm font-extrabold text-slate-900 dark:text-white">
              {{ isBuyingUsd ? '¿Quién te vendió los dólares?' : '¿A quién le vendiste los dólares?' }}
              <span v-if="isBuyingUsd" class="text-rose-500">*</span>
            </p>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              {{ isBuyingUsd ? 'Para saber quién te dio cada billete en $ si sale falso.' : 'Opcional (solo necesario si te devuelven billetes de vuelto).' }}
            </p>
          </div>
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
              @click="personMode = 'existing'; counterpartyFullName = ''"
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

        <div v-else class="space-y-2.5">
          <div class="flex gap-2">
            <input
              v-model="counterpartyFullName"
              type="text"
              maxlength="150"
              placeholder="Ej: Casa de Cambio / Carlos"
              class="field-input min-h-[48px] flex-1 text-base"
            >
            <button
              type="button"
              class="min-h-[48px] shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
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
              class="field-input min-h-[48px] text-base"
            >
            <input
              v-model="counterpartyNotes"
              type="text"
              maxlength="500"
              placeholder="Nota (opcional)"
              class="field-input min-h-[48px] text-base"
            >
          </div>
        </div>
      </section>

      <!-- 4. Banknote Serials -->
      <BanknoteInputList
        v-if="isBuyingUsd"
        ref="receivedBanknotesListRef"
        v-model="receivedBanknotes"
        :target-usd="numericUsd > 0 ? numericUsd : undefined"
        title="Seriales de los dólares ($) que recibiste"
        subtitle="Anota la denominación y serial de cada billete para guardarlos en Seriales."
      />

      <BanknotePickerList
        v-else-if="inHandBanknotes.length > 0"
        v-model="spentBanknoteIds"
        :available-banknotes="inHandBanknotes"
        title="¿Qué billetes de tu caja entregaste? (opcional)"
        subtitle="Toca los billetes que salen de tu caja para descontarlos del inventario."
        @update:selected-total="handleSpentPickedTotal"
      />

      <!-- Collapsible Vuelto / Cambio -->
      <section
        v-if="showChangeSection"
        class="space-y-4 rounded-2xl border border-amber-500/30 bg-amber-50/50 p-4 dark:bg-amber-500/10"
      >
        <p class="text-xs font-extrabold uppercase tracking-wide text-amber-700 dark:text-amber-300">
          {{ isBuyingUsd ? 'Vuelto que entregaste al cambista' : 'Vuelto que te devolvieron' }}
        </p>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Vuelto en dólares ($)
            </label>
            <input
              v-model.number="changeUsd"
              type="number"
              step="0.01"
              min="0"
              inputmode="decimal"
              class="field-input min-h-[48px] text-base font-bold"
            >
          </div>
          <div>
            <label class="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Vuelto en bolívares (Bs)
            </label>
            <input
              v-model.number="changeVes"
              type="number"
              step="0.01"
              min="0"
              inputmode="decimal"
              class="field-input min-h-[48px] text-base font-bold"
            >
          </div>
        </div>

        <BanknotePickerList
          v-if="isBuyingUsd && numericChangeUsd > 0 && inHandBanknotes.length > 0"
          v-model="changeBanknoteIds"
          :available-banknotes="inHandBanknotes"
          title="Billetes de tu caja entregados de vuelto"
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
      </section>

      <label
        v-if="exceedsBalance"
        class="flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"
      >
        <input
          v-model="allowNegativeBalance"
          type="checkbox"
          class="h-5 w-5 rounded border-amber-400 text-emerald-500"
        >
        Supera tu saldo actual. Permitir guardar con saldo negativo.
      </label>

      <p
        v-if="errorMessage"
        class="rounded-2xl border border-rose-500/30 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
      >
        {{ errorMessage }}
      </p>

      <div class="flex flex-col-reverse gap-2.5 sm:flex-row">
        <NuxtLink to="/" class="btn-secondary min-h-[52px] sm:w-40">
          Cancelar
        </NuxtLink>
        <button
          type="submit"
          class="btn-primary min-h-[54px] flex-1 text-base sm:text-lg"
          :disabled="isSubmitting"
        >
          {{
            isSubmitting
              ? 'Guardando transferencia...'
              : isBuyingUsd
                ? 'Confirmar Compra de USD'
                : 'Confirmar Venta de USD'
          }}
        </button>
      </div>
    </form>
  </div>
</template>
