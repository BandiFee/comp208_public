import { computed, nextTick, ref, watch } from 'vue'
import { getVisualViewportHeight } from './useMobileViewportState'

const resolveValue = (value, fallback = null) => {
  if (typeof value === 'function') {
    return value()
  }

  if (value && typeof value === 'object' && 'value' in value) {
    return value.value
  }

  return value ?? fallback
}

export const useMobileBottomSheet = (options = {}) => {
  const isEnabled = computed(() => Boolean(resolveValue(options.enabled, false)))
  const viewportHeight = ref(0)
  const sheetTop = ref(0)
  const sheetSnap = ref(String(resolveValue(options.defaultSnap, 'mid')))
  const sheetDragState = ref(null)
  const sheetTransitionEnabled = ref(true)
  const pointerSession = ref(null)
  const pointerSessionActive = computed(() => Boolean(pointerSession.value))
  const consumeNextClick = ref(false)
  let viewportRafId = null
  let pendingClickConsumeRafId = null
  let pendingClickConsumeTimeoutId = null
  const dragStartThreshold = Math.max(0, Number(resolveValue(options.dragStartThreshold, 8)) || 8)

  const emitTopChange = (value) => {
    if (typeof options.onTopChange === 'function') {
      options.onTopChange(value)
    }
  }

  const getFullTop = () => Number(resolveValue(options.fullTop, 0)) || 0
  const getPeekVisible = () => Number(resolveValue(options.peekVisible, 0)) || 0
  const getMidVisibleRatio = () => Number(resolveValue(options.midVisibleRatio, 0.5)) || 0.5
  const getDefaultSnap = () => String(resolveValue(options.defaultSnap, 'mid') || 'mid')

  const getViewportHeight = () => getVisualViewportHeight()

  const getPeekTop = (nextViewportHeight = viewportHeight.value || getViewportHeight()) =>
    Math.max(getFullTop(), nextViewportHeight - getPeekVisible())

  const getMidTop = (nextViewportHeight = viewportHeight.value || getViewportHeight()) =>
    Math.max(getFullTop(), Math.round(nextViewportHeight * (1 - getMidVisibleRatio())))

  const getSnapTop = (
    snap = sheetSnap.value || getDefaultSnap(),
    nextViewportHeight = viewportHeight.value || getViewportHeight()
  ) => {
    if (snap === 'full') return getFullTop()
    if (snap === 'peek') return getPeekTop(nextViewportHeight)
    return getMidTop(nextViewportHeight)
  }

  const clampTop = (value, nextViewportHeight = viewportHeight.value || getViewportHeight()) => {
    const numeric = Number(value)
    if (!Number.isFinite(numeric)) return getSnapTop(getDefaultSnap(), nextViewportHeight)
    return Math.min(getPeekTop(nextViewportHeight), Math.max(getFullTop(), numeric))
  }

  const setSheetTop = (value, { animate = true } = {}) => {
    if (!isEnabled.value) return
    sheetTransitionEnabled.value = animate
    sheetTop.value = clampTop(value)
    emitTopChange(sheetTop.value)
  }

  const snapTo = (snap = getDefaultSnap(), { animate = true } = {}) => {
    if (!isEnabled.value) return
    sheetSnap.value = snap
    setSheetTop(getSnapTop(snap), { animate })
  }

  const getNearestSnap = (topValue) => {
    const snapCandidates = [
      ['full', getSnapTop('full')],
      ['mid', getSnapTop('mid')],
      ['peek', getSnapTop('peek')]
    ]

    let closestSnap = getDefaultSnap()
    let closestDistance = Number.POSITIVE_INFINITY

    snapCandidates.forEach(([snap, snapTop]) => {
      const distance = Math.abs(snapTop - topValue)
      if (distance < closestDistance) {
        closestDistance = distance
        closestSnap = snap
      }
    })

    return closestSnap
  }

  const cleanupPointerListeners = () => {
    if (typeof window === 'undefined') return
    window.removeEventListener('pointermove', handlePointerMove)
    window.removeEventListener('pointerup', handlePointerUp)
    window.removeEventListener('pointercancel', handlePointerCancel)
  }

  const clearPendingClickConsumption = () => {
    consumeNextClick.value = false

    if (pendingClickConsumeRafId != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(pendingClickConsumeRafId)
    }
    pendingClickConsumeRafId = null

    if (pendingClickConsumeTimeoutId != null && typeof clearTimeout === 'function') {
      clearTimeout(pendingClickConsumeTimeoutId)
    }
    pendingClickConsumeTimeoutId = null
  }

  const armPendingClickConsumption = () => {
    clearPendingClickConsumption()
    consumeNextClick.value = true

    if (typeof requestAnimationFrame === 'function') {
      pendingClickConsumeRafId = requestAnimationFrame(() => {
        pendingClickConsumeRafId = null
        consumeNextClick.value = false
      })
      return
    }

    if (typeof setTimeout === 'function') {
      pendingClickConsumeTimeoutId = setTimeout(() => {
        pendingClickConsumeTimeoutId = null
        consumeNextClick.value = false
      }, 0)
    }
  }

  const reset = ({ emitNull = true } = {}) => {
    clearPendingClickConsumption()
    pointerSession.value = null
    sheetDragState.value = null
    sheetTransitionEnabled.value = true
    cleanupPointerListeners()
    if (emitNull) {
      emitTopChange(null)
    }
  }

  const syncViewport = ({ animate = false } = {}) => {
    if (!isEnabled.value) {
      emitTopChange(null)
      return
    }

    const nextViewportHeight = getViewportHeight()
    if (!nextViewportHeight) return

    viewportHeight.value = nextViewportHeight
    if (sheetDragState.value) {
      setSheetTop(sheetTop.value, { animate: false })
      return
    }

    snapTo(sheetSnap.value || getDefaultSnap(), { animate })
  }

  const queueViewportSync = ({ animate = false } = {}) => {
    if (typeof window === 'undefined') return
    if (viewportRafId) {
      cancelAnimationFrame(viewportRafId)
    }
    viewportRafId = requestAnimationFrame(() => {
      viewportRafId = null
      syncViewport({ animate })
    })
  }

  function handlePointerMove(event) {
    if (!isEnabled.value) return

    const session = pointerSession.value
    if (!session || event.pointerId !== session.pointerId) return

    if (!sheetDragState.value) {
      const deltaX = event.clientX - session.startX
      const deltaY = event.clientY - session.startY
      if (Math.hypot(deltaX, deltaY) < dragStartThreshold) return

      sheetDragState.value = {
        pointerId: session.pointerId,
        startY: session.startY,
        startTop: session.startTop
      }
      sheetTransitionEnabled.value = false
    }

    const dragState = sheetDragState.value
    if (!dragState || event.pointerId !== dragState.pointerId) return

    if (event.cancelable) {
      event.preventDefault()
    }

    setSheetTop(dragState.startTop + (event.clientY - dragState.startY), { animate: false })
  }

  function handlePointerUp(event) {
    const session = pointerSession.value
    if (!session || event.pointerId !== session.pointerId) return

    const dragState = sheetDragState.value
    pointerSession.value = null

    if (!dragState) {
      cleanupPointerListeners()

      const tapResult =
        typeof options.onTap === 'function'
          ? options.onTap({
              snap: sheetSnap.value || getDefaultSnap(),
              top: sheetTop.value,
              target: session.target
            })
          : null

      if (typeof tapResult === 'string' && tapResult) {
        armPendingClickConsumption()
        if (event.cancelable) {
          event.preventDefault()
        }
        snapTo(tapResult, { animate: true })
      }

      return
    }

    if (event.pointerId !== dragState.pointerId) return

    const nextSnap = getNearestSnap(sheetTop.value)
    sheetDragState.value = null
    cleanupPointerListeners()

    const releaseResult =
      typeof options.onPointerRelease === 'function'
        ? options.onPointerRelease({
            nextSnap,
            top: sheetTop.value
          })
        : null

    if (releaseResult === false) {
      return
    }

    if (typeof releaseResult === 'string' && releaseResult) {
      snapTo(releaseResult, { animate: true })
      return
    }

    snapTo(nextSnap, { animate: true })
  }

  function handlePointerCancel(event) {
    const session = pointerSession.value
    if (!session || event.pointerId !== session.pointerId) return
    const dragState = sheetDragState.value
    const nextSnap = dragState ? getNearestSnap(sheetTop.value) : null
    pointerSession.value = null
    sheetDragState.value = null
    sheetTransitionEnabled.value = true
    cleanupPointerListeners()
    if (nextSnap) {
      snapTo(nextSnap, { animate: true })
    }
  }

  const handlePointerDown = (event) => {
    if (!isEnabled.value) return
    if (event.button != null && event.button !== 0) return

    clearPendingClickConsumption()

    const target = event.target instanceof HTMLElement ? event.target : null
    const explicitSheetHandle = target?.closest('[data-sheet-handle="true"]')
    if (!explicitSheetHandle && target?.closest('button, input, textarea, a, select, [role="button"]')) {
      return
    }

    // Treat this gesture as sheet-owned from pointerdown so mobile browsers
    // do not assign tap/highlight feedback to content revealed during expand.
    if (event.cancelable) {
      event.preventDefault()
    }

    pointerSession.value = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startTop: sheetTop.value,
      target
    }
    sheetDragState.value = null

    if (typeof window !== 'undefined') {
      window.addEventListener('pointermove', handlePointerMove, { passive: false })
      window.addEventListener('pointerup', handlePointerUp)
      window.addEventListener('pointercancel', handlePointerCancel)
    }
  }

  const start = () => {
    if (typeof window === 'undefined') return
    window.addEventListener('resize', queueViewportSync)
    window.visualViewport?.addEventListener('resize', queueViewportSync)
    if (isEnabled.value) {
      queueViewportSync({ animate: false })
    }
  }

  const stop = () => {
    clearPendingClickConsumption()
    cleanupPointerListeners()

    if (viewportRafId) {
      cancelAnimationFrame(viewportRafId)
      viewportRafId = null
    }

    if (typeof window === 'undefined') return
    window.removeEventListener('resize', queueViewportSync)
    window.visualViewport?.removeEventListener('resize', queueViewportSync)
  }

  watch(
    isEnabled,
    (enabled) => {
      if (!enabled) {
        reset()
        return
      }

      sheetSnap.value = getDefaultSnap()
      nextTick(() => {
        queueViewportSync({ animate: false })
      })
    },
    { immediate: true }
  )

  return {
    viewportHeight,
    sheetTop,
    sheetSnap,
    sheetDragState,
    pointerSessionActive,
    sheetTransitionEnabled,
    getViewportHeight,
    getFullTop,
    getPeekTop,
    getMidTop,
    getSnapTop,
    clampTop,
    setSheetTop,
    snapTo,
    getNearestSnap,
    syncViewport,
    queueViewportSync,
    handlePointerDown,
    consumePendingClick: (event) => {
      if (!consumeNextClick.value) return false
      clearPendingClickConsumption()
      if (event?.cancelable) {
        event.preventDefault()
      }
      event?.stopPropagation?.()
      event?.stopImmediatePropagation?.()
      return true
    },
    cleanupPointerListeners,
    reset,
    start,
    stop
  }
}
