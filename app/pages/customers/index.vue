<script setup lang="ts">
import type { CustomerDirectoryItemDto } from '~/types/database'

const { formatUsd, formatDateTime, transactionTypeLabel } = useFormatters()

const searchQuery = ref('')
const debouncedQuery = ref('')
let debounceTimer: ReturnType<typeof setTimeout> | null = null

watch(searchQuery, (val) => {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debouncedQuery.value = val.trim()
  }, 250)
})

const { data, pending, refresh } = await useFetch<{ items: CustomerDirectoryItemDto[] }>(
  '/api/customers',
  {
    query: computed(() => ({
      q: debouncedQuery.value || undefined,
    })),
  },
)

const expandedCustomerId = ref<string | null>(null)
const showCreateModal = ref(false)
const newFullName = ref('')
const newPhone = ref('')
const newNotes = ref('')
const isCreating = ref(false)
const createError = ref<string | null>(null)

function toggleExpand(id: string) {
  expandedCustomerId.value = expandedCustomerId.value === id ? null : id
}

async function handleCreateCustomer() {
  createError.value = null
  if (newFullName.value.trim().length < 2) {
    createError.value = 'Ingresa el nombre completo del cliente.'
    return
  }

  isCreating.value = true
  try {
    await $fetch('/api/customers', {
      method: 'POST',
      body: {
        fullName: newFullName.value.trim(),
        phone: newPhone.value.trim() || null,
        notes: newNotes.value.trim() || null,
      },
    })
    newFullName.value = ''
    newPhone.value = ''
    newNotes.value = ''
    showCreateModal.value = false
    await refresh()
  } catch (err: unknown) {
    createError.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo crear el cliente.'
  } finally {
    isCreating.value = false
  }
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">
          Directorio de Clientes y Proveedores
        </h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Historial completo de billetes entregados por cada persona.
        </p>
      </div>
      <button
        type="button"
        class="btn-primary text-sm"
        @click="showCreateModal = !showCreateModal"
      >
        {{ showCreateModal ? 'Cancelar' : '+ Nuevo Cliente' }}
      </button>
    </div>

    <!-- Quick create customer panel -->
    <section
      v-if="showCreateModal"
      class="card space-y-3 border-emerald-200 bg-emerald-50/40 dark:border-emerald-500/30 dark:bg-emerald-500/10"
    >
      <h2 class="text-base font-bold text-slate-900 dark:text-white">
        Registrar Nuevo Cliente / Cambista
      </h2>
      <form class="grid grid-cols-1 gap-3 sm:grid-cols-2" @submit.prevent="handleCreateCustomer">
        <div class="sm:col-span-2">
          <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Nombre completo *
          </label>
          <input
            v-model="newFullName"
            type="text"
            required
            maxlength="150"
            placeholder="Ej: Carlos Mendoza"
            class="field-input"
          >
        </div>
        <div>
          <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Teléfono
          </label>
          <input
            v-model="newPhone"
            type="tel"
            maxlength="40"
            placeholder="Ej: 0424-9876543"
            class="field-input"
          >
        </div>
        <div>
          <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Notas
          </label>
          <input
            v-model="newNotes"
            type="text"
            maxlength="500"
            placeholder="Cliente frecuente / Cambista de confianza"
            class="field-input"
          >
        </div>

        <p
          v-if="createError"
          class="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 sm:col-span-2"
        >
          {{ createError }}
        </p>

        <div class="sm:col-span-2">
          <button type="submit" class="btn-primary w-full sm:w-auto" :disabled="isCreating">
            {{ isCreating ? 'Guardando...' : 'Guardar Cliente' }}
          </button>
        </div>
      </form>
    </section>

    <!-- Search -->
    <section class="card">
      <input
        v-model="searchQuery"
        type="text"
        placeholder="Buscar cliente por nombre o teléfono..."
        class="field-input"
      >
    </section>

    <!-- Directory list -->
    <div v-if="pending && !data" class="space-y-3">
      <div class="h-24 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
      <div class="h-24 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
    </div>

    <div
      v-else-if="!data || data.items.length === 0"
      class="card py-10 text-center text-sm text-slate-500 dark:text-slate-400"
    >
      No hay clientes registrados todavía.
    </div>

    <div v-else class="space-y-3">
      <article
        v-for="customer in data.items"
        :key="customer.id"
        class="card space-y-3"
        :class="customer.counterfeitCount > 0 ? 'border-rose-300 dark:border-rose-500/50' : ''"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="truncate text-lg font-extrabold text-slate-900 dark:text-white">
                {{ customer.fullName }}
              </h3>
              <span
                v-if="customer.counterfeitCount > 0"
                class="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-extrabold text-rose-800 dark:bg-rose-500/25 dark:text-rose-200"
              >
                {{ customer.counterfeitCount }} billete(s) FALSO(S)
              </span>
            </div>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              {{ customer.phone || 'Sin teléfono' }}
              <span v-if="customer.notes"> · {{ customer.notes }}</span>
            </p>
          </div>

          <div class="flex shrink-0 items-center gap-3">
            <div class="text-right">
              <p class="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                {{ formatUsd(customer.totalUsdDelivered) }}
              </p>
              <p class="text-xs text-slate-500 dark:text-slate-400">
                {{ customer.totalBanknotesDelivered }} billete(s)
              </p>
            </div>
            <button
              type="button"
              class="btn-secondary min-h-[38px] py-1.5 text-xs"
              @click="toggleExpand(customer.id)"
            >
              {{ expandedCustomerId === customer.id ? 'Ocultar' : 'Ver historial' }}
            </button>
          </div>
        </div>

        <!-- Expandable banknotes history -->
        <div
          v-if="expandedCustomerId === customer.id"
          class="border-t border-slate-100 pt-3 dark:border-slate-800"
        >
          <p
            v-if="customer.banknotes.length === 0"
            class="text-xs text-slate-400 dark:text-slate-500"
          >
            Este cliente aún no ha entregado billetes físicos en USD.
          </p>

          <div v-else class="space-y-2">
            <div
              v-for="note in customer.banknotes"
              :key="note.id"
              class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/70"
            >
              <div class="flex min-w-0 items-center gap-2.5">
                <span class="shrink-0 rounded-lg bg-emerald-100 px-2 py-0.5 text-xs font-extrabold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                  ${{ note.denomination }}
                </span>
                <span class="truncate font-mono text-sm font-bold tracking-wider text-slate-900 dark:text-slate-100">
                  {{ note.serialNumber }}
                </span>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs text-slate-500 dark:text-slate-400">
                  {{ transactionTypeLabel(note.transactionType) }} · {{ formatDateTime(note.receivedAt) }}
                </span>
                <StatusBadge :status="note.status" />
              </div>
            </div>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>
