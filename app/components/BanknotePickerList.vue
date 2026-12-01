<script setup lang="ts">
import type { BanknoteSearchResultDto } from '~/types/database'

const props = withDefaults(
  defineProps<{
    modelValue: string[]
    availableBanknotes: BanknoteSearchResultDto[]
    title?: string
    subtitle?: string
  }>(),
  {
    title: 'Seleccionar Billetes Físicos en Caja (Marcar como Entregados)',
    subtitle: 'Toca los billetes específicos que salen de tu caja para mantener el desglose sincronizado.',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string[]]
  'update:selectedTotal': [value: number]
}>()

const { formatUsd } = useFormatters()
const filterQuery = ref('')

const filteredNotes = computed(() => {
  const q = filterQuery.value.trim().toUpperCase()
  if (!q) return props.availableBanknotes
  return props.availableBanknotes.filter(
    (b) =>
      b.serialNumber.includes(q) ||
      String(b.denomination) === q ||
      b.customer.fullName.toUpperCase().includes(q),
  )
})

const selectedSet = computed(() => new Set(props.modelValue))

const selectedTotalUsd = computed(() =>
  props.availableBanknotes
    .filter((b) => selectedSet.value.has(b.id))
    .reduce((acc, item) => acc + item.denomination, 0),
)

watch(
  selectedTotalUsd,
  (total) => {
    emit('update:selectedTotal', total)
  },
  { immediate: true },
)

function toggleNote(id: string) {
  const next = new Set(props.modelValue)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  emit('update:modelValue', Array.from(next))
}

function clearSelection() {
  emit('update:modelValue', [])
}
</script>

<template>
  <div
    class="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-900/60 sm:p-4"
  >
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <h3 class="text-sm font-bold text-slate-900 dark:text-white sm:text-base">{{ title }}</h3>
        <p class="text-xs text-slate-500 dark:text-slate-400">{{ subtitle }}</p>
      </div>
      <div class="text-right">
        <p class="text-xs text-slate-500 dark:text-slate-400">Seleccionados</p>
        <p class="text-base font-extrabold text-amber-700 dark:text-amber-400">
          {{ formatUsd(selectedTotalUsd) }}
          <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
            ({{ modelValue.length }})
          </span>
        </p>
      </div>
    </div>

    <div v-if="availableBanknotes.length === 0" class="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
      No hay billetes serializados con estado En Caja actualmente.
    </div>

    <template v-else>
      <div class="flex gap-2">
        <input
          v-model="filterQuery"
          type="text"
          placeholder="Filtrar por serial, denominación (ej: 20) o cliente..."
          class="field-input py-2 text-sm"
        >
        <button
          v-if="modelValue.length > 0"
          type="button"
          class="btn-secondary shrink-0 px-3 py-2 text-xs"
          @click="clearSelection"
        >
          Limpiar
        </button>
      </div>

      <div class="max-h-60 space-y-1.5 overflow-y-auto pr-1">
        <button
          v-for="note in filteredNotes"
          :key="note.id"
          type="button"
          class="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition"
          :class="
            selectedSet.has(note.id)
              ? 'border-amber-500 bg-amber-50 dark:border-amber-400 dark:bg-amber-500/20'
              : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:hover:border-slate-600'
          "
          @click="toggleNote(note.id)"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <span
              class="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold"
              :class="
                selectedSet.has(note.id)
                  ? 'border-amber-600 bg-amber-600 text-white dark:border-amber-400 dark:bg-amber-400 dark:text-slate-950'
                  : 'border-slate-300 dark:border-slate-600'
              "
            >
              {{ selectedSet.has(note.id) ? '✓' : '' }}
            </span>
            <span
              class="inline-flex min-w-[46px] shrink-0 items-center justify-center rounded-lg bg-emerald-50 px-2 py-0.5 text-xs font-extrabold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
            >
              ${{ note.denomination }}
            </span>
            <div class="min-w-0">
              <p class="truncate font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                {{ note.serialNumber }}
              </p>
              <p class="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {{ note.customer.fullName }}
              </p>
            </div>
          </div>

          <span class="shrink-0 text-xs font-bold text-slate-500 dark:text-slate-300">
            {{ selectedSet.has(note.id) ? 'Sale' : 'En Caja' }}
          </span>
        </button>
      </div>
    </template>
  </div>
</template>
