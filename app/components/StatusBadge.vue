<script setup lang="ts">
import type { BanknoteStatus } from '~/types/database'

const props = defineProps<{
  status: BanknoteStatus
}>()

const { banknoteStatusLabel } = useFormatters()

const badgeClasses = computed(() => {
  switch (props.status) {
    case 'IN_HAND':
      return 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-600/20 dark:bg-emerald-500/20 dark:text-emerald-300 dark:ring-emerald-400/30'
    case 'SPENT':
      return 'bg-slate-100 text-slate-700 ring-1 ring-slate-500/20 dark:bg-slate-700/70 dark:text-slate-200 dark:ring-slate-500/40'
    case 'COUNTERFEIT':
      return 'bg-rose-100 text-rose-800 ring-1 ring-rose-600/30 dark:bg-rose-500/25 dark:text-rose-200 dark:ring-rose-400/40'
  }
})
</script>

<template>
  <span class="inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-bold" :class="badgeClasses">
    {{ banknoteStatusLabel(status) }}
  </span>
</template>
