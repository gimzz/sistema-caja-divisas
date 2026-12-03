<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

const supabase = useSupabaseClient()
const user = useSupabaseUser()
const route = useRoute()
const { isDark, initTheme, toggleTheme } = useTheme()
const { checkFirstVisit, openTutorial } = useOnboarding()
const { toastMessage } = useOperationModals()

type NavIcon = 'home' | 'plus' | 'out' | 'swap' | 'credit' | 'list' | 'calendar' | 'search' | 'users'

type NavItem = {
  id: string
  to: string
  label: string
  shortLabel: string
  icon: NavIcon
  inDesktopNav: boolean
  inBottomNav: boolean
}

// Clear 8-module navigation order (+ Clientes in menu drawer)
const allNavItems: NavItem[] = [
  { id: 'home', to: '/', label: 'Resumen', shortLabel: 'Inicio', icon: 'home', inDesktopNav: true, inBottomNav: true },
  { id: 'income', to: '/sales/new', label: 'Ingresos', shortLabel: 'Ingresos', icon: 'plus', inDesktopNav: true, inBottomNav: true },
  { id: 'expense', to: '/cash-out/new', label: 'Egresos', shortLabel: 'Egresos', icon: 'out', inDesktopNav: true, inBottomNav: true },
  { id: 'transfer', to: '/transfers/new', label: 'Transferencias', shortLabel: 'Transferir', icon: 'swap', inDesktopNav: true, inBottomNav: true },
  { id: 'credits', to: '/credits', label: 'Fiados', shortLabel: 'Fiados', icon: 'credit', inDesktopNav: true, inBottomNav: true },
  { id: 'movements', to: '/movements', label: 'Movimientos', shortLabel: 'Movim.', icon: 'list', inDesktopNav: true, inBottomNav: true },
  { id: 'calendar', to: '/calendar', label: 'Calendario', shortLabel: 'Agenda', icon: 'calendar', inDesktopNav: true, inBottomNav: false },
  { id: 'banknotes', to: '/banknotes', label: 'Seriales', shortLabel: 'Seriales', icon: 'search', inDesktopNav: true, inBottomNav: false },
  { id: 'customers', to: '/customers', label: 'Clientes', shortLabel: 'Clientes', icon: 'users', inDesktopNav: false, inBottomNav: false },
]

const desktopNavItems = allNavItems.filter((item) => item.inDesktopNav)
const bottomNavItems = allNavItems.filter((item) => item.inBottomNav)

const isSigningOut = ref(false)
const mobileMenuOpen = ref(false)

onMounted(() => {
  initTheme()
  if (user.value) {
    checkFirstVisit()
  }
})

watch(user, (currentUser) => {
  if (currentUser) {
    checkFirstVisit()
  }
})

watch(
  () => route.fullPath,
  () => {
    mobileMenuOpen.value = false
  },
)

async function handleSignOut() {
  isSigningOut.value = true
  try {
    await supabase.auth.signOut()
    await navigateTo('/login')
  } finally {
    isSigningOut.value = false
  }
}

function isNavItemActive(to: string): boolean {
  if (to === '/') return route.path === '/'
  return route.path.startsWith(to)
}
</script>

<template>
  <div
    class="min-h-screen bg-slate-50 pb-[calc(5.25rem+env(safe-area-inset-bottom))] text-slate-900 transition-colors duration-200 dark:bg-[#090d12] dark:text-slate-100 lg:pb-10"
  >
    <!-- Responsive Header -->
    <header
      class="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur dark:border-slate-800/90 dark:bg-[#0d131c]/95"
    >
      <div class="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:px-4 sm:py-3">
        <!-- Brand -->
        <NuxtLink to="/" class="flex min-w-0 items-center gap-2.5">
          <span
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-base font-extrabold text-white shadow-sm dark:bg-gradient-to-br dark:from-emerald-400 dark:to-lime-400 dark:text-slate-950 sm:h-10 sm:w-10 sm:text-lg"
          >
            $
          </span>
          <div class="min-w-0">
            <p class="truncate text-sm font-bold leading-tight text-slate-900 dark:text-white sm:text-base">
              Caja &amp; Divisas
            </p>
            <p class="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Control en $ y Bs
            </p>
          </div>
        </NuxtLink>

        <!-- Desktop Navigation (8 ordered modules) -->
        <nav v-if="user" class="hidden items-center gap-0.5 lg:flex xl:gap-1">
          <NuxtLink
            v-for="item in desktopNavItems"
            :key="item.id"
            :to="item.to"
            class="whitespace-nowrap rounded-xl px-2 py-2 text-xs font-bold transition xl:px-2.5 xl:text-sm"
            :class="
              isNavItemActive(item.to)
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
            "
          >
            {{ item.label }}
          </NuxtLink>
        </nav>

        <!-- Right Controls -->
        <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <!-- Quick 1-tap Seriales lookup on mobile -->
          <NuxtLink
            v-if="user"
            to="/banknotes"
            class="flex h-10 w-10 items-center justify-center rounded-xl border transition lg:hidden"
            :class="
              isNavItemActive('/banknotes')
                ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            "
            aria-label="Buscar serial de billete"
            title="Buscar seriales"
          >
            <svg class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.35-4.35M11 19a8 8 0 100-16 8 8 0 000 16z" />
            </svg>
          </NuxtLink>

          <button
            v-if="user"
            type="button"
            class="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-sm font-extrabold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            aria-label="Abrir guía rápida de uso"
            title="Guía rápida"
            @click="openTutorial"
          >
            ?
          </button>

          <button
            type="button"
            class="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-300 dark:hover:bg-slate-700"
            :aria-label="isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'"
            :title="isDark ? 'Modo claro' : 'Modo oscuro'"
            @click="toggleTheme"
          >
            <svg
              v-if="isDark"
              class="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
              />
            </svg>
            <svg
              v-else
              class="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
              />
            </svg>
          </button>

          <template v-if="user">
            <button
              type="button"
              class="hidden rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 lg:inline-flex"
              :disabled="isSigningOut"
              @click="handleSignOut"
            >
              {{ isSigningOut ? 'Saliendo...' : 'Salir' }}
            </button>

            <button
              type="button"
              class="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 lg:hidden"
              :aria-expanded="mobileMenuOpen"
              aria-label="Abrir menú completo"
              @click="mobileMenuOpen = !mobileMenuOpen"
            >
              <svg
                v-if="!mobileMenuOpen"
                class="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                stroke-width="2"
              >
                <path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
              <svg
                v-else
                class="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                stroke-width="2"
              >
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </template>
        </div>
      </div>

      <!-- Collapsible Mobile Drawer (All modules + Logout) -->
      <div
        v-if="user && mobileMenuOpen"
        class="border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-[#0d131c] lg:hidden"
      >
        <div class="mb-3 flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 dark:bg-[#111823]">
          <span class="min-w-0 truncate text-xs font-medium text-slate-600 dark:text-slate-300">
            {{ user.email }}
          </span>
          <button
            type="button"
            class="shrink-0 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
            :disabled="isSigningOut"
            @click="handleSignOut"
          >
            {{ isSigningOut ? 'Saliendo...' : 'Cerrar sesión' }}
          </button>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <NuxtLink
            v-for="item in allNavItems"
            :key="item.id"
            :to="item.to"
            class="flex min-h-[46px] items-center justify-center rounded-xl px-3 py-2 text-sm font-bold transition"
            :class="
              isNavItemActive(item.to)
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#111823] dark:text-slate-200 dark:hover:bg-slate-800'
            "
          >
            {{ item.label }}
          </NuxtLink>
        </div>
      </div>
    </header>

    <!-- Main content -->
    <main class="mx-auto max-w-6xl px-3 py-4 sm:px-4 sm:py-6">
      <slot />
    </main>

    <!-- Floating Success Toast -->
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="translate-y-2 opacity-0"
      enter-to-class="translate-y-0 opacity-100"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="translate-y-0 opacity-100"
      leave-to-class="translate-y-2 opacity-0"
    >
      <div
        v-if="toastMessage"
        class="pointer-events-none fixed inset-x-4 bottom-[calc(5.2rem+env(safe-area-inset-bottom))] z-50 flex justify-center lg:inset-x-auto lg:bottom-6 lg:right-6"
      >
        <div
          class="pointer-events-auto rounded-2xl border border-emerald-500/40 bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-xl shadow-emerald-950/30 dark:bg-emerald-500 dark:text-slate-950"
        >
          {{ toastMessage }}
        </div>
      </div>
    </Transition>

    <!-- iPhone / Mobile Fixed Bottom Navigation -->
    <nav
      v-if="user"
      class="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-1.5 pb-[calc(0.4rem+env(safe-area-inset-bottom))] pt-1.5 shadow-lg backdrop-blur dark:border-slate-800/90 dark:bg-[#0d131c]/95 lg:hidden"
    >
      <div class="grid grid-cols-6 gap-1">
        <NuxtLink
          v-for="item in bottomNavItems"
          :key="item.id"
          :to="item.to"
          class="flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-bold transition"
          :class="
            isNavItemActive(item.to)
              ? 'bg-emerald-500 text-slate-950 shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
          "
        >
          <svg v-if="item.icon === 'home'" class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z" />
          </svg>
          <svg v-else-if="item.icon === 'plus'" class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.4">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 5v14m-7-7h14" />
          </svg>
          <svg v-else-if="item.icon === 'out'" class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M17 8l4 4m0 0l-4 4m4-4H7m6 8H5a2 2 0 01-2-2V6a2 2 0 012-2h8" />
          </svg>
          <svg v-else-if="item.icon === 'swap'" class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
          </svg>
          <svg v-else-if="item.icon === 'credit'" class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <svg v-else class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 10h16M4 14h16M4 18h10" />
          </svg>
          <span class="truncate">{{ item.shortLabel }}</span>
        </NuxtLink>
      </div>
    </nav>

    <!-- Quick Abono modal (for paying an installment inside Fiados) + Tutorial -->
    <template v-if="user">
      <CreditPaymentModal />
      <OnboardingTutorialModal />
    </template>
  </div>
</template>
