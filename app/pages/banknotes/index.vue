<script setup lang="ts">
import type { BanknoteSearchResultDto, BanknoteStatus } from '~/types/database'

const { formatUsd, formatVes, formatDateTime, transactionTypeLabel } = useFormatters()

const searchQuery = ref('')
const statusFilter = ref<'ALL' | BanknoteStatus>('ALL')
const updatingId = ref<string | null>(null)
const actionError = ref<string | null>(null)

const debouncedQuery = ref('')
let debounceTimer: ReturnType<typeof setTimeout> | null = null

watch(searchQuery, (value) => {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debouncedQuery.value = value.trim().toUpperCase()
  }, 220)
})

const { data, pending, refresh } = await useFetch<{
  items: BanknoteSearchResultDto[]
  total: number
}>('/api/banknotes/search', {
  query: computed(() => ({
    q: debouncedQuery.value || undefined,
    status: statusFilter.value === 'ALL' ? undefined : statusFilter.value,
  })),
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
        Buscador Anti-Falsificación
      </h1>
      <p class="text-sm text-slate-500 dark:text-slate-400">
        Busca cualquier serial (exacto o parcial) para ver qué cliente entregó el billete y cambiar su estado.
      </p>
    </div>

    <!-- Search box & filters -->
    <section class="card space-y-4">
      <div>
        <label class="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Buscar por número de serial
        </label>
        <div class="flex flex-col gap-2 sm:flex-row">
          <input
            :value="searchQuery"
            type="text"
            maxlength="30"
            autocomplete="off"
            autocapitalize="characters"
            placeholder="Serial completo o parcial (ej: 45678A)"
            class="field-input font-mono text-base font-bold uppercase tracking-wider sm:text-lg"
            @input="handleSearchInput"
          >
          <button
            v-if="searchQuery"
            type="button"
            class="btn-secondary shrink-0"
            @click="searchQuery = ''; debouncedQuery = ''"
          >
            Limpiar
          </button>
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

    <!-- Empty state -->
    <div
      v-if="!pending && (!data || data.items.length === 0)"
      class="card py-10 text-center text-sm text-slate-500 dark:text-slate-400"
    >
      No se encontraron billetes con los criterios de búsqueda actuales.
    </div>

    <!-- Results list (responsive cards on mobile, table on desktop) -->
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
              <span v-if="note.transaction.amountUsd > 0">
                ({{ formatUsd(note.transaction.amountUsd) }})
              </span>
              <span v-if="note.transaction.amountVes > 0">
                + {{ formatVes(note.transaction.amountVes) }}
              </span>
            </p>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <button
              v-if="note.status !== 'SPENT'"
              type="button"
              class="btn-secondary py-2.5 text-xs"
              :disabled="updatingId === note.id"
              @click="updateStatus(note.id, 'SPENT')"
            >
              Marcar Entregado
            </button>
            <button
              v-if="note.status !== 'IN_HAND'"
              type="button"
              class="btn-secondary py-2.5 text-xs"
              :disabled="updatingId === note.id"
              @click="updateStatus(note.id, 'IN_HAND')"
            >
              Volver a Caja
            </button>
            <button
              v-if="note.status !== 'COUNTERFEIT'"
              type="button"
              class="btn-danger py-2.5 text-xs"
              :disabled="updatingId === note.id"
              @click="updateStatus(note.id, 'COUNTERFEIT')"
            >
              Marcar Falso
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
                <div class="inline-flex gap-1.5">
                  <button
                    v-if="note.status !== 'SPENT'"
                    type="button"
                    class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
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
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>
