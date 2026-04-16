import { computed, ref, watch } from 'vue'

const resolveValue = (value, fallback = false) => {
  if (typeof value === 'function') {
    return value()
  }

  if (value && typeof value === 'object' && 'value' in value) {
    return value.value
  }

  return value ?? fallback
}

export const useMobileBottomNavInset = (options = {}) => {
  const elementRef = options.elementRef || ref(null)
  const height = ref(0)
  const isEnabled = computed(() => Boolean(resolveValue(options.enabled, false)))
  let resizeObserver = null

  const syncHeight = () => {
    if (!isEnabled.value) {
      height.value = 0
      return
    }

    const element = elementRef.value
    if (!(element instanceof HTMLElement)) {
      height.value = 0
      return
    }

    height.value = Math.max(0, Math.round(element.getBoundingClientRect().height || 0))
  }

  const disconnect = () => {
    if (!resizeObserver) return
    resizeObserver.disconnect()
    resizeObserver = null
  }

  const observe = () => {
    disconnect()

    if (!isEnabled.value) {
      height.value = 0
      return
    }

    const element = elementRef.value
    if (!(element instanceof HTMLElement)) {
      height.value = 0
      return
    }

    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(() => {
        syncHeight()
      })
      resizeObserver.observe(element)
    }

    syncHeight()
  }

  const start = () => {
    observe()
  }

  const stop = () => {
    disconnect()
  }

  watch(isEnabled, (enabled) => {
    if (!enabled) {
      height.value = 0
    }
    observe()
  })

  watch(
    () => elementRef.value,
    () => {
      observe()
    }
  )

  return {
    elementRef,
    height,
    inset: computed(() => (isEnabled.value ? height.value : 0)),
    syncHeight,
    start,
    stop
  }
}
