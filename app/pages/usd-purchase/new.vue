<script setup lang="ts">
const route = useRoute()

await navigateTo(
  {
    path: '/transfers/new',
    query: {
      direction: 'VES_TO_USD',
      ...route.query,
    },
  },
  { replace: true },
)
</script>

<template>
  <div class="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
    Redirigiendo a Transferencias...
  </div>
</template>
