<script setup lang="ts">
import type {
  CustomerDirectoryItemDto,
  ExchangeRateHistoryItemDto,
  PaymentMethod,
  TransactionDetailDto,
  TransactionType,
} from '~/types/database'

const props = defineProps<{
  open: boolean
  transaction: TransactionDetailDto | null
  customers: CustomerDirectoryItemDto[]
  exchangeRates: ExchangeRateHistoryItemDto[]
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const { toDateTimeLocalInput, dateTimeLocalToIso, formatRate, formatDateTime } = useFormatters()

const transactionType = ref<TransactionType>('SALE')
const paymentMethod = ref<PaymentMethod>('USD_CASH')
const amountUsd = ref<number>(0)
const amountVes = ref<number>(0)
const changeUsd = ref<number>(0)
const changeVes = ref<number>(0)
const customerId = ref<string | null>(null)
const appliedRateId = ref<string | null>(null)
const description = ref('')
const createdAtLocal = ref('')

const isSaving = ref(false)
const errorMessage = ref<string | null>(null)

watch(
  () => [props.open, props.transaction] as const,
  ([isOpen, tx]) => {
    if (isOpen && tx) {
      transactionType.value = tx.transactionType
      paymentMethod.value = tx.paymentMethod
      amountUsd.value = tx.amountUsd
      amountVes.value = tx.amountVes
      changeUsd.value = tx.changeUsd
      changeVes.value = tx.changeVes
      customerId.value = tx.customerId
      appliedRateId.value = tx.appliedRateId
      description.value = tx.description ?? ''
      createdAtLocal.value = toDateTimeLocalInput(tx.createdAt)
      errorMessage.value = null
    }
  },
  { immediate: true },
)

async function handleSave() {
  if (!props.transaction) return
  errorMessage.value = null

  if (Number(amountUsd.value || 0) <= 0 && Number(amountVes.value || 0) <= 0) {
    errorMessage.value = 'Al menos el monto en USD o en Bs.D debe ser mayor a 0.'
    return
  }

  isSaving.value = true
  try {
    await $fetch(`/api/transactions/${props.transaction.id}`, {
      method: 'PATCH',
      body: {
        transactionType: transactionType.value,
        paymentMethod: paymentMethod.value,
        amountUsd: Number(amountUsd.value || 0),
        amountVes: Number(amountVes.value || 0),
        changeUsd: Number(changeUsd.value || 0),
        changeVes: Number(changeVes.value || 0),
        customerId: customerId.value || null,
        appliedRateId: appliedRateId.value || null,
        description: description.value.trim() || null,
        createdAt: dateTimeLocalToIso(createdAtLocal.value),
      },
    })
    emit('saved')
    emit('close')
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo actualizar el movimiento.'
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && transaction"
      class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      @click.self="!isSaving && emit('close')"
    >
      <div
        class="max-h-[94dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-[#0d131c] sm:max-w-2xl sm:rounded-3xl sm:p-7"
      >
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="text-xl font-extrabold text-slate-900 dark:text-white">
              Editar Movimiento
            </h2>
            <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Los saldos de Efectivo USD y Banco Bs.D se recalcularán automáticamente al guardar.
            </p>
          </div>
          <button
            type="button"
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            @click="emit('close')"
          >
            ✕
          </button>
        </div>

        <form class="mt-5 space-y-4" @submit.prevent="handleSave">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Tipo de operación
              </label>
              <select v-model="transactionType" class="field-input">
                <option value="SALE">Venta</option>
                <option value="INCOME">Ingreso directo</option>
                <option value="USD_PURCHASE">Compra USD (Bs → $)</option>
                <option value="USD_SALE">Venta USD ($ → Bs)</option>
                <option value="EXPENSE">Gasto</option>
                <option value="CASH_OUT">Salida de Caja</option>
              </select>
            </div>

            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Método de pago
              </label>
              <select v-model="paymentMethod" class="field-input">
                <option value="USD_CASH">Efectivo USD</option>
                <option value="VES_BANK">Banco Bs.D</option>
                <option value="MIXED">Mixto (USD + Bs.D)</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Monto USD
              </label>
              <input
                v-model.number="amountUsd"
                type="number"
                step="0.01"
                min="0"
                inputmode="decimal"
                class="field-input font-bold"
              >
            </div>

            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Monto Bs.D
              </label>
              <input
                v-model.number="amountVes"
                type="number"
                step="0.01"
                min="0"
                inputmode="decimal"
                class="field-input font-bold"
              >
            </div>
          </div>

          <div
            v-if="
              transactionType === 'SALE' ||
              transactionType === 'INCOME' ||
              transactionType === 'USD_PURCHASE' ||
              transactionType === 'USD_SALE' ||
              changeUsd > 0 ||
              changeVes > 0
            "
            class="grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Vuelto USD
              </label>
              <input
                v-model.number="changeUsd"
                type="number"
                step="0.01"
                min="0"
                inputmode="decimal"
                class="field-input"
              >
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Vuelto Bs.D
              </label>
              <input
                v-model.number="changeVes"
                type="number"
                step="0.01"
                min="0"
                inputmode="decimal"
                class="field-input"
              >
            </div>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Fecha y hora del movimiento
              </label>
              <input
                v-model="createdAtLocal"
                type="datetime-local"
                required
                class="field-input"
              >
            </div>

            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Cliente / Proveedor
              </label>
              <select v-model="customerId" class="field-input">
                <option :value="null">-- Sin cliente --</option>
                <option v-for="c in customers" :key="c.id" :value="c.id">
                  {{ c.fullName }}
                </option>
              </select>
            </div>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Tasa cambiaria aplicada (opcional)
            </label>
            <select v-model="appliedRateId" class="field-input">
              <option :value="null">-- Ninguna --</option>
              <option v-for="r in exchangeRates" :key="r.id" :value="r.id">
                {{ r.currencyCode }} · {{ formatRate(r.rateValue) }} Bs.D ({{ formatDateTime(r.recordedAt) }})
              </option>
            </select>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Descripción / Motivo
            </label>
            <input
              v-model="description"
              type="text"
              maxlength="500"
              placeholder="Detalle del movimiento"
              class="field-input"
            >
          </div>

          <p
            v-if="errorMessage"
            class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
          >
            {{ errorMessage }}
          </p>

          <div class="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button type="button" class="btn-secondary" :disabled="isSaving" @click="emit('close')">
              Cancelar
            </button>
            <button type="submit" class="btn-primary" :disabled="isSaving">
              {{ isSaving ? 'Actualizando...' : 'Guardar Cambios' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
