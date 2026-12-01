<script setup lang="ts">
import {
  ALLOWED_DENOMINATIONS,
  type BanknoteDenomination,
  type BanknoteInputDto,
} from '~/types/database'

const props = withDefaults(
  defineProps<{
    modelValue: BanknoteInputDto[]
    targetUsd?: number
    title?: string
    subtitle?: string
    allowPartialTarget?: boolean
  }>(),
  {
    title: 'Registro de Billetes USD',
    subtitle: 'Selecciona denominación, escribe el serial y presiona Agregar.',
    allowPartialTarget: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: BanknoteInputDto[]]
}>()

const { formatUsd } = useFormatters()

const selectedDenomination = ref<BanknoteDenomination>(20)
const serialInput = ref('')
const localError = ref<string | null>(null)
const serialFieldRef = ref<HTMLInputElement | null>(null)

const totalBanknotesUsd = computed(() =>
  props.modelValue.reduce((acc, item) => acc + item.denomination, 0),
)

const differenceUsd = computed(() => {
  if (props.targetUsd === undefined) return 0
  return Number((props.targetUsd - totalBanknotesUsd.value).toFixed(2))
})

function handleSerialInput(event: Event) {
  const target = event.target as HTMLInputElement
  serialInput.value = target.value.toUpperCase()
  localError.value = null
}

function addBanknote() {
  const normalized = serialInput.value.trim().toUpperCase()
  if (normalized.length < 3) {
    localError.value = 'Ingresa un número de serial válido (mínimo 3 caracteres).'
    return
  }
  if (normalized.length > 30) {
    localError.value = 'El número de serial no puede exceder 30 caracteres.'
    return
  }

  const alreadyAdded = props.modelValue.some((b) => b.serialNumber === normalized)
  if (alreadyAdded) {
    localError.value = `El serial ${normalized} ya está agregado en esta operación.`
    return
  }

  emit('update:modelValue', [
    ...props.modelValue,
    {
      serialNumber: normalized,
      denomination: selectedDenomination.value,
    },
  ])

  serialInput.value = ''
  localError.value = null
  nextTick(() => serialFieldRef.value?.focus())
}

function removeBanknote(index: number) {
  const next = [...props.modelValue]
  next.splice(index, 1)
  emit('update:modelValue', next)
}
</script>

<template>
  <div
    class="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-900/60 sm:p-4"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="min-w-0">
        <h3 class="text-base font-bold text-slate-900 dark:text-white">{{ title }}</h3>
        <p class="text-xs text-slate-500 dark:text-slate-400">
          {{ subtitle }}
        </p>
      </div>
      <div class="text-right">
        <p class="text-xs font-medium text-slate-500 dark:text-slate-400">Total en billetes</p>
        <p class="text-lg font-extrabold text-emerald-700 dark:text-emerald-400">
          {{ formatUsd(totalBanknotesUsd) }}
          <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
            ({{ modelValue.length }} billetes)
          </span>
        </p>
      </div>
    </div>

    <!-- Denomination quick buttons -->
    <div>
      <label class="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
        Denominación del billete
      </label>
      <div class="grid grid-cols-4 gap-2 sm:grid-cols-7">
        <button
          v-for="denom in ALLOWED_DENOMINATIONS"
          :key="denom"
          type="button"
          class="min-h-[44px] rounded-xl border text-sm font-extrabold transition sm:text-base"
          :class="
            selectedDenomination === denom
              ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950'
              : 'border-slate-300 bg-white text-slate-800 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-emerald-500'
          "
          @click="selectedDenomination = denom"
        >
          ${{ denom }}
        </button>
      </div>
    </div>

    <!-- Serial input + Add button -->
    <div class="flex flex-col gap-2 sm:flex-row">
      <div class="min-w-0 flex-1">
        <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Número de serial (mayúsculas)
        </label>
        <input
          ref="serialFieldRef"
          :value="serialInput"
          type="text"
          maxlength="30"
          autocomplete="off"
          autocapitalize="characters"
          placeholder="Ej: PF12345678A"
          class="field-input font-mono text-base font-bold uppercase tracking-wider sm:text-lg"
          @input="handleSerialInput"
          @keydown.enter.prevent="addBanknote"
        >
      </div>
      <div class="flex items-end">
        <button
          type="button"
          class="btn-primary min-h-[48px] w-full sm:w-auto"
          @click="addBanknote"
        >
          + Agregar ${{ selectedDenomination }}
        </button>
      </div>
    </div>

    <p
      v-if="localError"
      class="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
    >
      {{ localError }}
    </p>

    <!-- Target mismatch helper -->
    <div
      v-if="targetUsd !== undefined && targetUsd > 0 && differenceUsd !== 0 && (!allowPartialTarget || differenceUsd < 0)"
      class="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200"
    >
      <span v-if="differenceUsd > 0">
        Faltan <strong>{{ formatUsd(differenceUsd) }}</strong> en billetes para completar el monto objetivo ({{ formatUsd(targetUsd) }}).
      </span>
      <span v-else>
        Los billetes exceden por <strong>{{ formatUsd(Math.abs(differenceUsd)) }}</strong> el monto objetivo ({{ formatUsd(targetUsd) }}).
      </span>
    </div>

    <!-- Added banknotes list -->
    <div v-if="modelValue.length > 0" class="space-y-2">
      <div
        v-for="(note, index) in modelValue"
        :key="note.serialNumber"
        class="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm dark:border-slate-700 dark:bg-slate-800"
      >
        <div class="flex min-w-0 items-center gap-2.5">
          <span
            class="inline-flex min-w-[48px] shrink-0 items-center justify-center rounded-lg bg-emerald-50 px-2 py-1 text-sm font-extrabold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
          >
            ${{ note.denomination }}
          </span>
          <span class="truncate font-mono text-sm font-bold tracking-wider text-slate-900 dark:text-slate-100 sm:text-base">
            {{ note.serialNumber }}
          </span>
        </div>
        <button
          type="button"
          class="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/15 sm:text-sm"
          @click="removeBanknote(index)"
        >
          Quitar
        </button>
      </div>
    </div>

    <p v-else class="text-center text-sm text-slate-400 dark:text-slate-500">
      Aún no has agregado billetes a esta operación.
    </p>
  </div>
</template>
