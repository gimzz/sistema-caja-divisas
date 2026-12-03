<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type {
  BanknoteInputDto,
  BanknoteSearchResultDto,
  CategoryDto,
  CustomerDirectoryItemDto,
  FlushBanknoteResult,
  PaymentMethod,
} from '~/types/database'

const DEFAULT_INCOME_CATEGORIES = [
  'Venta',
  'Ingreso de capital / base',
  'Cobro de fiado',
  'Otro ingreso',
]

const route = useRoute()
const { notifyDataMutated } = useOperationModals()
const {
  formatUsd,
  formatVes,
  toDateTimeLocalInput,
  dateTimeLocalToIso,
  dateParamToDateTimeLocal,
  roundMoney2,
} = useFormatters()

const [{ data: customersData }, { data: inHandNotesData }, { data: categoriesData }] =
  await Promise.all([
    useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
    useFetch<{ items: BanknoteSearchResultDto[] }>('/api/banknotes/search', {
      query: { status: 'IN_HAND', limit: 200 },
    }),
    useFetch<{ items: CategoryDto[] }>('/api/categories', { query: { kind: 'INCOME' } }),
  ])

const customCategories = ref<CategoryDto[]>([])
const customers = computed(() => customersData.value?.items ?? [])
const inHandBanknotes = computed(() => inHandNotesData.value?.items ?? [])

const categoryNames = computed(() => {
  const fromApi = (categoriesData.value?.items ?? []).map((c) => c.name)
  const fromLocal = customCategories.value.map((c) => c.name)
  return Array.from(new Set([...DEFAULT_INCOME_CATEGORIES, ...fromApi, ...fromLocal]))
})

const initialMethod: PaymentMethod =
  typeof route.query.method === 'string' &&
  ['USD_CASH', 'VES_BANK', 'MIXED'].includes(route.query.method)
    ? (route.query.method as PaymentMethod)
    : 'USD_CASH'

const paymentMethod = ref<PaymentMethod>(initialMethod)
const selectedCategory = ref<string>('Venta')
const showNewCategoryInput = ref(false)
const newCategoryName = ref('')
const isCreatingCategory = ref(false)

const amountUsd = ref<number | null>(null)
const amountVes = ref<number | null>(null)
const createdAtLocal = ref(
  typeof route.query.date === 'string'
    ? dateParamToDateTimeLocal(route.query.date)
    : toDateTimeLocalInput(new Date()),
)
const showDatePicker = ref(Boolean(route.query.date))

// Customer fields (hidden & NOT required when category is Ingreso de capital / base)
const personMode = ref<'new' | 'existing'>('new')
const customerId = ref<string | null>(null)
const customerFullName = ref('')
const customerPhone = ref('')
const customerNotes = ref('')
const showPersonExtras = ref(false)

// Banknotes
const banknotes = ref<BanknoteInputDto[]>([])
const banknoteListRef = ref<{
  flushPendingSerial: () => FlushBanknoteResult
  clearDraft: () => void
} | null>(null)

// Optional collapsible sections
const showChangeSection = ref(false)
const changeUsd = ref<number>(0)
const changeVes = ref<number>(0)
const changeBanknoteIds = ref<string[]>([])
const changeBanknotesTotal = ref<number>(0)

const showNoteSection = ref(false)
const description = ref('')

const isSubmitting = ref(false)
const errorMessage = ref<string | null>(null)

const isCapitalBase = computed(() => {
  const lower = selectedCategory.value.trim().toLowerCase()
  return lower.includes('capital') || lower.includes('base')
})

const isSaleCategory = computed(
  () => selectedCategory.value.trim().toLowerCase() === 'venta',
)

const derivedTransactionType = computed<'SALE' | 'INCOME'>(() =>
  isSaleCategory.value ? 'SALE' : 'INCOME',
)

// Every physical USD bill entering via Venta or Ingreso de capital / base MUST have its serial
const requiresExactUsdSerials = computed(() => isSaleCategory.value || isCapitalBase.value)

const numericUsd = computed(() => roundMoney2(Number(amountUsd.value || 0)))
const numericVes = computed(() => roundMoney2(Number(amountVes.value || 0)))
const includesUsd = computed(
  () => paymentMethod.value === 'USD_CASH' || paymentMethod.value === 'MIXED',
)
const includesVes = computed(
  () => paymentMethod.value === 'VES_BANK' || paymentMethod.value === 'MIXED',
)

const dateChipLabel = computed(() => {
  const todayStr = toDateTimeLocalInput(new Date()).slice(0, 10)
  const selectedDay = createdAtLocal.value.slice(0, 10)
  if (!selectedDay || selectedDay === todayStr) return 'Hoy'
  const [y, m, d] = selectedDay.split('-')
  return `${d}/${m}/${y}`
})

watch(paymentMethod, (next) => {
  errorMessage.value = null
  if (next === 'USD_CASH') {
    amountVes.value = null
  } else if (next === 'VES_BANK') {
    amountUsd.value = null
    banknotes.value = []
    banknoteListRef.value?.clearDraft()
  }
})

watch(showChangeSection, (enabled) => {
  if (!enabled) {
    changeUsd.value = 0
    changeVes.value = 0
    changeBanknoteIds.value = []
    changeBanknotesTotal.value = 0
  }
})

function handleChangePickedTotal(total: number) {
  changeBanknotesTotal.value = total
  if (total > Number(changeUsd.value || 0)) {
    changeUsd.value = total
  }
}

async function addCustomCategory() {
  const trimmed = newCategoryName.value.trim()
  if (trimmed.length < 2) return
  isCreatingCategory.value = true
  try {
    const res = await $fetch<{ success: boolean; category: CategoryDto }>('/api/categories', {
      method: 'POST',
      body: { kind: 'INCOME', name: trimmed },
    })
    customCategories.value = [...customCategories.value, res.category]
    selectedCategory.value = res.category.name
  } catch {
    customCategories.value = [
      ...customCategories.value,
      { id: `local-${Date.now()}`, kind: 'INCOME', name: trimmed, isSystem: false },
    ]
    selectedCategory.value = trimmed
  } finally {
    newCategoryName.value = ''
    showNewCategoryInput.value = false
    isCreatingCategory.value = false
  }
}

async function handleSubmit() {
  errorMessage.value = null

  let finalBanknotes = banknotes.value
  if (includesUsd.value && banknoteListRef.value) {
    const flushed = banknoteListRef.value.flushPendingSerial()
    if (!flushed.ok) {
      errorMessage.value = flushed.error || 'Revisa el número de serial que escribiste.'
      return
    }
    finalBanknotes = flushed.notes
  }

  if (includesUsd.value && numericUsd.value <= 0) {
    errorMessage.value = 'Escribe cuántos dólares ($) entraron.'
    return
  }

  if (includesVes.value && numericVes.value <= 0) {
    errorMessage.value = 'Escribe cuántos bolívares (Bs) entraron.'
    return
  }

  const finalNotesSum = roundMoney2(finalBanknotes.reduce((sum, note) => sum + note.denomination, 0))

  if (includesUsd.value) {
    if (requiresExactUsdSerials.value) {
      if (finalBanknotes.length === 0) {
        errorMessage.value =
          'Anota el serial de cada billete en dólares ($) para que quede guardado en el módulo de Seriales.'
        return
      }
      if (finalNotesSum !== numericUsd.value) {
        errorMessage.value = `Los billetes anotados suman ${formatUsd(finalNotesSum)}, pero el monto es ${formatUsd(numericUsd.value)}.`
        return
      }
    } else if (finalNotesSum > numericUsd.value) {
      errorMessage.value = `La suma de billetes (${formatUsd(finalNotesSum)}) supera el monto (${formatUsd(numericUsd.value)}).`
      return
    }
  }

  // Customer is ONLY required for Venta (NEVER for Ingreso de capital / base)
  const hasCustomer =
    (personMode.value === 'existing' && Boolean(customerId.value)) ||
    (personMode.value === 'new' && customerFullName.value.trim().length > 0)

  if (isSaleCategory.value && !hasCustomer) {
    errorMessage.value = 'Escribe o elige el nombre del cliente para saber quién te entregó el pago.'
    return
  }

  const finalChangeUsd = showChangeSection.value ? roundMoney2(Number(changeUsd.value || 0)) : 0
  const finalChangeVes = showChangeSection.value ? roundMoney2(Number(changeVes.value || 0)) : 0
  if (changeBanknotesTotal.value > finalChangeUsd) {
    errorMessage.value = 'Los billetes seleccionados para vuelto superan el monto de vuelto USD.'
    return
  }

  const customNote = showNoteSection.value ? description.value.trim() : ''
  const combinedDescription = customNote
    ? `${selectedCategory.value} · ${customNote}`
    : selectedCategory.value

  isSubmitting.value = true
  try {
    await $fetch('/api/sales', {
      method: 'POST',
      body: {
        transactionType: derivedTransactionType.value,
        paymentMethod: paymentMethod.value,
        amountUsd: includesUsd.value ? numericUsd.value : 0,
        amountVes: includesVes.value ? numericVes.value : 0,
        changeUsd: finalChangeUsd,
        changeVes: finalChangeVes,
        changeBanknoteIds: showChangeSection.value ? changeBanknoteIds.value : [],
        customerId: !isCapitalBase.value && personMode.value === 'existing' ? customerId.value : null,
        customerFullName:
          !isCapitalBase.value && personMode.value === 'new'
            ? customerFullName.value.trim() || null
            : null,
        customerPhone:
          !isCapitalBase.value && personMode.value === 'new' && showPersonExtras.value
            ? customerPhone.value.trim() || null
            : null,
        customerNotes:
          !isCapitalBase.value && personMode.value === 'new' && showPersonExtras.value
            ? customerNotes.value.trim() || null
            : null,
        categoryName: selectedCategory.value,
        description: combinedDescription,
        banknotes: includesUsd.value ? finalBanknotes : [],
        createdAt: dateTimeLocalToIso(createdAtLocal.value),
      },
    })

    const summaryText =
      includesUsd.value && includesVes.value
        ? `${formatUsd(numericUsd.value)} + ${formatVes(numericVes.value)}`
        : includesUsd.value
          ? formatUsd(numericUsd.value)
          : formatVes(numericVes.value)

    notifyDataMutated(`✓ ${selectedCategory.value} guardada (${summaryText})`)
    await navigateTo('/')
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo guardar el ingreso. Revisa los datos e intenta de nuevo.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-2xl space-y-5">
    <!-- Top Header -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">
          Registrar Ingreso
        </h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Anota la plata que entra en dólares en efectivo ($) o al banco en bolívares (Bs).
        </p>
      </div>

      <NuxtLink
        to="/credits/new"
        class="inline-flex min-h-[44px] items-center rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-extrabold text-amber-700 transition hover:bg-amber-500/20 dark:text-amber-300 sm:text-sm"
      >
        ⏱ ¿Es Fiado? Anotar aquí →
      </NuxtLink>
    </div>

    <!-- Discreet Module Mini-Tutorial -->
    <ModuleHelpBanner
      storage-key="ingresos"
      title="¿Cómo usar Ingresos?"
      summary="Usa esta pantalla cada vez que te entre dinero: una venta del día, la base inicial de caja o cualquier otro ingreso."
      :tips="[
        'Si eliges Ingreso de capital / base no necesitas poner cliente; solo anota el monto y, si es en $, los seriales de tus billetes.',
        'En Venta en dólares ($), anota el cliente y el serial de cada billete: si alguno sale falso, sabrás al instante quién te lo dio.',
        'No hace falta darle a + Otro billete si es uno solo: escribe el serial y pulsa Guardar Ingreso directo.',
      ]"
    />

    <form class="space-y-5" @submit.prevent="handleSubmit">
      <!-- 1. Currency Selector -->
      <section class="card space-y-3">
        <label class="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          1. ¿En qué moneda te pagaron?
        </label>
        <div class="grid grid-cols-3 gap-2 rounded-2xl bg-slate-100 p-1.5 dark:bg-[#0b1017]">
          <button
            type="button"
            class="min-h-[48px] rounded-xl px-2 py-2 text-sm font-extrabold transition sm:text-base"
            :class="
              paymentMethod === 'VES_BANK'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            "
            @click="paymentMethod = 'VES_BANK'"
          >
            Bs Bolívares
          </button>
          <button
            type="button"
            class="min-h-[48px] rounded-xl px-2 py-2 text-sm font-extrabold transition sm:text-base"
            :class="
              paymentMethod === 'USD_CASH'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            "
            @click="paymentMethod = 'USD_CASH'"
          >
            $ Dólares
          </button>
          <button
            type="button"
            class="min-h-[48px] rounded-xl px-2 py-2 text-sm font-extrabold transition sm:text-base"
            :class="
              paymentMethod === 'MIXED'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            "
            @click="paymentMethod = 'MIXED'"
          >
            Mixto ($+Bs)
          </button>
        </div>

        <!-- Hero Amount Input -->
        <div class="space-y-4 pt-2">
          <div v-if="includesUsd">
            <label class="mb-1.5 block text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              ¿Cuánto entró en dólares en efectivo ($)?
            </label>
            <div
              class="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 focus-within:border-emerald-500 dark:border-slate-800 dark:bg-[#0b1017]"
            >
              <span class="text-3xl font-extrabold text-emerald-500">$</span>
              <input
                v-model.number="amountUsd"
                type="number"
                step="0.01"
                min="0"
                inputmode="decimal"
                placeholder="0.00"
                class="min-h-[48px] w-full bg-transparent text-3xl font-extrabold tracking-tight text-slate-900 placeholder-slate-300 focus:outline-none dark:text-white dark:placeholder-slate-700 sm:text-4xl"
              >
            </div>
          </div>

          <div v-if="includesVes">
            <label class="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              ¿Cuánto entró al banco en bolívares (Bs)?
            </label>
            <div
              class="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 focus-within:border-emerald-500 dark:border-slate-800 dark:bg-[#0b1017]"
            >
              <span class="text-2xl font-extrabold text-slate-400">Bs</span>
              <input
                v-model.number="amountVes"
                type="number"
                step="0.01"
                min="0"
                inputmode="decimal"
                placeholder="0.00"
                class="min-h-[48px] w-full bg-transparent text-3xl font-extrabold tracking-tight text-slate-900 placeholder-slate-300 focus:outline-none dark:text-white dark:placeholder-slate-700 sm:text-4xl"
              >
            </div>
          </div>
        </div>
      </section>

      <!-- 2. Clear Category Selector -->
      <section class="card space-y-3">
        <div class="flex items-center justify-between gap-2">
          <label class="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            2. ¿De qué es este ingreso? (Categoría)
          </label>
          <button
            type="button"
            class="text-xs font-bold text-emerald-600 hover:underline dark:text-emerald-400"
            @click="showNewCategoryInput = !showNewCategoryInput"
          >
            {{ showNewCategoryInput ? 'Cancelar' : '+ Crear categoría' }}
          </button>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            v-for="cat in categoryNames"
            :key="cat"
            type="button"
            class="min-h-[46px] rounded-xl border px-4 py-2 text-sm font-bold transition"
            :class="
              selectedCategory === cat
                ? 'border-emerald-500 bg-emerald-500 text-slate-950 shadow-sm'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-500/40 dark:border-slate-800 dark:bg-[#0b1017] dark:text-slate-200'
            "
            @click="selectedCategory = cat"
          >
            {{ cat }}
          </button>
        </div>

        <div v-if="showNewCategoryInput" class="flex gap-2 pt-1">
          <input
            v-model="newCategoryName"
            type="text"
            maxlength="80"
            placeholder="Ej: Venta al mayor, Comisión..."
            class="field-input min-h-[48px] flex-1 text-base"
            @keydown.enter.prevent="addCustomCategory"
          >
          <button
            type="button"
            class="btn-primary min-h-[48px] shrink-0 px-4 text-sm"
            :disabled="isCreatingCategory || newCategoryName.trim().length < 2"
            @click="addCustomCategory"
          >
            Agregar
          </button>
        </div>

        <!-- Helpful indicator when Ingreso de capital / base is selected -->
        <p
          v-if="isCapitalBase"
          class="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200"
        >
          ✓ Para <strong>Ingreso de capital / base</strong> no necesitas escribir cliente.
          {{ includesUsd ? 'Solo anota abajo el serial de cada billete en $ para que quede en tu inventario.' : '' }}
        </p>
      </section>

      <!-- 3. Customer Block (HIDDEN for Ingreso de capital / base!) -->
      <section v-if="!isCapitalBase" class="card space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="text-sm font-extrabold text-slate-900 dark:text-white">
              3. ¿Quién te pagó?
              <span v-if="isSaleCategory" class="text-rose-500">*</span>
              <span v-else class="text-xs font-medium text-slate-400">(opcional)</span>
            </p>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              Si un billete en $ llega a salir falso, aquí queda guardado quién te lo dio.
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
          <option :value="null">-- Elige un cliente --</option>
          <option v-for="c in customers" :key="c.id" :value="c.id">
            {{ c.fullName }} {{ c.phone ? `(${c.phone})` : '' }}
          </option>
        </select>

        <div v-else class="space-y-2.5">
          <div class="flex gap-2">
            <input
              v-model="customerFullName"
              type="text"
              maxlength="150"
              placeholder="Ej: María Pérez"
              class="field-input min-h-[48px] flex-1 text-base"
            >
            <button
              type="button"
              class="min-h-[48px] shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              @click="showPersonExtras = !showPersonExtras"
            >
              {{ showPersonExtras ? '−' : '+ Tel' }}
            </button>
          </div>

          <div v-if="showPersonExtras" class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              v-model="customerPhone"
              type="tel"
              maxlength="40"
              placeholder="Teléfono (ej: 0414-1234567)"
              class="field-input min-h-[48px] text-base"
            >
            <input
              v-model="customerNotes"
              type="text"
              maxlength="500"
              placeholder="Referencia rápida (opcional)"
              class="field-input min-h-[48px] text-base"
            >
          </div>
        </div>
      </section>

      <!-- 4. Banknote Serials (Mandatory for USD cash in Venta & Capital/Base!) -->
      <BanknoteInputList
        v-if="includesUsd"
        ref="banknoteListRef"
        v-model="banknotes"
        :target-usd="numericUsd > 0 ? numericUsd : undefined"
        :allow-partial-target="!requiresExactUsdSerials"
        title="Seriales de los billetes en dólares ($)"
        subtitle="Elige de cuánto es el billete, escribe el serial y pulsa Guardar (o Enter si son varios)."
      />

      <!-- Optional Extras: Date, Vuelto, Note -->
      <section class="card space-y-3">
        <div class="flex flex-wrap gap-2">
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
            {{ showChangeSection ? '✓ Con vuelto' : '+ ¿Diste vuelto?' }}
          </button>

          <button
            type="button"
            class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition"
            :class="
              showNoteSection
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-[#0b1017] dark:text-slate-300'
            "
            @click="showNoteSection = !showNoteSection"
          >
            {{ showNoteSection ? '✓ Nota agregada' : '+ Agregar nota' }}
          </button>
        </div>

        <input
          v-if="showDatePicker"
          v-model="createdAtLocal"
          type="datetime-local"
          required
          class="field-input min-h-[48px] text-base"
        >

        <input
          v-if="showNoteSection"
          v-model="description"
          type="text"
          maxlength="500"
          placeholder="Nota opcional (ej: 2 pares de zapatos, apertura de caja...)"
          class="field-input min-h-[48px] text-base"
        >

        <div
          v-if="showChangeSection"
          class="space-y-3 rounded-2xl border border-amber-500/30 bg-amber-50/50 p-4 dark:bg-amber-500/10"
        >
          <p class="text-xs font-extrabold uppercase tracking-wide text-amber-700 dark:text-amber-300">
            Vuelto que entregaste al cliente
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
            v-if="Number(changeUsd || 0) > 0 && inHandBanknotes.length > 0"
            v-model="changeBanknoteIds"
            :available-banknotes="inHandBanknotes"
            title="¿Qué billete(s) de tu caja diste de vuelto?"
            subtitle="Tócalos para descontarlos de tu inventario de seriales."
            @update:selected-total="handleChangePickedTotal"
          />
        </div>
      </section>

      <!-- Error & Primary Action -->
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
          {{ isSubmitting ? 'Guardando...' : `Guardar ${selectedCategory}` }}
        </button>
      </div>
    </form>
  </div>
</template>
