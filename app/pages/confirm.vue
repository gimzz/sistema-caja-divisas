<script setup lang="ts">
const user = useSupabaseUser()

watch(
  user,
  () => {
    if (user.value) {
      navigateTo('/')
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="flex min-h-[60vh] items-center justify-center">
    <p class="text-sm font-medium text-slate-500 dark:text-slate-400">Verificando sesión...</p>
  </div>
</template>
