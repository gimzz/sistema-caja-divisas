export function useTheme() {
  const isDark = useState<boolean>('app-theme-dark', () => false)

  const applyTheme = (dark: boolean) => {
    isDark.value = dark
    if (import.meta.client) {
      document.documentElement.classList.toggle('dark', dark)
      try {
        localStorage.setItem('theme', dark ? 'dark' : 'light')
      } catch {
        // Ignore storage restrictions
      }
    }
  }

  const initTheme = () => {
    if (!import.meta.client) return
    try {
      const saved = localStorage.getItem('theme')
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      const dark = saved === 'dark' || (!saved && prefersDark)
      isDark.value = dark
      document.documentElement.classList.toggle('dark', dark)
    } catch {
      isDark.value = document.documentElement.classList.contains('dark')
    }
  }

  const toggleTheme = () => {
    applyTheme(!isDark.value)
  }

  return {
    isDark,
    initTheme,
    toggleTheme,
    applyTheme,
  }
}
