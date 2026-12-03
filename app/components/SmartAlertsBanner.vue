<script setup lang="ts">
import type { SmartAlertItemDto } from '~/types/database'

defineProps<{
  alerts: SmartAlertItemDto[]
  compact?: boolean
}>()

function handleAction(alert: SmartAlertItemDto) {
  if (alert.actionModal === 'transfer') {
    navigateTo({ path: '/transfers/new', query: { direction: 'VES_TO_USD' } })
  } else if (alert.actionModal === 'credits') {
    navigateTo('/credits')
  }
}

function cardClasses(severity: SmartAlertItemDto['severity']): string {
  switch (severity) {
    case 'danger':
      return 'border-rose-500/40 bg-rose-50/80 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-100'
    case 'warning':
      return 'border-amber-500/40 bg-amber-50/80 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100'
    default:
      return 'border-emerald-500/35 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-100'
  }
}

function badgeClasses(severity: SmartAlertItemDto['severity']): string {
  switch (severity) {
    case 'danger':
      return 'bg-rose-600 text-white dark:bg-rose-500 dark:text-slate-950'
    case 'warning':
      return 'bg-amber-500 text-slate-950'
    default:
      return 'bg-emerald-500 text-slate-950'
  }
}
</script>

<template>
  <section v-if="alerts.length > 0" class="space-y-2.5">
    <div class="flex items-center justify-between gap-2">
      <h2 class="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        <span class="h-2 w-2 rounded-full bg-amber-500" />
        Alertas de Reposición y Tipo de Cambio ({{ alerts.length }})
      </h2>
    </div>

    <div class="grid grid-cols-1 gap-2.5">
      <article
        v-for="alert in alerts"
        :key="alert.id"
        class="flex flex-col gap-3 rounded-2xl border p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
        :class="cardClasses(alert.severity)"
      >
        <div class="min-w-0 flex-1 space-y-1">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="rounded-lg px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide"
              :class="badgeClasses(alert.severity)"
            >
              {{
                alert.severity === 'danger'
                  ? 'Alerta'
                  : alert.severity === 'warning'
                    ? 'Recomendación'
                    : 'Aviso'
              }}
            </span>
            <h3 class="text-sm font-extrabold sm:text-base">
              {{ alert.title }}
            </h3>
            <span
              v-if="alert.metricLabel"
              class="rounded-md bg-black/10 px-2 py-0.5 text-xs font-extrabold dark:bg-white/10"
            >
              {{ alert.metricLabel }}
            </span>
          </div>
          <p class="text-xs leading-relaxed opacity-90 sm:text-sm">
            {{ alert.message }}
          </p>
        </div>

        <button
          v-if="alert.actionLabel"
          type="button"
          class="min-h-[44px] shrink-0 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 sm:text-sm"
          @click="handleAction(alert)"
        >
          {{ alert.actionLabel }}
        </button>
      </article>
    </div>
  </section>
</template>
