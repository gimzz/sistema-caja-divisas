<script setup lang="ts">
const { isOpen, closeTutorial } = useOnboarding()

const currentStep = ref(0)
const dontShowAgain = ref(true)

const slides = [
  {
    badge: 'Paso 1 de 4 · Caja Dual',
    title: 'Ingresos y Egresos en USD y Bs.D',
    description:
      'Registra todas tus entradas (ventas, capital base u otros ingresos) y tus salidas o gastos en Efectivo USD o Banco Bs.D, eligiendo la fecha exacta en que ocurrieron.',
    highlights: [
      'Todo dinero que entra se registra desde Ingresos (USD, Bs.D o Mixto).',
      'En Egresos puedes marcar qué billetes físicos salen de caja.',
    ],
    accentClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
    icon: 'wallet',
  },
  {
    badge: 'Paso 2 de 4 · Transferencias entre Cuentas',
    title: 'Transferencias Bidireccionales (Bs ⇄ $)',
    description:
      'Mueve fondos entre tu Banco Bs.D y Efectivo $ en ambas direcciones: compra USD (Bs → $) o vende USD ($ → Bs) eligiendo Tasa USDT, Euro (BCV) o una tasa libre con cálculo de spread al instante.',
    highlights: [
      'Cambia la dirección con un toque y mira si ganaste o pagaste sobrecosto.',
      'Soporta Vuelto / Cambio en USD o Bs.D con cuadre exacto de billetes.',
    ],
    accentClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
    icon: 'transfer',
  },
  {
    badge: 'Paso 3 de 4 · Control Anti-Falsificación',
    title: 'Trazabilidad Exacta por Serial',
    description:
      'Cada billete físico USD queda guardado con su denominación, serial en mayúsculas y el cliente o cambista que lo entregó. Si detectas un billete falso, lo ubicas al instante.',
    highlights: [
      'Busca por serial completo o parcial en la pestaña Seriales.',
      'Edita, elimina o cambia el estado entre En Caja, Entregado o Falso.',
    ],
    accentClass: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
    icon: 'shield',
  },
  {
    badge: 'Paso 4 de 4 · Historial Total',
    title: 'Calendario, Filtros y Paginación',
    description:
      'Visualiza tus ingresos, egresos y transferencias día por día en el Calendario o usa la Lista Paginada con filtros por moneda, tipo, fecha y serial.',
    highlights: [
      'Edita o elimina cualquier movimiento: los saldos se recalculan solos.',
      'Puedes volver a abrir esta guía cuando quieras desde el botón ? arriba.',
    ],
    accentClass: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300',
    icon: 'calendar',
  },
] as const

const activeSlide = computed(() => slides[currentStep.value] ?? slides[0])
const isFirstStep = computed(() => currentStep.value === 0)
const isLastStep = computed(() => currentStep.value === slides.length - 1)

watch(isOpen, (open) => {
  if (open) {
    currentStep.value = 0
  }
})

function nextStep() {
  if (isLastStep.value) {
    closeTutorial(dontShowAgain.value)
  } else {
    currentStep.value += 1
  }
}

function prevStep() {
  if (!isFirstStep.value) {
    currentStep.value -= 1
  }
}

function skipTutorial() {
  closeTutorial(dontShowAgain.value)
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isOpen"
      class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      @click.self="skipTutorial"
    >
      <div
        class="w-full max-w-lg rounded-t-3xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl sm:p-6"
      >
        <!-- Top step indicator & Skip -->
        <div class="flex items-center justify-between gap-2">
          <span
            class="rounded-full px-3 py-1 text-xs font-extrabold"
            :class="activeSlide.accentClass"
          >
            {{ activeSlide.badge }}
          </span>
          <button
            type="button"
            class="rounded-lg px-2.5 py-1 text-xs font-bold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            @click="skipTutorial"
          >
            Omitir tutorial
          </button>
        </div>

        <!-- Progress bar -->
        <div class="mt-3 grid grid-cols-4 gap-1.5">
          <div
            v-for="(_, index) in slides"
            :key="index"
            class="h-1.5 rounded-full transition-all"
            :class="
              index <= currentStep
                ? 'bg-emerald-600 dark:bg-emerald-400'
                : 'bg-slate-200 dark:bg-slate-800'
            "
          />
        </div>

        <!-- Card Body -->
        <div class="mt-5 space-y-4">
          <div
            class="flex h-14 w-14 items-center justify-center rounded-2xl"
            :class="activeSlide.accentClass"
          >
            <svg
              v-if="activeSlide.icon === 'wallet'"
              class="h-7 w-7"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
            </svg>
            <svg
              v-else-if="activeSlide.icon === 'transfer'"
              class="h-7 w-7"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
            </svg>
            <svg
              v-else-if="activeSlide.icon === 'shield'"
              class="h-7 w-7"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
            <svg
              v-else
              class="h-7 w-7"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>

          <div>
            <h2 class="text-xl font-extrabold text-slate-900 dark:text-white">
              {{ activeSlide.title }}
            </h2>
            <p class="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {{ activeSlide.description }}
            </p>
          </div>

          <ul class="space-y-2 rounded-2xl bg-slate-50 p-3.5 text-xs font-medium text-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
            <li
              v-for="point in activeSlide.highlights"
              :key="point"
              class="flex items-start gap-2"
            >
              <span class="mt-0.5 text-emerald-600 dark:text-emerald-400">✓</span>
              <span>{{ point }}</span>
            </li>
          </ul>
        </div>

        <!-- Do not show again preference -->
        <label class="mt-4 flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
          <input
            v-model="dontShowAgain"
            type="checkbox"
            class="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          >
          No volver a mostrar automáticamente al iniciar
        </label>

        <!-- Navigation Controls -->
        <div class="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            class="btn-secondary min-h-[44px] px-4 text-sm"
            :disabled="isFirstStep"
            @click="prevStep"
          >
            ← Anterior
          </button>

          <span class="text-xs font-extrabold text-slate-400">
            {{ currentStep + 1 }} / {{ slides.length }}
          </span>

          <button
            type="button"
            class="btn-primary min-h-[44px] px-5 text-sm"
            @click="nextStep"
          >
            {{ isLastStep ? '¡Empezar!' : 'Siguiente →' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
