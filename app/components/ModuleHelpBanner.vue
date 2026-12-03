<script setup lang="ts">
import { onMounted, ref } from 'vue'

const props = defineProps<{
  storageKey: string
  title: string
  summary: string
  tips: string[]
}>()

const isExpanded = ref(true)

function fullKey() {
  return `caja_help_hidden:${props.storageKey}`
}

onMounted(() => {
  try {
    if (localStorage.getItem(fullKey()) === '1') {
      isExpanded.value = false
    }
  } catch {
    // Ignore storage errors in private mode
  }
})

function toggleHelp() {
  isExpanded.value = !isExpanded.value
  try {
    if (isExpanded.value) {
      localStorage.removeItem(fullKey())
    } else {
      localStorage.setItem(fullKey(), '1')
    }
  } catch {
    // Ignore storage errors
  }
}
</script>

<template>
  <div>
    <!-- Expanded discreet guide card -->
    <aside
      v-if="isExpanded"
      class="rounded-2xl border border-emerald-500/25 bg-emerald-50/70 px-4 py-3 text-xs text-slate-700 dark:border-emerald-500/25 dark:bg-emerald-500/[0.07] dark:text-slate-200 sm:text-sm"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0 space-y-1">
          <p class="flex items-center gap-1.5 font-extrabold text-emerald-800 dark:text-emerald-300">
            <span>💡</span>
            <span>{{ title }}</span>
          </p>
          <p class="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {{ summary }}
          </p>
        </div>
        <button
          type="button"
          class="shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold text-slate-500 transition hover:bg-emerald-500/15 hover:text-emerald-800 dark:text-slate-400 dark:hover:text-emerald-300"
          @click="toggleHelp"
        >
          Ocultar
        </button>
      </div>

      <ul v-if="tips.length > 0" class="mt-2.5 space-y-1 border-t border-emerald-500/15 pt-2">
        <li
          v-for="tip in tips"
          :key="tip"
          class="flex items-start gap-1.5 text-xs text-slate-600 dark:text-slate-300"
        >
          <span class="mt-0.5 font-bold text-emerald-600 dark:text-emerald-400">•</span>
          <span>{{ tip }}</span>
        </li>
      </ul>
    </aside>

    <!-- Collapsed discreet pill to reopen anytime -->
    <button
      v-else
      type="button"
      class="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1 text-xs font-bold text-slate-600 transition hover:border-emerald-500/40 hover:text-emerald-700 dark:border-slate-800 dark:bg-[#111823] dark:text-slate-400 dark:hover:text-emerald-300"
      @click="toggleHelp"
    >
      <span>💡</span>
      <span>Ver ayuda rápida de esta pantalla</span>
    </button>
  </div>
</template>
