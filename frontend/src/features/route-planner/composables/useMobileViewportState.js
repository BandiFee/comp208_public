import { ref } from 'vue'

const DEFAULT_BREAKPOINT_QUERY = '(max-width: 768px)'

export const getVisualViewportHeight = () => {
  if (typeof window === 'undefined') return 0

  const visualViewportHeight = Number(window.visualViewport?.height)
  if (Number.isFinite(visualViewportHeight) && visualViewportHeight > 0) {
    return Math.round(visualViewportHeight)
  }

  const innerHeight = Number(window.innerHeight)
  if (Number.isFinite(innerHeight) && innerHeight > 0) {
    return Math.round(innerHeight)
  }

  return 0
}

export const useMobileViewportState = (options = {}) => {
  const breakpointQuery = String(options.breakpointQuery || DEFAULT_BREAKPOINT_QUERY)
  const isMobileViewport = ref(false)
  const viewportHeight = ref(0)

  const syncViewport = () => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      isMobileViewport.value = false
      viewportHeight.value = 0
      return
    }

    viewportHeight.value = getVisualViewportHeight()
    isMobileViewport.value = window.matchMedia(breakpointQuery).matches
  }

  const start = () => {
    if (typeof window === 'undefined') return
    syncViewport()
    window.addEventListener('resize', syncViewport)
    window.visualViewport?.addEventListener('resize', syncViewport)
  }

  const stop = () => {
    if (typeof window === 'undefined') return
    window.removeEventListener('resize', syncViewport)
    window.visualViewport?.removeEventListener('resize', syncViewport)
  }

  return {
    isMobileViewport,
    viewportHeight,
    syncViewport,
    start,
    stop
  }
}
