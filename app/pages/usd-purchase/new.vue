<script setup lang="ts">
import type { CurrencyCode } from '~/types/database'

const route = useRoute()
const { openTransferModal } = useOperationModals()

onMounted(async () => {
  const currencyParam: CurrencyCode | undefined =
    route.query.currency === 'EUR' ? 'EUR' : route.query.currency === 'USDT' ? 'USDT' : undefined
  const rateNum = typeof route.query.rate === 'string' ? Number(route.query.rate) : NaN
  const dateParam = typeof route.query.date === 'string' ? route.query.date : undefined

  await navigateTo('/', { replace: true })
  openTransferModal({
    direction: 'VES_TO_USD',
    currency: currencyParam,
    rate: Number.isFinite(rateNum) && rateNum > 0 ? rateNum : undefined,
    date: dateParam,
  })
})
</script>

<template>
  <div class="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
    Abriendo Transferencia...
  </div>
</template>
