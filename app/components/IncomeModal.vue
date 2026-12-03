<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type {
  BanknoteInputDto,
  BanknoteSearchResultDto,
  CustomerDirectoryItemDto,
  FlushBanknoteResult,
  PaymentMethod,
} from '~/types/database'

const { activeModal, modalPreset, closeOperationModal, notifyDataMutated } = useOperationModals()
const {
  formatUsd,
  formatVes,
  toDateTimeLocalInput,
  dateTimeLocalToIso,
  dateKeyToDateTimeLocal,
  roundMoney2,
} = useFormatters()

const isOpen = computed(() => activeModal.value === 'income')

// Reference data loaded fresh on modal open
const customers = ref<CustomerDirectoryItemDto[]>([])
const inHandBanknotes = ref<BanknoteSearchResultDto[]>([])
const loadingContext = ref(false)

// Core minimal fields
const paymentMethod = ref<PaymentMethod>('USD_CASH')
const transactionType = ref<'SALE' | 'INCOME'>('SALE')
const amountUsd = ref<number | null>(null)
const amountVes = ref<number | null>(null)
const createdAtLocal = ref(toDateTimeLocalInput(new Date()))
const showDatePicker = ref(false)

// Compact person selector
const personMode = ref<'new' | 'existing'>('new')
const customerId = ref<string | null>(null)
const customerFullName = ref('')
const customerPhone = ref('')
const customerNotes = ref('')
const showPersonExtras = ref(false)

// Banknote serials (auto-committed on Confirmar!)
const banknotes = ref<BanknoteInputDto[]>([])
const banknoteListRef = ref<{
  flushPendingSerial: () => FlushBanknoteResult
  clearDraft: () => void
} | null>(null)

// Optional collapsible sections (collapsed by default)
const showChangeSection = ref(false)
const changeUsd = ref<number>(0)
const changeVes = ref<number>(0)
const changeBanknoteIds = ref<string[]>([])
const changeBanknotesTotal = ref<number>(0)

const showNoteSection = ref(false)
const description = ref('')

const isSubmitting = ref(false)
const errorMessage = ref<string | null>(null)

const numericUsd = computed(() => roundMoney2(Number(amountUsd.value || 0)))
const numericVes = computed(() => roundMoney2(Number(amountVes.value || 0)))
const includesUsd = computed(() => paymentMethod.value === 'USD_CASH' || paymentMethod.value === 'MIXED')
const includesVes = computed(() => paymentMethod.value === 'VES_BANK' || paymentMethod.value === 'MIXED')

const dateChipLabel = computed(() => {
  const todayStr = toDateTimeLocalInput(new Date()).slice(0, 10)
  const selectedDay = createdAtLocal.value.slice(0, 10)
  if (!selectedDay || selectedDay === todayStr) return 'Hoy'
  const [y, m, d] = selectedDay.split('-')
  return `${d}/${m}/${y}`
})

async function loadContext() {
  loadingContext.value = true
  try {
    const [customersRes, notesRes] = await Promise.all([
      $fetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
      $fetch<{ items: BanknoteSearchResultDto[] }>('/api/banknotes/search', {
        query: { status: 'IN_HAND', limit: 200 },
      }),
    ])
    customers.value = customersRes.items ?? []
    inHandBanknotes.value = notesRes.items ?? []
  } catch {
    // Non-blocking: user can still type new customer/serial
  } finally {
    loadingContext.value = false
  }
}

function resetForm() {
  const preset = modalPreset.value
  paymentMethod.value = preset.method ?? 'USD_CASH'
  transactionType.value = 'SALE'
  amountUsd.value = null
  amountVes.value = null
  createdAtLocal.value = preset.date
    ? dateKeyToDateTimeLocal(preset.date)
    : toDateTimeLocalInput(new Date())
  showDatePicker.value = Boolean(preset.date)

  personMode.value = 'new'
  customerId.value = null
  customerFullName.value = ''
  customerPhone.value = ''
  customerNotes.value = ''
  showPersonExtras.value = false

  banknotes.value = []
  banknoteListRef.value?.clearDraft()

  showChangeSection.value = false
  changeUsd.value = 0
  changeVes.value = 0
  changeBanknoteIds.value = []
  changeBanknotesTotal.value = 0

  showNoteSection.value = false
  description.value = ''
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

  // Auto-include any pending serial typed in the input without forcing "+ Agregar"
  let finalBanknotes = banknotes.value
  if (includesUsd.value && banknoteListRef.value) {
    const flushed = banknoteListRef.value.flushPendingSerial()
    if (!flushed.ok) {
      errorMessage.value = flushed.error || 'Revisa el número de serial ingresado.'
      return
    }
    finalBanknotes = flushed.notes
  }

  if (includesUsd.value && numericUsd.value <= 0) {
    errorMessage.value = 'Ingresa un monto válido en USD mayor a 0.'
    return
  }

  if (includesVes.value && numericVes.value <= 0) {
    errorMessage.value = 'Ingresa un monto válido en Bs.D mayor a 0.'
    return
  }

  const finalNotesSum = finalBanknotes.reduce((sum, note) => sum + note.denomination, 0)

  if (includesUsd.value && transactionType.value === 'SALE') {
    if (finalBanknotes.length === 0) {
      errorMessage.value = 'Escribe al menos un serial de billete USD (o cambia a Ingreso directo).'
      return
    }
    if (roundMoney2(finalNotesSum) !== numericUsd.value) {
      errorMessage.value = `La suma de billetes (${formatUsd(finalNotesSum)}) debe coincidir con ${formatUsd(numericUsd.value)}.`
      return
    }
  }

  if (includesUsd.value && transactionType.value === 'INCOME' && finalNotesSum > numericUsd.value) {
    errorMessage.value = `La suma de billetes (${formatUsd(finalNotesSum)}) supera el monto (${formatUsd(numericUsd.value)}).`
    return
  }

  const requiresCustomer = transactionType.value === 'SALE' || finalBanknotes.length > 0
  const hasCustomer =
    (personMode.value === 'existing' && Boolean(customerId.value)) ||
    (personMode.value === 'new' && customerFullName.value.trim().length > 0)

  if (requiresCustomer && !hasCustomer) {
    errorMessage.value = 'Indica el nombre del cliente (o selecciona uno existente).'
    return
  }

  const finalChangeUsd = showChangeSection.value ? roundMoney2(Number(changeUsd.value || 0)) : 0
  const finalChangeVes = showChangeSection.value ? roundMoney2(Number(changeVes.value || 0)) : 0
  if (changeBanknotesTotal.value > finalChangeUsd) {
    errorMessage.value = 'Los billetes seleccionados para vuelto superan el vuelto USD.'
    return
  }

  isSubmitting.value = true
  try {
    await $fetch('/api/sales', {
      method: 'POST',
      body: {
        transactionType: transactionType.value,
        paymentMethod: paymentMethod.value,
        amountUsd: includesUsd.value ? numericUsd.value : 0,
        amountVes: includesVes.value ? numericVes.value : 0,
        changeUsd: finalChangeUsd,
        changeVes: finalChangeVes,
        changeBanknoteIds: showChangeSection.value ? changeBanknoteIds.value : [],
        customerId: personMode.value === 'existing' ? customerId.value : null,
        customerFullName: personMode.value === 'new' ? customerFullName.value.trim() || null : null,
        customerPhone:
          personMode.value === 'new' && showPersonExtras.value
            ? customerPhone.value.trim() || null
            : null,
        customerNotes:
          personMode.value === 'new' && showPersonExtras.value
            ? customerNotes.value.trim() || null
            : null,
        description: showNoteSection.value ? description.value.trim() || null : null,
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

    closeOperationModal()
    notifyDataMutated(`✓ Ingreso registrado (${summaryText})`)
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo registrar el ingreso.'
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
        class="flex max-h-[94dvh] min-h-[84dvh] w-full max-w-none flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0d131c] sm:min-h-0 sm:max-h-[90dvh] sm:max-w-2xl sm:rounded-3xl lg:max-w-3xl"
      >
        <!-- Sticky Spacious Header -->
        <div
          class="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-7 sm:py-5"
        >
          <div class="flex items-center gap-3">
            <span
              class="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-lg font-extrabold text-emerald-600 dark:text-emerald-400"
            >
              +
            </span>
            <div>
              <h2 class="text-lg font-extrabold text-slate-900 dark:text-white sm:text-xl">
                Nuevo Ingreso
              </h2>
              <p class="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
                Entrada a Efectivo $ o Banco Bs.D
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
          id="income-modal-form"
          class="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:space-y-5 sm:px-7 sm:py-5"
          @submit.prevent="handleSubmit"
        >
          <!-- 1. Currency Selector -->
          <div class="grid grid-cols-3 gap-2 rounded-2xl bg-slate-100 p-1.5 dark:bg-[#111823]">
            <button
              type="button"
              class="min-h-[46px] rounded-xl px-3 py-2 text-sm font-extrabold transition"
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
              class="min-h-[46px] rounded-xl px-3 py-2 text-sm font-extrabold transition"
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
              class="min-h-[46px] rounded-xl px-3 py-2 text-sm font-extrabold transition"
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

          <!-- 2. Big Hero Amount Card -->
          <div
            class="space-y-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111823] sm:p-5"
          >
            <div v-if="includesUsd">
              <label class="mb-1.5 block text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Monto recibido en Efectivo USD
              </label>
              <div class="flex items-center gap-2.5">
                <span class="text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">$</span>
                <input
                  v-model.number="amountUsd"
                  type="number"
                  step="0.01"
                  min="0"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full bg-transparent text-3xl font-extrabold tracking-tight text-slate-900 placeholder-slate-300 focus:outline-none dark:text-white dark:placeholder-slate-700 sm:text-4xl"
                >
              </div>
            </div>

            <div
              v-if="includesVes"
              :class="includesUsd ? 'border-t border-slate-200 pt-3.5 dark:border-slate-800' : ''"
            >
              <label class="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Monto recibido en Banco Bs.D
              </label>
              <div class="flex items-center gap-2.5">
                <span class="text-2xl font-extrabold text-slate-400">Bs</span>
                <input
                  v-model.number="amountVes"
                  type="number"
                  step="0.01"
                  min="0"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full bg-transparent text-3xl font-extrabold tracking-tight text-slate-900 placeholder-slate-300 focus:outline-none dark:text-white dark:placeholder-slate-700 sm:text-4xl"
                >
              </div>
            </div>
          </div>

          <!-- Quick Action Chips: Type, Date, Vuelto, Nota -->
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:text-sm"
              :class="
                transactionType === 'SALE'
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-300'
              "
              @click="transactionType = transactionType === 'SALE' ? 'INCOME' : 'SALE'"
            >
              <span>{{ transactionType === 'SALE' ? 'Venta (serial req.)' : 'Ingreso directo' }}</span>
            </button>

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
              {{ showChangeSection ? '✓ Vuelto' : '+ Vuelto' }}
            </button>

            <button
              type="button"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:text-sm"
              :class="
                showNoteSection
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-300'
              "
              @click="showNoteSection = !showNoteSection"
            >
              {{ showNoteSection ? '✓ Nota' : '+ Nota' }}
            </button>
          </div>

          <!-- Collapsible Date Picker -->
          <div v-if="showDatePicker">
            <input
              v-model="createdAtLocal"
              type="datetime-local"
              required
              class="field-input min-h-[48px] text-base"
            >
          </div>

          <!-- 3. Compact Person (Customer) Selector -->
          <div
            class="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111823]"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-bold text-slate-700 dark:text-slate-200">
                Cliente / Origen
                <span v-if="transactionType === 'SALE'" class="text-rose-500">*</span>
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
              :disabled="loadingContext"
            >
              <option :value="null">-- Seleccionar cliente --</option>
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
                  placeholder="Nombre del cliente (ej: María Pérez)"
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
                  v-model="customerPhone"
                  type="tel"
                  maxlength="40"
                  placeholder="Teléfono (opcional)"
                  class="field-input min-h-[44px] text-sm"
                >
                <input
                  v-model="customerNotes"
                  type="text"
                  maxlength="500"
                  placeholder="Nota del cliente (opcional)"
                  class="field-input min-h-[44px] text-sm"
                >
              </div>
            </div>
          </div>

          <!-- 4. Banknote Serials (Auto-commits on Enter or Confirmar!) -->
          <BanknoteInputList
            v-if="includesUsd"
            ref="banknoteListRef"
            v-model="banknotes"
            :target-usd="numericUsd > 0 ? numericUsd : undefined"
            :allow-partial-target="transactionType === 'INCOME'"
            title="Seriales USD recibidos"
            subtitle="Escribe el serial y pulsa Confirmar directamente (o Enter para agregar otro)."
          />

          <!-- Collapsible Optional Note -->
          <div v-if="showNoteSection">
            <input
              v-model="description"
              type="text"
              maxlength="500"
              placeholder="Concepto / nota (ej: Venta mercancía, capital base...)"
              class="field-input min-h-[48px] text-base"
            >
          </div>

          <!-- Collapsible Optional Change / Vuelto -->
          <div
            v-if="showChangeSection"
            class="space-y-3.5 rounded-2xl border border-amber-500/30 bg-amber-50/50 p-4 dark:bg-amber-500/10"
          >
            <p class="text-xs font-extrabold uppercase tracking-wide text-amber-700 dark:text-amber-300">
              Vuelto / Cambio entregado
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
              v-if="Number(changeUsd || 0) > 0 && inHandBanknotes.length > 0"
              v-model="changeBanknoteIds"
              :available-banknotes="inHandBanknotes"
              title="Billetes entregados de vuelto (opcional)"
              subtitle="Marca los billetes físicos que salen de caja como vuelto."
              @update:selected-total="handleChangePickedTotal"
            />
          </div>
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
            form="income-modal-form"
            class="btn-primary min-h-[52px] w-full text-base"
            :disabled="isSubmitting"
          >
            {{ isSubmitting ? 'Guardando ingreso...' : 'Confirmar Ingreso' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
