<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  ALLOWED_DENOMINATIONS,
  type BanknoteDenomination,
  type BanknoteInputDto,
  type BanknotePendingState,
  type FlushBanknoteResult,
} from '~/types/database'

const props = withDefaults(
  defineProps<{
    modelValue: BanknoteInputDto[]
    targetUsd?: number
    title?: string
    subtitle?: string
    allowPartialTarget?: boolean
    compact?: boolean
  }>(),
  {
    title: 'Billetes USD (Seriales)',
    subtitle: 'Escribe el serial y presiona Confirmar (o Enter si vas a cargar varios).',
    allowPartialTarget: false,
    compact: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: BanknoteInputDto[]]
  'update:pendingState': [state: BanknotePendingState]
}>()

const { formatUsd } = useFormatters()

const selectedDenomination = ref<BanknoteDenomination>(20)
const serialInput = ref('')
const localError = ref<string | null>(null)
const serialFieldRef = ref<HTMLInputElement | null>(null)

const committedTotalUsd = computed(() =>
  props.modelValue.reduce((acc, item) => acc + item.denomination, 0),
)

const normalizedPendingSerial = computed(() => serialInput.value.trim().toUpperCase())
const hasPendingSerial = computed(() => normalizedPendingSerial.value.length > 0)

// Effective total counts both already-added notes and a typed draft serial so live feedback is accurate
const effectiveTotalUsd = computed(
  () => committedTotalUsd.value + (hasPendingSerial.value ? selectedDenomination.value : 0),
)

const effectiveCount = computed(
  () => props.modelValue.length + (hasPendingSerial.value ? 1 : 0),
)

const differenceUsd = computed(() => {
  if (props.targetUsd === undefined) return 0
  return Number((props.targetUsd - effectiveTotalUsd.value).toFixed(2))
})

function suggestDenominationFor(amount: number): BanknoteDenomination | null {
  const rounded = Math.round(amount * 100) / 100
  const exact = ALLOWED_DENOMINATIONS.find((d) => d === rounded)
  if (exact) return exact
  // Pick largest denomination <= remaining amount when positive
  for (let i = ALLOWED_DENOMINATIONS.length - 1; i >= 0; i--) {
    const denom = ALLOWED_DENOMINATIONS[i]
    if (denom && denom <= rounded) return denom
  }
  return null
}

// Automatically pre-select matching denomination when targetUsd changes and input is empty
watch(
  () => [props.targetUsd, committedTotalUsd.value] as const,
  ([target, committed]) => {
    if (target === undefined || target <= 0) return
    if (serialInput.value.trim().length > 0) return
    const remaining = Number((target - committed).toFixed(2))
    if (remaining <= 0) return
    const suggested = suggestDenominationFor(remaining)
    if (suggested) {
      selectedDenomination.value = suggested
    }
  },
  { immediate: true },
)

watch(
  [hasPendingSerial, selectedDenomination, normalizedPendingSerial],
  () => {
    emit('update:pendingState', {
      hasPending: hasPendingSerial.value,
      pendingDenomination: selectedDenomination.value,
      pendingSerial: normalizedPendingSerial.value,
    })
  },
  { immediate: true },
)

function handleSerialInput(event: Event) {
  const target = event.target as HTMLInputElement
  serialInput.value = target.value.toUpperCase()
  localError.value = null
}

function addBanknote(focusAfter = true): FlushBanknoteResult {
  const normalized = serialInput.value.trim().toUpperCase()
  if (normalized.length < 3) {
    const msg = 'Ingresa un número de serial válido (mínimo 3 caracteres).'
    localError.value = msg
    return { ok: false, notes: props.modelValue, error: msg }
  }
  if (normalized.length > 30) {
    const msg = 'El número de serial no puede exceder 30 caracteres.'
    localError.value = msg
    return { ok: false, notes: props.modelValue, error: msg }
  }

  const alreadyAdded = props.modelValue.some((b) => b.serialNumber === normalized)
  if (alreadyAdded) {
    const msg = `El serial ${normalized} ya está agregado en esta operación.`
    localError.value = msg
    return { ok: false, notes: props.modelValue, error: msg }
  }

  const nextNotes: BanknoteInputDto[] = [
    ...props.modelValue,
    {
      serialNumber: normalized,
      denomination: selectedDenomination.value,
    },
  ]

  emit('update:modelValue', nextNotes)
  serialInput.value = ''
  localError.value = null

  if (focusAfter) {
    nextTick(() => serialFieldRef.value?.focus())
  }

  return { ok: true, notes: nextNotes }
}

/**
 * Called automatically by parent forms on Confirmar/Submit.
 * If the user typed a serial without clicking "+ Otro billete", it commits it seamlessly!
 */
function flushPendingSerial(): FlushBanknoteResult {
  if (!hasPendingSerial.value) {
    return { ok: true, notes: props.modelValue }
  }
  return addBanknote(false)
}

function clearDraft() {
  serialInput.value = ''
  localError.value = null
}

function removeBanknote(index: number) {
  const next = [...props.modelValue]
  next.splice(index, 1)
  emit('update:modelValue', next)
}

defineExpose({
  flushPendingSerial,
  clearDraft,
  hasPendingSerial,
  effectiveTotalUsd,
})
</script>

<template>
  <div
    class="rounded-2xl border border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-[#0b1017]/90"
    :class="compact ? 'space-y-3.5 p-3.5 sm:p-4' : 'space-y-4 p-4 sm:p-5'"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="min-w-0">
        <h3 class="text-base font-bold text-slate-900 dark:text-white">
          {{ title }}
        </h3>
        <p v-if="subtitle" class="text-xs text-slate-500 dark:text-slate-400">
          {{ subtitle }}
        </p>
      </div>
      <div class="text-right">
        <p class="text-xs font-medium text-slate-500 dark:text-slate-400">Total billetes</p>
        <p class="text-lg font-extrabold text-emerald-700 dark:text-emerald-400">
          {{ formatUsd(effectiveTotalUsd) }}
          <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
            ({{ effectiveCount }})
          </span>
        </p>
      </div>
    </div>

    <!-- Denomination quick pills -->
    <div>
      <label
        class="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400"
      >
        Denominación del billete
      </label>
      <div class="grid grid-cols-4 gap-2 sm:grid-cols-7">
        <button
          v-for="denom in ALLOWED_DENOMINATIONS"
          :key="denom"
          type="button"
          class="min-h-[44px] rounded-xl border text-sm font-extrabold transition sm:min-h-[48px] sm:text-base"
          :class="
            selectedDenomination === denom
              ? 'border-emerald-500 bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/20'
              : 'border-slate-300 bg-white text-slate-800 hover:border-emerald-400 dark:border-slate-700 dark:bg-[#111823] dark:text-slate-200 dark:hover:border-emerald-500'
          "
          @click="selectedDenomination = denom"
        >
          ${{ denom }}
        </button>
      </div>
    </div>

    <!-- Serial input + "+ Otro billete" button -->
    <div class="flex flex-col gap-2.5 sm:flex-row">
      <div class="min-w-0 flex-1">
        <input
          ref="serialFieldRef"
          :value="serialInput"
          type="text"
          maxlength="30"
          autocomplete="off"
          autocapitalize="characters"
          placeholder="Serial ej: PF12345678A"
          class="field-input min-h-[48px] font-mono text-base font-bold uppercase tracking-wider sm:text-lg"
          @input="handleSerialInput"
          @keydown.enter.prevent="addBanknote(true)"
        >
      </div>
      <button
        type="button"
        class="btn-secondary min-h-[48px] shrink-0 whitespace-nowrap px-4 text-sm"
        :disabled="!hasPendingSerial"
        @click="addBanknote(true)"
      >
        + Otro billete
      </button>
    </div>

    <!-- Instant auto-include hint when user typed a serial -->
    <div
      v-if="hasPendingSerial && !localError"
      class="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
    >
      <span class="truncate">
        ✓ <strong>${{ selectedDenomination }}</strong> ({{ normalizedPendingSerial }}) se incluirá automáticamente al confirmar.
      </span>
    </div>

    <p
      v-if="localError"
      class="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
    >
      {{ localError }}
    </p>

    <!-- Target mismatch helper -->
    <div
      v-if="targetUsd !== undefined && targetUsd > 0 && differenceUsd !== 0 && (!allowPartialTarget || differenceUsd < 0)"
      class="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200"
    >
      <span v-if="differenceUsd > 0">
        Faltan <strong>{{ formatUsd(differenceUsd) }}</strong> en billetes para completar {{ formatUsd(targetUsd) }}.
      </span>
      <span v-else>
        Los billetes exceden por <strong>{{ formatUsd(Math.abs(differenceUsd)) }}</strong> el monto objetivo ({{ formatUsd(targetUsd) }}).
      </span>
    </div>

    <!-- Added banknotes list -->
    <div v-if="modelValue.length > 0" class="max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
      <div
        v-for="(note, index) in modelValue"
        :key="note.serialNumber"
        class="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 shadow-sm dark:border-slate-700/80 dark:bg-[#111823]"
      >
        <div class="flex min-w-0 items-center gap-2">
          <span
            class="inline-flex min-w-[44px] shrink-0 items-center justify-center rounded-lg bg-emerald-50 px-2 py-0.5 text-xs font-extrabold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
          >
            ${{ note.denomination }}
          </span>
          <span class="truncate font-mono text-xs font-bold tracking-wider text-slate-900 dark:text-slate-100 sm:text-sm">
            {{ note.serialNumber }}
          </span>
        </div>
        <button
          type="button"
          class="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/15"
          @click="removeBanknote(index)"
        >
          Quitar
        </button>
      </div>
    </div>
  </div>
</template>
