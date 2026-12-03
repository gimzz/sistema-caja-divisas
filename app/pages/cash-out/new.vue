<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type {
  BanknoteInputDto,
  BanknoteSearchResultDto,
  CategoryDto,
  CustomerDirectoryItemDto,
  DashboardSummaryResponse,
  FlushBanknoteResult,
  PaymentMethod,
} from '~/types/database'

const DEFAULT_EXPENSE_CATEGORIES = [
  'Salario',
  'Proveedor / Mercancía',
  'Gasto operativo',
  'Servicios',
  'Retiro de efectivo',
  'Otro egreso',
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

const [
  { data: dashboardData },
  { data: customersData },
  { data: inHandNotesData },
  { data: categoriesData },
] = await Promise.all([
  useFetch<DashboardSummaryResponse>('/api/dashboard'),
  useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
  useFetch<{ items: BanknoteSearchResultDto[] }>('/api/banknotes/search', {
    query: { status: 'IN_HAND', limit: 200 },
  }),
  useFetch<{ items: CategoryDto[] }>('/api/categories', { query: { kind: 'EXPENSE' } }),
])

const customCategories = ref<CategoryDto[]>([])
const availableUsdBalance = computed(() => dashboardData.value?.usdCashBalance ?? 0)
const availableVesBalance = computed(() => dashboardData.value?.bankBalanceVes ?? 0)
const customers = computed(() => customersData.value?.items ?? [])
const inHandBanknotes = computed(() => inHandNotesData.value?.items ?? [])

const categoryNames = computed(() => {
  const fromApi = (categoriesData.value?.items ?? []).map((c) => c.name)
  const fromLocal = customCategories.value.map((c) => c.name)
  return Array.from(new Set([...DEFAULT_EXPENSE_CATEGORIES, ...fromApi, ...fromLocal]))
})

const initialMethod: PaymentMethod =
  typeof route.query.method === 'string' &&
  ['USD_CASH', 'VES_BANK', 'MIXED'].includes(route.query.method)
    ? (route.query.method as PaymentMethod)
    : 'USD_CASH'

const paymentMethod = ref<PaymentMethod>(initialMethod)
const selectedCategory = ref<string>('Gasto operativo')
const showNewCategoryInput = ref(false)
const newCategoryName = ref('')
const isCreatingCategory = ref(false)

const amountUsd = ref<number | null>(null)
const amountVes = ref<number | null>(null)
const description = ref('')
const createdAtLocal = ref(
  typeof route.query.date === 'string'
    ? dateParamToDateTimeLocal(route.query.date)
    : toDateTimeLocalInput(new Date()),
)
const showDatePicker = ref(Boolean(route.query.date))
const showCustomerPicker = ref(false)
const customerId = ref<string | null>(null)

const spentBanknoteIds = ref<string[]>([])
const spentBanknotesTotal = ref<number>(0)

// Incoming change banknotes when outgoing physical bills exceed the expense amount
const changeBanknotes = ref<BanknoteInputDto[]>([])
const changeBanknotesRef = ref<{
  flushPendingSerial: () => FlushBanknoteResult
  clearDraft: () => void
} | null>(null)

const allowNegativeBalance = ref(false)
const isSubmitting = ref(false)
const errorMessage = ref<string | null>(null)

const derivedTransactionType = computed<'EXPENSE' | 'CASH_OUT'>(() =>
  selectedCategory.value.trim().toLowerCase().includes('retiro') ? 'CASH_OUT' : 'EXPENSE',
)

const numericUsd = computed(() => roundMoney2(Number(amountUsd.value || 0)))
const numericVes = computed(() => roundMoney2(Number(amountVes.value || 0)))
const includesUsd = computed(
  () => paymentMethod.value === 'USD_CASH' || paymentMethod.value === 'MIXED',
)
const includesVes = computed(
  () => paymentMethod.value === 'VES_BANK' || paymentMethod.value === 'MIXED',
)

const selectedOutgoingNotes = computed(() => {
  const idSet = new Set(spentBanknoteIds.value)
  return inHandBanknotes.value.filter((b) => idSet.has(b.id))
})

const selectedOutgoingSummary = computed(() =>
  selectedOutgoingNotes.value.map((n) => `$${n.denomination} (${n.serialNumber})`).join(', '),
)

const changeUsdToReceive = computed(() => {
  if (!includesUsd.value || numericUsd.value <= 0) return 0
  if (spentBanknotesTotal.value <= numericUsd.value) return 0
  return roundMoney2(spentBanknotesTotal.value - numericUsd.value)
})

const exceedsBalance = computed(
  () =>
    (includesUsd.value && numericUsd.value > availableUsdBalance.value) ||
    (includesVes.value && numericVes.value > availableVesBalance.value),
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
    spentBanknoteIds.value = []
    spentBanknotesTotal.value = 0
    changeBanknotes.value = []
    changeBanknotesRef.value?.clearDraft()
  }
})

watch(changeUsdToReceive, (nextChange) => {
  if (nextChange <= 0 && changeBanknotes.value.length > 0) {
    changeBanknotes.value = []
    changeBanknotesRef.value?.clearDraft()
  }
})

function handlePickedTotal(total: number) {
  spentBanknotesTotal.value = total
  if ((amountUsd.value === null || amountUsd.value <= 0) && total > 0) {
    amountUsd.value = total
  }
}

async function addCustomCategory() {
  const trimmed = newCategoryName.value.trim()
  if (trimmed.length < 2) return
  isCreatingCategory.value = true
  try {
    const res = await $fetch<{ success: boolean; category: CategoryDto }>('/api/categories', {
      method: 'POST',
      body: { kind: 'EXPENSE', name: trimmed },
    })
    customCategories.value = [...customCategories.value, res.category]
    selectedCategory.value = res.category.name
  } catch {
    customCategories.value = [
      ...customCategories.value,
      { id: `local-${Date.now()}`, kind: 'EXPENSE', name: trimmed, isSystem: false },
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

  if (includesUsd.value && numericUsd.value <= 0) {
    errorMessage.value = 'Escribe cuántos dólares ($) salieron.'
    return
  }

  if (includesVes.value && numericVes.value <= 0) {
    errorMessage.value = 'Escribe cuántos bolívares (Bs) salieron.'
    return
  }

  let finalChangeNotes: BanknoteInputDto[] = []
  if (changeUsdToReceive.value > 0) {
    if (changeBanknotesRef.value) {
      const flushed = changeBanknotesRef.value.flushPendingSerial()
      if (!flushed.ok) {
        errorMessage.value = flushed.error || 'Revisa el serial del billete de vuelto.'
        return
      }
      finalChangeNotes = flushed.notes
    } else {
      finalChangeNotes = changeBanknotes.value
    }

    if (finalChangeNotes.length === 0) {
      errorMessage.value = `Anota los billetes que te devolvieron de vuelto por ${formatUsd(changeUsdToReceive.value)}.`
      return
    }

    const changeSum = roundMoney2(finalChangeNotes.reduce((acc, b) => acc + b.denomination, 0))
    if (changeSum !== changeUsdToReceive.value) {
      errorMessage.value = `Los billetes de vuelto (${formatUsd(changeSum)}) deben sumar exactamente ${formatUsd(changeUsdToReceive.value)}.`
      return
    }
  }

  const finalDescription = description.value.trim()
    ? `${selectedCategory.value} · ${description.value.trim()}`
    : selectedCategory.value

  isSubmitting.value = true
  try {
    await $fetch('/api/cash-outs', {
      method: 'POST',
      body: {
        transactionType: derivedTransactionType.value,
        paymentMethod: paymentMethod.value,
        amountUsd: includesUsd.value ? numericUsd.value : 0,
        amountVes: includesVes.value ? numericVes.value : 0,
        customerId: showCustomerPicker.value ? customerId.value : null,
        categoryName: selectedCategory.value,
        description: finalDescription,
        spentBanknoteIds: includesUsd.value ? spentBanknoteIds.value : [],
        changeUsd: changeUsdToReceive.value,
        changeBanknotes: finalChangeNotes,
        allowNegativeBalance: allowNegativeBalance.value,
        createdAt: dateTimeLocalToIso(createdAtLocal.value),
      },
    })

    const summaryText =
      includesUsd.value && includesVes.value
        ? `${formatUsd(numericUsd.value)} + ${formatVes(numericVes.value)}`
        : includesUsd.value
          ? changeUsdToReceive.value > 0
            ? `${formatUsd(numericUsd.value)} · Vuelto: ${formatUsd(changeUsdToReceive.value)}`
            : formatUsd(numericUsd.value)
          : formatVes(numericVes.value)

    notifyDataMutated(`✓ ${selectedCategory.value} guardado (${summaryText})`)
    await navigateTo('/')
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo guardar el egreso.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-2xl space-y-5">
    <div>
      <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">
        Registrar Egreso
      </h1>
      <p class="text-sm text-slate-500 dark:text-slate-400">
        Anota cualquier pago, gasto o retiro que salga de tu caja en $ o de tu banco en Bs.
      </p>
    </div>

    <ModuleHelpBanner
      storage-key="egresos"
      title="¿Cómo usar Egresos?"
      summary="Usa esta pantalla para pagos a proveedores, salarios, servicios o retiros de efectivo."
      :tips="[
        'Si pagas en dólares ($), toca el billete que sacaste de la caja para que se descuente del desglose.',
        '¿Pagaste con un billete más grande? Por ejemplo, un gasto de $2 pagado con un billete de $5: el sistema calcula los $3 de vuelto solo y te deja anotar los billetes nuevos que recibiste.',
      ]"
    />

    <form class="space-y-5" @submit.prevent="handleSubmit">
      <!-- 1. Currency & Hero Amount -->
      <section class="card space-y-4">
        <label class="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          1. ¿De dónde salió la plata?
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

        <div v-if="includesUsd">
          <div class="mb-1.5 flex items-center justify-between gap-2">
            <label class="text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
              ¿Cuánto salió en dólares ($)?
            </label>
            <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Tienes en caja: {{ formatUsd(availableUsdBalance) }}
            </span>
          </div>
          <div
            class="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 focus-within:border-rose-500 dark:border-slate-800 dark:bg-[#0b1017]"
          >
            <span class="text-3xl font-extrabold text-rose-500">$</span>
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
          <div class="mb-1.5 flex items-center justify-between gap-2">
            <label class="text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
              ¿Cuánto salió en bolívares (Bs)?
            </label>
            <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Tienes en banco: {{ formatVes(availableVesBalance) }}
            </span>
          </div>
          <div
            class="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 focus-within:border-rose-500 dark:border-slate-800 dark:bg-[#0b1017]"
          >
            <span class="text-2xl font-extrabold text-rose-400">Bs</span>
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
      </section>

      <!-- 2. Clear Category Selector + Optional detail -->
      <section class="card space-y-3.5">
        <div class="flex items-center justify-between gap-2">
          <label class="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            2. ¿En qué gastaste o por qué salió?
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
            placeholder="Ej: Alquiler, Pasaje, Delivery..."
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

        <div class="pt-1">
          <label class="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Detalle breve (opcional)
          </label>
          <input
            v-model="description"
            type="text"
            maxlength="500"
            placeholder="Ej: Pago de luz, compra de bolsas, quincena..."
            class="field-input min-h-[48px] text-base"
          >
        </div>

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
              showCustomerPicker
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-[#0b1017] dark:text-slate-300'
            "
            @click="showCustomerPicker = !showCustomerPicker"
          >
            {{ showCustomerPicker ? '✓ A quién le pagaste' : '+ ¿A quién le pagaste?' }}
          </button>
        </div>

        <input
          v-if="showDatePicker"
          v-model="createdAtLocal"
          type="datetime-local"
          required
          class="field-input min-h-[48px] text-base"
        >

        <select
          v-if="showCustomerPicker"
          v-model="customerId"
          class="field-input min-h-[48px] text-base"
        >
          <option :value="null">-- Sin beneficiario --</option>
          <option v-for="c in customers" :key="c.id" :value="c.id">
            {{ c.fullName }} {{ c.phone ? `(${c.phone})` : '' }}
          </option>
        </select>
      </section>

      <!-- 3. Outgoing Banknote Picker when USD > 0 -->
      <BanknotePickerList
        v-if="includesUsd && inHandBanknotes.length > 0"
        v-model="spentBanknoteIds"
        :available-banknotes="inHandBanknotes"
        title="¿Con qué billete(s) de tu caja pagaste? (opcional)"
        subtitle="Si entregas un billete mayor al gasto (ej: pagas $2 con uno de $5), aquí calculamos tu vuelto automáticamente."
        @update:selected-total="handlePickedTotal"
      />

      <!-- 4. Automatic Change Banner & Incoming Change Banknotes -->
      <section
        v-if="changeUsdToReceive > 0"
        class="space-y-4 rounded-2xl border border-emerald-500/40 bg-emerald-50/70 p-4 dark:bg-emerald-500/10 sm:p-5"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0 space-y-1">
            <p class="text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Vuelto que te devuelven a caja
            </p>
            <p class="text-sm font-medium text-slate-700 dark:text-slate-200">
              Entregas <strong>{{ selectedOutgoingSummary }}</strong> ({{ formatUsd(spentBanknotesTotal) }})
              por un egreso de <strong>{{ formatUsd(numericUsd) }}</strong>; te devuelven
              <strong class="text-emerald-700 dark:text-emerald-300">{{ formatUsd(changeUsdToReceive) }}</strong> de vuelto.
            </p>
          </div>
          <span
            class="shrink-0 rounded-xl bg-emerald-500 px-3 py-1.5 text-base font-extrabold text-slate-950 shadow-sm"
          >
            +{{ formatUsd(changeUsdToReceive) }}
          </span>
        </div>

        <BanknoteInputList
          ref="changeBanknotesRef"
          v-model="changeBanknotes"
          :target-usd="changeUsdToReceive"
          title="Anota los billetes que te dieron de vuelto"
          subtitle="Elige la denominación (ej: $1) y escribe cada serial. El último se guarda solo al confirmar."
        />
      </section>

      <!-- Negative Balance Safeguard -->
      <label
        v-if="exceedsBalance"
        class="flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"
      >
        <input
          v-model="allowNegativeBalance"
          type="checkbox"
          class="h-5 w-5 rounded border-amber-400 text-emerald-500"
        >
        Este monto supera tu saldo actual. Permitir guardar con saldo negativo.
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
              ? 'Guardando...'
              : changeUsdToReceive > 0
                ? `Guardar ${selectedCategory} (${formatUsd(numericUsd)}) + Vuelto (${formatUsd(changeUsdToReceive)})`
                : `Guardar ${selectedCategory}`
          }}
        </button>
      </div>
    </form>
  </div>
</template>
