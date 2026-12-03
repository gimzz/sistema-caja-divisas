<script setup lang="ts">
import type { CurrencyCode } from '~/types/database'
import type { TransferDirection } from '~/composables/useOperationModals'

const route = useRoute()
const { openTransferModal } = useOperationModals()

onMounted(async () => {
  const directionParam: TransferDirection | undefined =
    route.query.direction === 'USD_TO_VES'
      ? 'USD_TO_VES'
      : route.query.direction === 'VES_TO_USD'
        ? 'VES_TO_USD'
        : undefined
  const currencyParam: CurrencyCode | undefined =
    route.query.currency === 'EUR' ? 'EUR' : route.query.currency === 'USDT' ? 'USDT' : undefined
  const rateNum = typeof route.query.rate === 'string' ? Number(route.query.rate) : NaN
  const dateParam = typeof route.query.date === 'string' ? route.query.date : undefined

  await navigateTo('/', { replace: true })
  openTransferModal({
    direction: directionParam,
    currency: currencyParam,
    rate: Number.isFinite(rateNum) && rateNum > 0 ? rateNum : undefined,
    date: dateParam,
  })
})
</script>

<template>
  <div class="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
    Abriendo Nueva Transferencia...
  </div>
</template>
