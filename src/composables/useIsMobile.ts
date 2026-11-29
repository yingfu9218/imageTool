import { onMounted, onUnmounted, ref, type Ref } from 'vue'

const MOBILE_MEDIA_QUERY = '(max-width: 768px)'

export function useIsMobile(): Ref<boolean> {
  const isMobile = ref(
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(MOBILE_MEDIA_QUERY).matches
      : false,
  )

  let mql: MediaQueryList | null = null

  function handleChange(event: MediaQueryListEvent): void {
    isMobile.value = event.matches
  }

  onMounted(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }
    mql = window.matchMedia(MOBILE_MEDIA_QUERY)
    isMobile.value = mql.matches
    mql.addEventListener('change', handleChange)
  })

  onUnmounted(() => {
    if (mql) {
      mql.removeEventListener('change', handleChange)
      mql = null
    }
  })

  return isMobile
}
