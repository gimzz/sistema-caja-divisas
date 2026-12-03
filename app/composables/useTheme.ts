export function useTheme() {
  const isDark = useState<boolean>('app-theme-dark', () => true)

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
      const dark = saved !== 'light'
      isDark.value = dark
      document.documentElement.classList.toggle('dark', dark)
    } catch {
      isDark.value = true
      document.documentElement.classList.add('dark')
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
