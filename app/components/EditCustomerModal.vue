<script setup lang="ts">
import type { CustomerDirectoryItemDto } from '~/types/database'

const props = defineProps<{
  open: boolean
  customer: CustomerDirectoryItemDto | null
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const fullName = ref('')
const phone = ref('')
const notes = ref('')
const isSaving = ref(false)
const errorMessage = ref<string | null>(null)

watch(
  () => [props.open, props.customer] as const,
  ([isOpen, c]) => {
    if (isOpen && c) {
      fullName.value = c.fullName
      phone.value = c.phone ?? ''
      notes.value = c.notes ?? ''
      errorMessage.value = null
    }
  },
  { immediate: true },
)

async function handleSave() {
  if (!props.customer) return
  errorMessage.value = null

  if (fullName.value.trim().length < 2) {
    errorMessage.value = 'El nombre completo debe tener al menos 2 caracteres.'
    return
  }

  isSaving.value = true
  try {
    await $fetch(`/api/customers/${props.customer.id}`, {
      method: 'PATCH',
      body: {
        fullName: fullName.value.trim(),
        phone: phone.value.trim() || null,
        notes: notes.value.trim() || null,
      },
    })
    emit('saved')
    emit('close')
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo actualizar el cliente.'
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && customer"
      class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      @click.self="!isSaving && emit('close')"
    >
      <div
        class="w-full max-w-lg rounded-t-3xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl sm:p-6"
      >
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="text-xl font-extrabold text-slate-900 dark:text-white">
              Editar Cliente / Proveedor
            </h2>
            <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Actualiza los datos de contacto y referencias.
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
              Nombre completo *
            </label>
            <input v-model="fullName" type="text" required maxlength="150" class="field-input">
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Teléfono
            </label>
            <input v-model="phone" type="tel" maxlength="40" placeholder="Ej: 0414-1234567" class="field-input">
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Notas
            </label>
            <input v-model="notes" type="text" maxlength="500" placeholder="Referencia o comentario" class="field-input">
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
              {{ isSaving ? 'Guardando...' : 'Actualizar Cliente' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
