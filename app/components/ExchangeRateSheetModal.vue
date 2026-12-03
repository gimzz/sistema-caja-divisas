<script setup lang="ts">
export type TransferRateMode = 'USDT' | 'EUR' | 'CUSTOM'

const props = defineProps<{
  open: boolean
  mode: TransferRateMode
  rateValue: number
  usdtRate: number
  eurRate: number
  isSyncing: boolean
}>()

const emit = defineEmits<{
  close: []
  sync: []
  apply: [payload: { mode: TransferRateMode; rateValue: number }]
}>()

const { formatRate } = useFormatters()

const localMode = ref<TransferRateMode>(props.mode)
const localInput = ref<string>(props.rateValue > 0 ? String(props.rateValue) : '')

watch(
  () => [props.open, props.mode, props.rateValue] as const,
  ([isOpen, nextMode, nextRate]) => {
    if (isOpen) {
      localMode.value = nextMode
      localInput.value = nextRate > 0 ? String(nextRate) : ''
    }
  },
)

watch(
  () => [props.usdtRate, props.eurRate] as const,
  ([u, e]) => {
    if (!props.open) return
    if (localMode.value === 'USDT' && u > 0) localInput.value = String(u)
    if (localMode.value === 'EUR' && e > 0) localInput.value = String(e)
  },
)

function chooseMode(mode: TransferRateMode) {
  localMode.value = mode
  if (mode === 'USDT' && props.usdtRate > 0) {
    localInput.value = String(props.usdtRate)
  } else if (mode === 'EUR' && props.eurRate > 0) {
    localInput.value = String(props.eurRate)
  }
}

function pressKey(key: string) {
  if (key === 'BACKSPACE') {
    localInput.value = localInput.value.slice(0, -1)
    return
  }
  if (key === 'CLEAR') {
    localInput.value = ''
    return
  }
  if (key === '.') {
    if (localInput.value.includes('.')) return
    localInput.value = localInput.value.length === 0 ? '0.' : `${localInput.value}.`
    return
  }
  if (localInput.value.length >= 12) return
  localInput.value = localInput.value === '0' ? key : `${localInput.value}${key}`
}

const parsedRate = computed(() => {
  const num = Number(localInput.value)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.round((num + Number.EPSILON) * 10000) / 10000
})

function handleApply() {
  emit('apply', {
    mode: localMode.value,
    rateValue: parsedRate.value,
  })
  emit('close')
}

const keypadKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'BACKSPACE'] as const
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      @click.self="emit('close')"
    >
      <div
        class="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl sm:p-6"
      >
        <!-- Drag handle (mobile visual cue) -->
        <div class="mx-auto mb-3 h-1.5 w-12 rounded-full bg-slate-200 dark:bg-slate-700 sm:hidden" />

        <div class="flex items-center justify-between gap-2">
          <div>
            <h2 class="text-lg font-extrabold text-slate-900 dark:text-white">Tasa de cambio</h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              Elige referencia USDT, Euro BCV o escribe una tasa libre.
            </p>
          </div>
          <button
            type="button"
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            aria-label="Cerrar"
            @click="emit('close')"
          >
            ✕
          </button>
        </div>

        <!-- Mode Selector -->
        <div class="mt-4 grid grid-cols-3 gap-1.5 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            class="min-h-[44px] rounded-xl px-2 py-1.5 text-center transition"
            :class="
              localMode === 'USDT'
                ? 'bg-emerald-600 text-white shadow-sm dark:bg-emerald-500 dark:text-slate-950'
                : 'text-slate-700 dark:text-slate-300'
            "
            @click="chooseMode('USDT')"
          >
            <p class="text-xs font-extrabold">USDT</p>
            <p class="text-[10px] opacity-80">{{ usdtRate > 0 ? formatRate(usdtRate) : '—' }}</p>
          </button>

          <button
            type="button"
            class="min-h-[44px] rounded-xl px-2 py-1.5 text-center transition"
            :class="
              localMode === 'EUR'
                ? 'bg-blue-600 text-white shadow-sm dark:bg-blue-500 dark:text-white'
                : 'text-slate-700 dark:text-slate-300'
            "
            @click="chooseMode('EUR')"
          >
            <p class="text-xs font-extrabold">Euro BCV</p>
            <p class="text-[10px] opacity-80">{{ eurRate > 0 ? formatRate(eurRate) : '—' }}</p>
          </button>

          <button
            type="button"
            class="min-h-[44px] rounded-xl px-2 py-1.5 text-center transition"
            :class="
              localMode === 'CUSTOM'
                ? 'bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950'
                : 'text-slate-700 dark:text-slate-300'
            "
            @click="chooseMode('CUSTOM')"
          >
            <p class="text-xs font-extrabold">Libre</p>
            <p class="text-[10px] opacity-80">Manual</p>
          </button>
        </div>

        <!-- Live sync button -->
        <div class="mt-3 flex items-center justify-between gap-2">
          <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
            1 USD equivale a:
          </span>
          <button
            type="button"
            class="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
            :disabled="isSyncing"
            @click="emit('sync')"
          >
            ↻ {{ isSyncing ? 'Sincronizando...' : 'Traer BCV / USDT' }}
          </button>
        </div>

        <!-- Large Rate Display / Direct Input -->
        <div class="mt-2 flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-950">
          <span class="text-base font-bold text-slate-400">Bs.</span>
          <input
            v-model="localInput"
            type="text"
            inputmode="decimal"
            placeholder="0.0000"
            class="w-full min-w-0 bg-transparent font-mono text-2xl font-extrabold text-slate-900 outline-none dark:text-white"
          >
          <button
            v-if="localInput"
            type="button"
            class="shrink-0 rounded-lg px-2 py-1 text-xs font-bold text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            @click="pressKey('CLEAR')"
          >
            Borrar
          </button>
        </div>

        <!-- Touch Numeric Keypad (fast thumb entry on iPhone) -->
        <div class="mt-3 grid grid-cols-3 gap-2">
          <button
            v-for="key in keypadKeys"
            :key="key"
            type="button"
            class="flex min-h-[48px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-lg font-extrabold text-slate-900 transition active:scale-95 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/80 dark:text-white dark:hover:bg-slate-700"
            @click="pressKey(key)"
          >
            {{ key === 'BACKSPACE' ? '⌫' : key }}
          </button>
        </div>

        <!-- Confirm Button -->
        <button
          type="button"
          class="btn-primary mt-4 w-full py-3.5 text-base"
          :disabled="localMode !== 'CUSTOM' && parsedRate <= 0"
          @click="handleApply"
        >
          {{
            localMode === 'CUSTOM' && parsedRate <= 0
              ? 'Usar montos libres sin tasa fija'
              : `Aplicar tasa (${formatRate(parsedRate)} Bs.D)`
          }}
        </button>
      </div>
    </div>
  </Teleport>
</template>
