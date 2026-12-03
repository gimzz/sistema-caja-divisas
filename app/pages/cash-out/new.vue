<script setup lang="ts">
import type { PaymentMethod } from '~/types/database'

const route = useRoute()
const { openExpenseModal } = useOperationModals()

onMounted(async () => {
  const methodParam =
    typeof route.query.method === 'string' &&
    ['USD_CASH', 'VES_BANK', 'MIXED'].includes(route.query.method)
      ? (route.query.method as PaymentMethod)
      : undefined
  const dateParam = typeof route.query.date === 'string' ? route.query.date : undefined

  await navigateTo('/', { replace: true })
  openExpenseModal({ method: methodParam, date: dateParam })
})
</script>

<template>
  <div class="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
    Abriendo Nuevo Egreso...
  </div>
</template>
