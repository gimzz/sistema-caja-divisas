<script setup lang="ts">
import type { CustomerDirectoryItemDto } from '~/types/database'

const props = withDefaults(
  defineProps<{
    customers: CustomerDirectoryItemDto[]
    customerId: string | null
    fullName: string
    phone: string
    notes: string
    entityLabel?: string
    required?: boolean
  }>(),
  {
    entityLabel: 'Cliente',
    required: false,
  },
)

const emit = defineEmits<{
  'update:customerId': [value: string | null]
  'update:fullName': [value: string]
  'update:phone': [value: string]
  'update:notes': [value: string]
}>()

const mode = ref<'existing' | 'new'>(props.customerId ? 'existing' : 'new')

function switchMode(nextMode: 'existing' | 'new') {
  mode.value = nextMode
  if (nextMode === 'new') {
    emit('update:customerId', null)
  } else {
    emit('update:fullName', '')
    emit('update:phone', '')
    emit('update:notes', '')
  }
}
</script>

<template>
  <div class="card space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-base font-bold text-slate-900 dark:text-white">
        {{ entityLabel }}
        <span v-if="required" class="text-rose-600 dark:text-rose-400">*</span>
      </h3>

      <div class="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        <button
          type="button"
          class="rounded-lg px-3 py-1.5 text-xs font-bold transition"
          :class="
            mode === 'new'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
              : 'text-slate-600 dark:text-slate-400'
          "
          @click="switchMode('new')"
        >
          Nuevo registro
        </button>
        <button
          type="button"
          class="rounded-lg px-3 py-1.5 text-xs font-bold transition"
          :class="
            mode === 'existing'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
              : 'text-slate-600 dark:text-slate-400'
          "
          @click="switchMode('existing')"
        >
          Existente ({{ customers.length }})
        </button>
      </div>
    </div>

    <div v-if="mode === 'existing'">
      <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
        Seleccionar {{ entityLabel.toLowerCase() }}
      </label>
      <select
        :value="customerId ?? ''"
        class="field-input"
        @change="emit('update:customerId', ($event.target as HTMLSelectElement).value || null)"
      >
        <option value="">-- Selecciona una opción --</option>
        <option v-for="c in customers" :key="c.id" :value="c.id">
          {{ c.fullName }} {{ c.phone ? `(${c.phone})` : '' }}
        </option>
      </select>
    </div>

    <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div class="sm:col-span-2">
        <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Nombre completo {{ required ? '*' : '(opcional)' }}
        </label>
        <input
          :value="fullName"
          type="text"
          maxlength="150"
          :placeholder="`Ej: María Pérez (${entityLabel.toLowerCase()})`"
          class="field-input"
          @input="emit('update:fullName', ($event.target as HTMLInputElement).value)"
        >
      </div>

      <div>
        <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Teléfono (opcional)
        </label>
        <input
          :value="phone"
          type="tel"
          maxlength="40"
          placeholder="Ej: 0414-1234567"
          class="field-input"
          @input="emit('update:phone', ($event.target as HTMLInputElement).value)"
        >
      </div>

      <div>
        <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Nota (opcional)
        </label>
        <input
          :value="notes"
          type="text"
          maxlength="500"
          placeholder="Referencia rápida"
          class="field-input"
          @input="emit('update:notes', ($event.target as HTMLInputElement).value)"
        >
      </div>
    </div>
  </div>
</template>
