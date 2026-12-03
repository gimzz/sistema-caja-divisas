<script setup lang="ts">
import type {
  BanknoteSearchResultDto,
  BanknoteStatus,
  CustomerDirectoryItemDto,
} from '~/types/database'

const { formatUsd, formatVes, formatDateTime, transactionTypeLabel } = useFormatters()
const { dataVersion } = useOperationModals()

const searchQuery = ref('')
const statusFilter = ref<'ALL' | BanknoteStatus>('ALL')
const filterFrom = ref('')
const filterTo = ref('')
const updatingId = ref<string | null>(null)
const actionError = ref<string | null>(null)

const editingBanknote = ref<BanknoteSearchResultDto | null>(null)
const deletingBanknote = ref<BanknoteSearchResultDto | null>(null)
const isDeleting = ref(false)
const deleteError = ref<string | null>(null)

const debouncedQuery = ref('')
let debounceTimer: ReturnType<typeof setTimeout> | null = null

watch(searchQuery, (value) => {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debouncedQuery.value = value.trim().toUpperCase()
  }, 220)
})

const [{ data, pending, error: fetchError, refresh }, { data: customersData, refresh: refreshCustomers }] = await Promise.all([
  useFetch<{ items: BanknoteSearchResultDto[]; total: number }>('/api/banknotes/search', {
    query: computed(() => ({
      q: debouncedQuery.value || undefined,
      status: statusFilter.value === 'ALL' ? undefined : statusFilter.value,
      from: filterFrom.value || undefined,
      to: filterTo.value || undefined,
    })),
  }),
  useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
])

watch(dataVersion, () => {
  refresh()
  refreshCustomers()
})

const fetchErrorMessage = computed(() => {
  if (!fetchError.value) return ''
  const errData = fetchError.value.data as { message?: string } | undefined
  return errData?.message || fetchError.value.message
})

function handleSearchInput(event: Event) {
  const input = event.target as HTMLInputElement
  searchQuery.value = input.value.toUpperCase()
}

async function updateStatus(banknoteId: string, nextStatus: BanknoteStatus) {
  actionError.value = null
  updatingId.value = banknoteId

  try {
    await $fetch(`/api/banknotes/${banknoteId}/status`, {
      method: 'PATCH',
      body: { status: nextStatus },
    })
    await refresh()
  } catch (err: unknown) {
    actionError.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo actualizar el estado del billete.'
  } finally {
    updatingId.value = null
  }
}

async function confirmDeleteBanknote() {
  if (!deletingBanknote.value) return
  isDeleting.value = true
  deleteError.value = null

  try {
    await $fetch(`/api/banknotes/${deletingBanknote.value.id}`, {
      method: 'DELETE',
    })
    deletingBanknote.value = null
    await refresh()
  } catch (err: unknown) {
    deleteError.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'No se pudo eliminar el billete.'
  } finally {
    isDeleting.value = false
  }
}

const filterOptions: Array<{ value: 'ALL' | BanknoteStatus; label: string }> = [
  { value: 'ALL', label: 'Todos' },
  { value: 'IN_HAND', label: 'En Caja' },
  { value: 'SPENT', label: 'Entregados' },
  { value: 'COUNTERFEIT', label: 'Falsos' },
]
</script>

<template>
  <div class="space-y-5">
    <div>
      <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">
        Seriales de Billetes ($)
      </h1>
      <p class="text-sm text-slate-500 dark:text-slate-400">
        Si el billete salió falso, aquí ves al instante quién te lo dio, de cuánto es y cuándo entró a tu caja.
      </p>
    </div>

    <ModuleHelpBanner
      storage-key="seriales"
      title="¿Para qué sirve Seriales?"
      summary="Es tu escudo contra billetes falsos: aquí están todos los billetes en dólares ($) guardados en tu caja o ya entregados."
      :tips="[
        'Escribe el serial completo o solo los últimos números/letras para ubicar el billete en segundos.',
        'Puedes marcar un billete como Falso, Entregado o En Caja, y editar o borrar si anotaste mal un serial.',
      ]"
    />

    <!-- Search box, date range & status filters -->
    <section class="card space-y-4">
      <div class="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div class="lg:col-span-6">
          <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Buscar por número de serial
          </label>
          <input
            :value="searchQuery"
            type="text"
            maxlength="30"
            autocomplete="off"
            autocapitalize="characters"
            placeholder="Serial completo o parcial (ej: 45678A)"
            class="field-input font-mono text-base font-bold uppercase tracking-wider"
            @input="handleSearchInput"
          >
        </div>

        <div class="lg:col-span-3">
          <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Desde fecha
          </label>
          <input v-model="filterFrom" type="date" class="field-input py-2.5 text-sm">
        </div>

        <div class="lg:col-span-3">
          <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Hasta fecha
          </label>
          <input v-model="filterTo" type="date" class="field-input py-2.5 text-sm">
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="opt in filterOptions"
          :key="opt.value"
          type="button"
          class="rounded-xl px-3.5 py-2 text-xs font-bold transition"
          :class="
            statusFilter === opt.value
              ? 'bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
          "
          @click="statusFilter = opt.value"
        >
          {{ opt.label }}
        </button>

        <button
          v-if="searchQuery || filterFrom || filterTo || statusFilter !== 'ALL'"
          type="button"
          class="text-xs font-bold text-emerald-700 hover:underline dark:text-emerald-400"
          @click="searchQuery = ''; debouncedQuery = ''; filterFrom = ''; filterTo = ''; statusFilter = 'ALL'"
        >
          Limpiar filtros
        </button>

        <span class="ml-auto text-xs font-medium text-slate-500 dark:text-slate-400">
          {{ pending ? 'Buscando...' : `${data?.total ?? 0} resultado(s)` }}
        </span>
      </div>

      <p
        v-if="actionError"
        class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
      >
        {{ actionError }}
      </p>
    </section>

    <!-- Error state -->
    <div
      v-if="fetchError"
      class="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200"
    >
      <p class="font-bold">Error al consultar los billetes.</p>
      <p class="mt-1">{{ fetchErrorMessage }}</p>
      <button type="button" class="btn-secondary mt-3 text-xs" @click="refresh()">
        Reintentar
      </button>
    </div>

    <!-- Empty state -->
    <div
      v-else-if="!pending && (!data || data.items.length === 0)"
      class="card py-10 text-center text-sm text-slate-500 dark:text-slate-400"
    >
      No se encontraron billetes con los criterios de búsqueda actuales.
    </div>

    <!-- Results list -->
    <template v-else-if="data && data.items.length > 0">
      <!-- Mobile cards -->
      <div class="space-y-3 md:hidden">
        <article
          v-for="note in data.items"
          :key="note.id"
          class="card space-y-3"
          :class="note.status === 'COUNTERFEIT' ? 'border-rose-300 bg-rose-50/40 dark:border-rose-500/50 dark:bg-rose-950/30' : ''"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="break-all font-mono text-lg font-extrabold tracking-wider text-slate-900 dark:text-white">
                {{ note.serialNumber }}
              </p>
              <p class="text-xs text-slate-500 dark:text-slate-400">
                Recibido: {{ formatDateTime(note.receivedAt) }}
              </p>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <span class="rounded-lg bg-emerald-100 px-2.5 py-1 text-sm font-extrabold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                ${{ note.denomination }}
              </span>
              <StatusBadge :status="note.status" />
            </div>
          </div>

          <div class="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/70">
            <p class="font-bold text-slate-900 dark:text-white">
              Entregado por: {{ note.customer.fullName }}
            </p>
            <p v-if="note.customer.phone" class="text-xs text-slate-600 dark:text-slate-300">
              Tel: {{ note.customer.phone }}
            </p>
            <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Operación: {{ transactionTypeLabel(note.transaction.transactionType) }}
              <span v-if="note.transaction.amountUsd > 0">({{ formatUsd(note.transaction.amountUsd) }})</span>
              <span v-if="note.transaction.amountVes > 0">+ {{ formatVes(note.transaction.amountVes) }}</span>
            </p>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              class="btn-secondary min-h-[40px] py-2 text-xs"
              @click="editingBanknote = note"
            >
              Editar Billete
            </button>
            <button
              type="button"
              class="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:bg-rose-500/20 dark:text-rose-300"
              @click="deletingBanknote = note; deleteError = null"
            >
              Eliminar
            </button>
            <button
              v-if="note.status !== 'SPENT'"
              type="button"
              class="btn-secondary min-h-[40px] py-2 text-xs"
              :disabled="updatingId === note.id"
              @click="updateStatus(note.id, 'SPENT')"
            >
              Marcar Entregado
            </button>
            <button
              v-if="note.status !== 'IN_HAND'"
              type="button"
              class="btn-secondary min-h-[40px] py-2 text-xs"
              :disabled="updatingId === note.id"
              @click="updateStatus(note.id, 'IN_HAND')"
            >
              Volver a Caja
            </button>
            <button
              v-if="note.status !== 'COUNTERFEIT'"
              type="button"
              class="btn-danger col-span-2 min-h-[40px] py-2 text-xs"
              :disabled="updatingId === note.id"
              @click="updateStatus(note.id, 'COUNTERFEIT')"
            >
              Marcar como Falso
            </button>
          </div>
        </article>
      </div>

      <!-- Desktop table -->
      <div class="card hidden overflow-x-auto p-0 md:block">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
            <tr>
              <th class="px-4 py-3.5">Serial</th>
              <th class="px-4 py-3.5">Valor</th>
              <th class="px-4 py-3.5">Cliente / Origen</th>
              <th class="px-4 py-3.5">Operación y Fecha</th>
              <th class="px-4 py-3.5">Estado</th>
              <th class="px-4 py-3.5 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
            <tr
              v-for="note in data.items"
              :key="note.id"
              :class="
                note.status === 'COUNTERFEIT'
                  ? 'bg-rose-50/60 dark:bg-rose-950/30'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
              "
            >
              <td class="px-4 py-3.5 font-mono text-base font-extrabold tracking-wider text-slate-900 dark:text-white">
                {{ note.serialNumber }}
              </td>
              <td class="px-4 py-3.5 font-extrabold text-emerald-700 dark:text-emerald-400">
                ${{ note.denomination }}
              </td>
              <td class="px-4 py-3.5">
                <p class="font-bold text-slate-900 dark:text-slate-100">{{ note.customer.fullName }}</p>
                <p v-if="note.customer.phone" class="text-xs text-slate-500 dark:text-slate-400">
                  {{ note.customer.phone }}
                </p>
              </td>
              <td class="px-4 py-3.5">
                <p class="font-medium text-slate-800 dark:text-slate-200">
                  {{ transactionTypeLabel(note.transaction.transactionType) }} —
                  {{ formatUsd(note.transaction.amountUsd) }}
                  <span v-if="note.transaction.amountVes > 0" class="text-xs text-slate-500 dark:text-slate-400">
                    / {{ formatVes(note.transaction.amountVes) }}
                  </span>
                </p>
                <p class="text-xs text-slate-400 dark:text-slate-500">{{ formatDateTime(note.receivedAt) }}</p>
              </td>
              <td class="px-4 py-3.5">
                <StatusBadge :status="note.status" />
              </td>
              <td class="px-4 py-3.5 text-right">
                <div class="inline-flex flex-wrap justify-end gap-1.5">
                  <button
                    type="button"
                    class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    @click="editingBanknote = note"
                  >
                    Editar
                  </button>
                  <button
                    v-if="note.status !== 'SPENT'"
                    type="button"
                    class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    :disabled="updatingId === note.id"
                    @click="updateStatus(note.id, 'SPENT')"
                  >
                    Entregado
                  </button>
                  <button
                    v-if="note.status !== 'IN_HAND'"
                    type="button"
                    class="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-300"
                    :disabled="updatingId === note.id"
                    @click="updateStatus(note.id, 'IN_HAND')"
                  >
                    En Caja
                  </button>
                  <button
                    v-if="note.status !== 'COUNTERFEIT'"
                    type="button"
                    class="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 dark:bg-rose-500"
                    :disabled="updatingId === note.id"
                    @click="updateStatus(note.id, 'COUNTERFEIT')"
                  >
                    Falso
                  </button>
                  <button
                    type="button"
                    class="rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:bg-rose-500/20 dark:text-rose-300"
                    @click="deletingBanknote = note; deleteError = null"
                  >
                    Eliminar
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <!-- Edit & Delete Banknote Modals -->
    <EditBanknoteModal
      :open="Boolean(editingBanknote)"
      :banknote="editingBanknote"
      :customers="customersData?.items ?? []"
      @close="editingBanknote = null"
      @saved="refresh()"
    />

    <ConfirmDeleteModal
      :open="Boolean(deletingBanknote)"
      title="Eliminar billete"
      :message="
        deletingBanknote
          ? `¿Seguro que deseas eliminar el billete $${deletingBanknote.denomination} con serial ${deletingBanknote.serialNumber}? El efectivo en caja y la transacción asociada se recalcularán automáticamente.`
          : ''
      "
      :is-deleting="isDeleting"
      :error-message="deleteError"
      @cancel="deletingBanknote = null; deleteError = null"
      @confirm="confirmDeleteBanknote"
    />
  </div>
</template>
