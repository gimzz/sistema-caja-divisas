<script setup lang="ts">
import type { CurrencyCode, ExchangeRateHistoryItemDto } from '~/types/database'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  updated: []
}>()

const { formatRate, formatDateTime, toDateTimeLocalInput, dateTimeLocalToIso } = useFormatters()

const rates = ref<ExchangeRateHistoryItemDto[]>([])
const isLoading = ref(false)
const editingId = ref<string | null>(null)
const editCurrency = ref<CurrencyCode>('USDT')
const editValue = ref<number>(0)
const editRecordedAt = ref('')
const isSaving = ref(false)
const deletingRate = ref<ExchangeRateHistoryItemDto | null>(null)
const isDeleting = ref(false)
const errorMessage = ref<string | null>(null)

async function loadRates() {
  isLoading.value = true
  errorMessage.value = null
  try {
    const res = await $fetch<{ items: ExchangeRateHistoryItemDto[] }>('/api/exchange-rates')
    rates.value = res.items
  } catch {
    errorMessage.value = 'No se pudo cargar el historial de tasas.'
  } finally {
    isLoading.value = false
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      editingId.value = null
      loadRates()
    }
  },
)

function startEdit(rate: ExchangeRateHistoryItemDto) {
  editingId.value = rate.id
  editCurrency.value = rate.currencyCode
  editValue.value = rate.rateValue
  editRecordedAt.value = toDateTimeLocalInput(rate.recordedAt)
  errorMessage.value = null
}

async function saveEdit() {
  if (!editingId.value) return
  if (editValue.value <= 0) {
    errorMessage.value = 'La tasa debe ser mayor a 0.'
    return
  }

  isSaving.value = true
  errorMessage.value = null
  try {
    await $fetch(`/api/exchange-rates/${editingId.value}`, {
      method: 'PATCH',
      body: {
        currencyCode: editCurrency.value,
        rateValue: Number(editValue.value),
        recordedAt: dateTimeLocalToIso(editRecordedAt.value),
      },
    })
    editingId.value = null
    await loadRates()
    emit('updated')
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo actualizar la tasa.'
  } finally {
    isSaving.value = false
  }
}

async function confirmDeleteRate() {
  if (!deletingRate.value) return
  isDeleting.value = true
  errorMessage.value = null
  try {
    await $fetch(`/api/exchange-rates/${deletingRate.value.id}`, {
      method: 'DELETE',
    })
    deletingRate.value = null
    await loadRates()
    emit('updated')
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo eliminar la tasa.'
  } finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      @click.self="emit('close')"
    >
      <div
        class="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl sm:p-6"
      >
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="text-xl font-extrabold text-slate-900 dark:text-white">
              Historial y Gestión de Tasas (EUR / USDT)
            </h2>
            <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Edita o elimina tasas registradas. La tasa vigente se actualizará al momento.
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

        <p
          v-if="errorMessage"
          class="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
        >
          {{ errorMessage }}
        </p>

        <div v-if="isLoading" class="mt-4 space-y-2">
          <div class="h-14 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div class="h-14 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
        </div>

        <div v-else-if="rates.length === 0" class="mt-6 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Aún no hay tasas registradas en el historial.
        </div>

        <div v-else class="mt-4 space-y-2.5">
          <div
            v-for="rate in rates"
            :key="rate.id"
            class="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/50"
          >
            <!-- Inline edit form -->
            <form v-if="editingId === rate.id" class="space-y-3" @submit.prevent="saveEdit">
              <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <select v-model="editCurrency" class="field-input py-2 text-sm">
                  <option value="USDT">USDT</option>
                  <option value="EUR">EUR (BCV)</option>
                </select>
                <input
                  v-model.number="editValue"
                  type="number"
                  step="0.0001"
                  min="0"
                  required
                  class="field-input py-2 text-sm font-bold"
                >
                <input
                  v-model="editRecordedAt"
                  type="datetime-local"
                  required
                  class="field-input py-2 text-sm"
                >
              </div>
              <div class="flex justify-end gap-2">
                <button
                  type="button"
                  class="btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
                  @click="editingId = null"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  class="btn-primary min-h-[36px] px-3 py-1.5 text-xs"
                  :disabled="isSaving"
                >
                  {{ isSaving ? 'Guardando...' : 'Guardar' }}
                </button>
              </div>
            </form>

            <!-- Read row -->
            <div v-else class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2.5">
                <span
                  class="rounded-lg px-2.5 py-1 text-xs font-extrabold"
                  :class="
                    rate.currencyCode === 'EUR'
                      ? 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                  "
                >
                  {{ rate.currencyCode }}
                </span>
                <div>
                  <p class="text-base font-extrabold text-slate-900 dark:text-white">
                    {{ formatRate(rate.rateValue) }} Bs.D
                  </p>
                  <p class="text-xs text-slate-500 dark:text-slate-400">
                    {{ formatDateTime(rate.recordedAt) }}
                  </p>
                </div>
              </div>

              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  class="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  @click="startEdit(rate)"
                >
                  Editar
                </button>
                <button
                  type="button"
                  class="rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:bg-rose-500/20 dark:text-rose-300"
                  @click="deletingRate = rate"
                >
                  Eliminar
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <ConfirmDeleteModal
      :open="Boolean(deletingRate)"
      title="Eliminar tasa cambiaria"
      :message="
        deletingRate
          ? `¿Deseas eliminar el registro de tasa ${deletingRate.currencyCode} (${formatRate(deletingRate.rateValue)} Bs.D)?`
          : ''
      "
      :is-deleting="isDeleting"
      @cancel="deletingRate = null"
      @confirm="confirmDeleteRate"
    />
  </Teleport>
</template>
