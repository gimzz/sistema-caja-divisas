<script setup lang="ts">
import type { BanknoteInputDto } from '~/types/database'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const transactionType = ref<'OPENING_BALANCE' | 'ADJUSTMENT'>('OPENING_BALANCE')
const amountVes = ref<number>(0)
const amountUsd = ref<number>(0)
const includeBanknotes = ref(false)
const banknotes = ref<BanknoteInputDto[]>([])
const description = ref('Saldo inicial de caja y banco')

const isSubmitting = ref(false)
const errorMessage = ref<string | null>(null)

const banknotesSum = computed(() =>
  banknotes.value.reduce((acc, item) => acc + item.denomination, 0),
)

watch(banknotesSum, (sum) => {
  if (includeBanknotes.value && sum > amountUsd.value) {
    amountUsd.value = sum
  }
})

watch(includeBanknotes, (enabled) => {
  if (!enabled) {
    banknotes.value = []
  }
})

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      errorMessage.value = null
    }
  },
)

function resetFields() {
  transactionType.value = 'OPENING_BALANCE'
  amountVes.value = 0
  amountUsd.value = 0
  includeBanknotes.value = false
  banknotes.value = []
  description.value = 'Saldo inicial de caja y banco'
  errorMessage.value = null
}

async function handleSubmit() {
  errorMessage.value = null
  const ves = Number(amountVes.value || 0)
  const usd = Number(amountUsd.value || 0)

  if (ves <= 0 && usd <= 0) {
    errorMessage.value = 'Ingresa un monto mayor a 0 en Banco (Bs.D), en Efectivo (USD), o en ambos.'
    return
  }

  if (includeBanknotes.value && banknotesSum.value > usd) {
    errorMessage.value = `La suma de los billetes ($${banknotesSum.value}) supera el monto USD ($${usd}).`
    return
  }

  isSubmitting.value = true
  try {
    await $fetch('/api/opening-balances', {
      method: 'POST',
      body: {
        transactionType: transactionType.value,
        amountVes: ves,
        amountUsd: usd,
        description: description.value.trim() || null,
        banknotes: includeBanknotes.value ? banknotes.value : [],
      },
    })
    resetFields()
    emit('saved')
    emit('close')
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo registrar el saldo inicial.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      @click.self="emit('close')"
    >
      <div
        class="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl sm:p-6"
      >
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="text-xl font-extrabold text-slate-900 dark:text-white">
              Cargar Saldo Inicial / Ajuste
            </h2>
            <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Registra el efectivo USD y/o bolívares en banco con los que inicias operaciones.
            </p>
          </div>
          <button
            type="button"
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            aria-label="Cerrar"
            @click="emit('close')"
          >
            ✕
          </button>
        </div>

        <form class="mt-5 space-y-4" @submit.prevent="handleSubmit">
          <!-- Type selector -->
          <div class="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              class="min-h-[40px] rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm"
              :class="
                transactionType === 'OPENING_BALANCE'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              "
              @click="transactionType = 'OPENING_BALANCE'"
            >
              Saldo Inicial
            </button>
            <button
              type="button"
              class="min-h-[40px] rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm"
              :class="
                transactionType === 'ADJUSTMENT'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              "
              @click="transactionType = 'ADJUSTMENT'"
            >
              Ajuste / Ingreso Extra
            </button>
          </div>

          <!-- VES + USD Inputs -->
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Saldo Banco (Bs.D)
              </label>
              <input
                v-model.number="amountVes"
                type="number"
                step="0.01"
                min="0"
                inputmode="decimal"
                placeholder="Ej: 45000.00"
                class="field-input text-lg font-bold"
              >
            </div>

            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Efectivo en Caja (USD)
              </label>
              <input
                v-model.number="amountUsd"
                type="number"
                step="0.01"
                min="0"
                inputmode="decimal"
                placeholder="Ej: 200.00"
                class="field-input text-lg font-bold text-emerald-700 dark:text-emerald-400"
              >
            </div>
          </div>

          <!-- Optional serialized initial banknotes -->
          <div v-if="amountUsd > 0" class="space-y-3">
            <label
              class="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
            >
              <input
                v-model="includeBanknotes"
                type="checkbox"
                class="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              >
              <span>Registrar seriales y denominaciones de los billetes USD iniciales (opcional)</span>
            </label>

            <BanknoteInputList
              v-if="includeBanknotes"
              v-model="banknotes"
              :target-usd="amountUsd"
              :allow-partial-target="true"
              title="Billetes Iniciales en Caja"
              subtitle="Puedes cargar todos o solo algunos seriales; el resto quedará como saldo inicial USD."
            />
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Nota / Descripción
            </label>
            <input
              v-model="description"
              type="text"
              maxlength="500"
              placeholder="Ej: Saldo inicial real en Banesco y caja física"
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
            <button type="button" class="btn-secondary" @click="emit('close')">
              Cancelar
            </button>
            <button type="submit" class="btn-primary" :disabled="isSubmitting">
              {{ isSubmitting ? 'Guardando...' : 'Guardar Saldo Inicial' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
