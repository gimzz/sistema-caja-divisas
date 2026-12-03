<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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

const { activeModal, modalPreset, closeOperationModal, notifyDataMutated } = useOperationModals()
const {
  formatUsd,
  formatVes,
  toDateTimeLocalInput,
  dateTimeLocalToIso,
  dateKeyToDateTimeLocal,
  roundMoney2,
} = useFormatters()

const isOpen = computed(() => activeModal.value === 'expense')

const availableUsdBalance = ref(0)
const availableVesBalance = ref(0)
const customers = ref<CustomerDirectoryItemDto[]>([])
const inHandBanknotes = ref<BanknoteSearchResultDto[]>([])
const categories = ref<CategoryDto[]>([])

const paymentMethod = ref<PaymentMethod>('USD_CASH')
const selectedCategory = ref<string>('Gasto operativo')
const showNewCategoryInput = ref(false)
const newCategoryName = ref('')
const isCreatingCategory = ref(false)

const amountUsd = ref<number | null>(null)
const amountVes = ref<number | null>(null)
const description = ref('')
const createdAtLocal = ref(toDateTimeLocalInput(new Date()))
const showDatePicker = ref(false)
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

const categoryNames = computed(() => {
  const fromApi = categories.value.map((c) => c.name)
  return Array.from(new Set([...DEFAULT_EXPENSE_CATEGORIES, ...fromApi]))
})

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

const selectedOutgoingSummary = computed(() => {
  if (selectedOutgoingNotes.value.length === 0) return ''
  return selectedOutgoingNotes.value
    .map((n) => `$${n.denomination} (${n.serialNumber})`)
    .join(', ')
})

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

async function loadContext() {
  try {
    const [dashboardRes, customersRes, notesRes, catRes] = await Promise.all([
      $fetch<DashboardSummaryResponse>('/api/dashboard'),
      $fetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
      $fetch<{ items: BanknoteSearchResultDto[] }>('/api/banknotes/search', {
        query: { status: 'IN_HAND', limit: 200 },
      }),
      $fetch<{ items: CategoryDto[] }>('/api/categories', { query: { kind: 'EXPENSE' } }),
    ])
    availableUsdBalance.value = dashboardRes.usdCashBalance ?? 0
    availableVesBalance.value = dashboardRes.bankBalanceVes ?? 0
    customers.value = customersRes.items ?? []
    inHandBanknotes.value = notesRes.items ?? []
    categories.value = catRes.items ?? []
  } catch {
    // Non-blocking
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
    categories.value = [...categories.value, res.category]
    selectedCategory.value = res.category.name
    newCategoryName.value = ''
    showNewCategoryInput.value = false
  } catch {
    selectedCategory.value = trimmed
    categories.value = [
      ...categories.value,
      { id: `local-${Date.now()}`, kind: 'EXPENSE', name: trimmed, isSystem: false },
    ]
    newCategoryName.value = ''
    showNewCategoryInput.value = false
  } finally {
    isCreatingCategory.value = false
  }
}

function resetForm() {
  const preset = modalPreset.value
  paymentMethod.value = preset.method ?? 'USD_CASH'
  selectedCategory.value = 'Gasto operativo'
  showNewCategoryInput.value = false
  newCategoryName.value = ''
  amountUsd.value = null
  amountVes.value = null
  description.value = ''
  createdAtLocal.value = preset.date
    ? dateKeyToDateTimeLocal(preset.date)
    : toDateTimeLocalInput(new Date())
  showDatePicker.value = Boolean(preset.date)
  showCustomerPicker.value = false
  customerId.value = null
  spentBanknoteIds.value = []
  spentBanknotesTotal.value = 0
  changeBanknotes.value = []
  changeBanknotesRef.value?.clearDraft()
  allowNegativeBalance.value = false
  errorMessage.value = null
}

watch(isOpen, (open) => {
  if (open) {
    resetForm()
    loadContext()
  }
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

  if (includesUsd.value && numericUsd.value <= 0) {
    errorMessage.value = 'Ingresa el monto en USD mayor a 0.'
    return
  }

  if (includesVes.value && numericVes.value <= 0) {
    errorMessage.value = 'Ingresa el monto en Bs.D mayor a 0.'
    return
  }

  let finalChangeNotes: BanknoteInputDto[] = []
  if (changeUsdToReceive.value > 0) {
    if (changeBanknotesRef.value) {
      const flushed = changeBanknotesRef.value.flushPendingSerial()
      if (!flushed.ok) {
        errorMessage.value = flushed.error || 'Revisa el serial del billete de vuelto ingresado.'
        return
      }
      finalChangeNotes = flushed.notes
    } else {
      finalChangeNotes = changeBanknotes.value
    }

    if (finalChangeNotes.length === 0) {
      errorMessage.value = `Registra los billetes físicos recibidos de vuelto por ${formatUsd(changeUsdToReceive.value)}.`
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

    closeOperationModal()
    notifyDataMutated(`✓ ${selectedCategory.value} registrado (${summaryText})`)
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
              class="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-500/15 text-xl font-extrabold text-rose-600 dark:text-rose-400"
            >
              −
            </span>
            <div>
              <h2 class="text-lg font-extrabold text-slate-900 dark:text-white sm:text-xl">
                Nuevo Egreso
              </h2>
              <p class="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
                Salida de Efectivo $ o Banco Bs.D (con soporte de vuelto)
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
          id="expense-modal-form"
          class="flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7 sm:py-6"
          @submit.prevent="handleSubmit"
        >
          <!-- 1. Currency Selector -->
          <div class="grid grid-cols-3 gap-2 rounded-2xl bg-slate-100 p-1.5 dark:bg-[#111823]">
            <button
              type="button"
              class="min-h-[48px] rounded-xl px-3 py-2 text-sm font-extrabold transition sm:text-base"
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
              class="min-h-[48px] rounded-xl px-3 py-2 text-sm font-extrabold transition sm:text-base"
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
              class="min-h-[48px] rounded-xl px-3 py-2 text-sm font-extrabold transition sm:text-base"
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

          <!-- 2. Hero Amount Card -->
          <div
            class="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111823] sm:p-5"
          >
            <div v-if="includesUsd">
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <label class="text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                  Monto neto del egreso (USD)
                </label>
                <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Disponible: {{ formatUsd(availableUsdBalance) }}
                </span>
              </div>
              <div class="flex items-center gap-2.5">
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

            <div
              v-if="includesVes"
              :class="includesUsd ? 'border-t border-slate-200 pt-4 dark:border-slate-800' : ''"
            >
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <label class="text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                  Monto neto del egreso (Bs.D)
                </label>
                <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Disponible: {{ formatVes(availableVesBalance) }}
                </span>
              </div>
              <div class="flex items-center gap-2.5">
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
          </div>

          <!-- 3. Clear Category Pills -->
          <div class="space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <label class="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Categoría del egreso
              </label>
              <button
                type="button"
                class="text-xs font-bold text-emerald-600 hover:underline dark:text-emerald-400"
                @click="showNewCategoryInput = !showNewCategoryInput"
              >
                {{ showNewCategoryInput ? 'Cancelar' : '+ Nueva categoría' }}
              </button>
            </div>

            <div class="flex flex-wrap gap-2">
              <button
                v-for="cat in categoryNames"
                :key="cat"
                type="button"
                class="min-h-[44px] rounded-xl border px-3.5 py-2 text-sm font-bold transition"
                :class="
                  selectedCategory === cat
                    ? 'border-emerald-500 bg-emerald-500 text-slate-950 shadow-sm'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-500/40 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-200'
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
                placeholder="Ej: Alquiler, Transporte, Impuestos..."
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
          </div>

          <!-- Optional detail note -->
          <div class="space-y-1.5">
            <label class="block text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Detalle / concepto (opcional)
            </label>
            <input
              v-model="description"
              type="text"
              maxlength="500"
              placeholder="Ej: Pago quincena, factura luz, mercancía..."
              class="field-input min-h-[48px] text-base"
            >
          </div>

          <!-- Quick Action Chips: Date, Beneficiary -->
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition"
              :class="
                showDatePicker
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-300'
              "
              @click="showDatePicker = !showDatePicker"
            >
              📅 {{ dateChipLabel }}
            </button>

            <button
              type="button"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition"
              :class="
                showCustomerPicker
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-300'
              "
              @click="showCustomerPicker = !showCustomerPicker"
            >
              {{ showCustomerPicker ? '✓ Beneficiario' : '+ Beneficiario' }}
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

          <div v-if="showCustomerPicker">
            <select v-model="customerId" class="field-input min-h-[48px] text-base">
              <option :value="null">-- Sin beneficiario --</option>
              <option v-for="c in customers" :key="c.id" :value="c.id">
                {{ c.fullName }} {{ c.phone ? `(${c.phone})` : '' }}
              </option>
            </select>
          </div>

          <!-- 4. Outgoing Banknote Picker when USD > 0 -->
          <BanknotePickerList
            v-if="includesUsd && inHandBanknotes.length > 0"
            v-model="spentBanknoteIds"
            :available-banknotes="inHandBanknotes"
            title="Billetes físicos que entregas (opcional)"
            subtitle="Toca el billete con el que pagas. Si supera el monto del egreso, calcularemos el vuelto automáticamente."
            @update:selected-total="handlePickedTotal"
          />

          <!-- 5. Automatic Change Banner & Incoming Change Banknotes Section -->
          <div
            v-if="changeUsdToReceive > 0"
            class="space-y-4 rounded-2xl border border-emerald-500/40 bg-emerald-50/70 p-4 dark:bg-emerald-500/10 sm:p-5"
          >
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0 space-y-1">
                <p class="text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Vuelto a recibir en caja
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
              title="Billetes físicos recibidos de vuelto"
              subtitle="Selecciona la denominación (ej. $1) y escribe cada serial. El último se incluye automáticamente al confirmar."
            />
          </div>

          <!-- Only shown when balance would go negative -->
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
            form="expense-modal-form"
            class="btn-primary min-h-[54px] w-full text-base sm:text-lg"
            :disabled="isSubmitting"
          >
            {{
              isSubmitting
                ? 'Guardando egreso...'
                : changeUsdToReceive > 0
                  ? `Confirmar ${selectedCategory} (${formatUsd(numericUsd)}) + Vuelto (${formatUsd(changeUsdToReceive)})`
                  : `Confirmar ${selectedCategory}`
            }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
