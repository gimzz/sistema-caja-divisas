<script setup lang="ts">
import {
  ALLOWED_DENOMINATIONS,
  type BanknoteDenomination,
  type BanknoteSearchResultDto,
  type BanknoteStatus,
  type CustomerDirectoryItemDto,
} from '~/types/database'

const props = defineProps<{
  open: boolean
  banknote: BanknoteSearchResultDto | null
  customers: CustomerDirectoryItemDto[]
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const { toDateTimeLocalInput, dateTimeLocalToIso } = useFormatters()

const serialNumber = ref('')
const denomination = ref<BanknoteDenomination>(20)
const customerId = ref('')
const status = ref<BanknoteStatus>('IN_HAND')
const receivedAtLocal = ref('')

const isSaving = ref(false)
const errorMessage = ref<string | null>(null)

watch(
  () => [props.open, props.banknote] as const,
  ([isOpen, note]) => {
    if (isOpen && note) {
      serialNumber.value = note.serialNumber
      denomination.value = note.denomination
      customerId.value = note.customer.id
      status.value = note.status
      receivedAtLocal.value = toDateTimeLocalInput(note.receivedAt)
      errorMessage.value = null
    }
  },
  { immediate: true },
)

function handleSerialInput(event: Event) {
  serialNumber.value = (event.target as HTMLInputElement).value.toUpperCase()
}

async function handleSave() {
  if (!props.banknote) return
  errorMessage.value = null

  const normalized = serialNumber.value.trim().toUpperCase()
  if (normalized.length < 3) {
    errorMessage.value = 'El número de serial debe tener al menos 3 caracteres.'
    return
  }

  isSaving.value = true
  try {
    await $fetch(`/api/banknotes/${props.banknote.id}`, {
      method: 'PATCH',
      body: {
        serialNumber: normalized,
        denomination: denomination.value,
        customerId: customerId.value,
        status: status.value,
        receivedAt: dateTimeLocalToIso(receivedAtLocal.value),
      },
    })
    emit('saved')
    emit('close')
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo actualizar el billete.'
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && banknote"
      class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      @click.self="!isSaving && emit('close')"
    >
      <div
        class="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl sm:p-6"
      >
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="text-xl font-extrabold text-slate-900 dark:text-white">
              Editar Billete USD
            </h2>
            <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Corrige serial, denominación, cliente, estado o fecha de recepción.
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
          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Número de serial (normalizado en mayúsculas)
            </label>
            <input
              :value="serialNumber"
              type="text"
              maxlength="30"
              required
              autocapitalize="characters"
              class="field-input font-mono text-lg font-bold uppercase tracking-wider"
              @input="handleSerialInput"
            >
          </div>

          <div>
            <label class="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Denominación
            </label>
            <div class="grid grid-cols-4 gap-2 sm:grid-cols-7">
              <button
                v-for="denom in ALLOWED_DENOMINATIONS"
                :key="denom"
                type="button"
                class="min-h-[42px] rounded-xl border text-sm font-extrabold transition"
                :class="
                  denomination === denom
                    ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950'
                    : 'border-slate-300 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                "
                @click="denomination = denom"
              >
                ${{ denom }}
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Estado del billete
              </label>
              <select v-model="status" class="field-input">
                <option value="IN_HAND">En Caja</option>
                <option value="SPENT">Entregado</option>
                <option value="COUNTERFEIT">Falso</option>
              </select>
            </div>

            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Fecha de recepción
              </label>
              <input v-model="receivedAtLocal" type="datetime-local" required class="field-input">
            </div>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Cliente que entregó el billete
            </label>
            <select v-model="customerId" required class="field-input">
              <option v-for="c in customers" :key="c.id" :value="c.id">
                {{ c.fullName }} {{ c.phone ? `(${c.phone})` : '' }}
              </option>
            </select>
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
              {{ isSaving ? 'Guardando...' : 'Actualizar Billete' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
