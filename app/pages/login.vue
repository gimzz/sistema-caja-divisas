<script setup lang="ts">
definePageMeta({
  layout: false,
})

const supabase = useSupabaseClient()
const user = useSupabaseUser()
const { isDark, initTheme, toggleTheme } = useTheme()

const email = ref('')
const password = ref('')
const isLoading = ref(false)
const errorMessage = ref<string | null>(null)

onMounted(() => {
  initTheme()
})

watchEffect(() => {
  if (user.value) {
    navigateTo('/')
  }
})

async function handleLogin() {
  errorMessage.value = null
  isLoading.value = true

  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.value.trim(),
      password: password.value,
    })

    if (error) {
      errorMessage.value =
        error.message === 'Invalid login credentials'
          ? 'Correo o contraseña incorrectos.'
          : error.message
      return
    }

    await navigateTo('/')
  } catch {
    errorMessage.value = 'Error inesperado al intentar iniciar sesión.'
  } finally {
    isLoading.value = false
  }
}
</script>

<template>
  <div
    class="relative flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10 transition-colors dark:bg-slate-950"
  >
    <button
      type="button"
      class="absolute right-4 top-[calc(1rem+env(safe-area-inset-top))] flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-amber-300"
      :aria-label="isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'"
      @click="toggleTheme"
    >
      <svg v-if="isDark" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
      </svg>
      <svg v-else class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
      </svg>
    </button>

    <div
      class="w-full max-w-md space-y-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:p-8"
    >
      <div class="text-center">
        <div
          class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-2xl font-extrabold text-white shadow-md dark:bg-emerald-500 dark:text-slate-950"
        >
          $
        </div>
        <h1 class="mt-4 text-2xl font-extrabold text-slate-900 dark:text-white">
          Control de Caja y Divisas
        </h1>
        <p class="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Acceso privado para gestión de caja, banco Bs.D y trazabilidad de billetes.
        </p>
      </div>

      <form class="space-y-4" @submit.prevent="handleLogin">
        <div>
          <label for="email" class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Correo electrónico
          </label>
          <input
            id="email"
            v-model="email"
            type="email"
            required
            autocomplete="email"
            placeholder="administrador@tucomercio.com"
            class="field-input"
          >
        </div>

        <div>
          <label for="password" class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Contraseña
          </label>
          <input
            id="password"
            v-model="password"
            type="password"
            required
            autocomplete="current-password"
            placeholder="••••••••"
            class="field-input"
          >
        </div>

        <p
          v-if="errorMessage"
          class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
        >
          {{ errorMessage }}
        </p>

        <button
          type="submit"
          class="btn-primary w-full py-4 text-base"
          :disabled="isLoading"
        >
          {{ isLoading ? 'Ingresando...' : 'Iniciar sesión' }}
        </button>
      </form>
    </div>
  </div>
</template>
