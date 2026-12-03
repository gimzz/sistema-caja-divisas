const ONBOARDING_STORAGE_KEY = 'caja_divisas_onboarding_dismissed_v1'

export function useOnboarding() {
  const isOpen = useState<boolean>('onboarding-tutorial-open', () => false)
  const hasInitialized = useState<boolean>('onboarding-tutorial-initialized', () => false)

  const checkFirstVisit = () => {
    if (!import.meta.client || hasInitialized.value) return
    hasInitialized.value = true
    try {
      const dismissed = localStorage.getItem(ONBOARDING_STORAGE_KEY)
      if (!dismissed) {
        isOpen.value = true
      }
    } catch {
      // Ignore storage access errors
    }
  }

  const openTutorial = () => {
    isOpen.value = true
  }

  const closeTutorial = (dontShowAgain = true) => {
    isOpen.value = false
    if (import.meta.client && dontShowAgain) {
      try {
        localStorage.setItem(ONBOARDING_STORAGE_KEY, '1')
      } catch {
        // Ignore storage access errors
      }
    }
  }

  return {
    isOpen,
    checkFirstVisit,
    openTutorial,
    closeTutorial,
  }
}
