<script setup lang="ts">
import { ref, watch } from 'vue'
import type {
  CategoryDto,
  CustomerDirectoryItemDto,
  ExchangeRateHistoryItemDto,
} from '~/types/database'

const { dataVersion } = useOperationModals()

const [
  { data: customersData, refresh: refreshCustomers },
  { data: ratesData, refresh: refreshRates },
  { data: categoriesData },
] = await Promise.all([
  useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
  useFetch<{ items: ExchangeRateHistoryItemDto[] }>('/api/exchange-rates'),
  useFetch<{ items: CategoryDto[] }>('/api/categories'),
])

const historyPanelRef = ref<{ refresh: () => Promise<void> } | null>(null)

async function refreshAll() {
  await Promise.all([refreshCustomers(), refreshRates(), historyPanelRef.value?.refresh()])
}

watch(dataVersion, () => {
  refreshAll()
})
</script>

<template>
  <div class="space-y-5">
    <!-- Top Header -->
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div class="min-w-0">
        <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">
          Movimientos
        </h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Aquí ves todas las operaciones hechas hasta hoy, con filtros por tipo, moneda, categoría y fechas.
        </p>
      </div>

      <div class="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
        <NuxtLink to="/sales/new" class="btn-primary min-h-[44px] px-3 text-xs sm:text-sm">
          + Ingreso
        </NuxtLink>
        <NuxtLink to="/cash-out/new" class="btn-secondary min-h-[44px] px-3 text-xs sm:text-sm">
          − Egreso
        </NuxtLink>
        <NuxtLink to="/transfers/new" class="btn-secondary min-h-[44px] px-3 text-xs sm:text-sm">
          ⇄ Cambiar
        </NuxtLink>
      </div>
    </div>

    <ModuleHelpBanner
      storage-key="movimientos"
      title="¿Cómo buscar en Movimientos?"
      summary="Aquí queda el historial completo de tus ingresos, egresos, cambios entre Bs y $ y cobros de fiados."
      :tips="[
        'Puedes combinar filtros: por ejemplo, ver solo Egresos en Bolívares de una categoría y fecha específica.',
        'Si te equivocaste en un monto o fecha, pulsa Editar o Eliminar: los saldos de caja y banco se recalculan solos.',
      ]"
    />

    <TransactionsHistoryPanel
      ref="historyPanelRef"
      title="Todos los Movimientos"
      :default-page-size="20"
      :show-calendar-link="true"
      :compact-filters-default="false"
      :customers="customersData?.items ?? []"
      :exchange-rates="ratesData?.items ?? []"
      :categories="categoriesData?.items ?? []"
      @mutated="refreshAll()"
    />
  </div>
</template>
