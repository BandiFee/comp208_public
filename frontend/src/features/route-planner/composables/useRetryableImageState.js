import { onBeforeUnmount, ref } from 'vue'

const DEFAULT_RETRY_DELAYS_MS = [300, 900]

const normalizeKey = (value = '') => String(value || '').trim()
const normalizeUrl = (value = '') => String(value || '').trim()

const buildIdleState = (url = '') => ({
  url,
  status: url ? 'idle' : 'failed',
  attemptCount: 0,
  version: 0
})

export function useRetryableImageState({ retryDelaysMs = DEFAULT_RETRY_DELAYS_MS } = {}) {
  const normalizedRetryDelays = (Array.isArray(retryDelaysMs) ? retryDelaysMs : DEFAULT_RETRY_DELAYS_MS)
    .map((value) => Math.max(0, Math.trunc(Number(value) || 0)))
    .filter((value) => Number.isFinite(value))
  const imageStates = ref(new Map())
  const retryTimers = new Map()

  const clearRetryTimer = (key = '') => {
    const normalizedKey = normalizeKey(key)
    if (!normalizedKey) return
    const timerId = retryTimers.get(normalizedKey)
    if (!timerId) return
    clearTimeout(timerId)
    retryTimers.delete(normalizedKey)
  }

  const setImageState = (key, nextState) => {
    const normalizedKey = normalizeKey(key)
    if (!normalizedKey || !nextState || typeof nextState !== 'object') return

    const nextMap = new Map(imageStates.value)
    nextMap.set(normalizedKey, nextState)
    imageStates.value = nextMap
  }

  const removeImageState = (key = '') => {
    const normalizedKey = normalizeKey(key)
    if (!normalizedKey || !imageStates.value.has(normalizedKey)) return

    clearRetryTimer(normalizedKey)
    const nextMap = new Map(imageStates.value)
    nextMap.delete(normalizedKey)
    imageStates.value = nextMap
  }

  const getImageState = (key = '', url = '') => {
    const normalizedKey = normalizeKey(key)
    const normalizedUrl = normalizeUrl(url)
    if (!normalizedKey) {
      return buildIdleState(normalizedUrl)
    }

    const existing = imageStates.value.get(normalizedKey)
    if (!existing) {
      return buildIdleState(normalizedUrl)
    }

    if (normalizeUrl(existing.url) !== normalizedUrl) {
      return buildIdleState(normalizedUrl)
    }

    return existing
  }

  const syncEntries = (entries = []) => {
    const normalizedEntries = (Array.isArray(entries) ? entries : [])
      .map((entry) => ({
        key: normalizeKey(entry?.key),
        url: normalizeUrl(entry?.url)
      }))
      .filter((entry) => entry.key)
    const liveKeys = new Set(normalizedEntries.map((entry) => entry.key))

    for (const key of retryTimers.keys()) {
      if (!liveKeys.has(key)) {
        clearRetryTimer(key)
      }
    }

    const nextMap = new Map()
    for (const entry of normalizedEntries) {
      const existing = imageStates.value.get(entry.key)
      if (!entry.url) {
        nextMap.set(entry.key, buildIdleState(''))
        continue
      }

      if (!existing || normalizeUrl(existing.url) !== entry.url) {
        nextMap.set(entry.key, buildIdleState(entry.url))
        continue
      }

      nextMap.set(entry.key, existing)
    }

    imageStates.value = nextMap
  }

  const markImageLoad = (key, url = '') => {
    const normalizedKey = normalizeKey(key)
    const normalizedUrl = normalizeUrl(url)
    if (!normalizedKey || !normalizedUrl) return

    clearRetryTimer(normalizedKey)
    const current = getImageState(normalizedKey, normalizedUrl)
    setImageState(normalizedKey, {
      ...current,
      url: normalizedUrl,
      status: 'loaded'
    })
  }

  const markImageError = (key, url = '') => {
    const normalizedKey = normalizeKey(key)
    const normalizedUrl = normalizeUrl(url)
    if (!normalizedKey || !normalizedUrl) return

    const current = getImageState(normalizedKey, normalizedUrl)
    if (current.status === 'failed') return

    const retryDelay = normalizedRetryDelays[current.attemptCount]
    if (retryDelay == null) {
      clearRetryTimer(normalizedKey)
      setImageState(normalizedKey, {
        ...current,
        url: normalizedUrl,
        status: 'failed'
      })
      return
    }

    clearRetryTimer(normalizedKey)
    setImageState(normalizedKey, {
      ...current,
      url: normalizedUrl,
      status: 'retrying',
      attemptCount: current.attemptCount + 1
    })

    const timerId = setTimeout(() => {
      retryTimers.delete(normalizedKey)
      const latest = getImageState(normalizedKey, normalizedUrl)
      if (normalizeUrl(latest.url) !== normalizedUrl || latest.status !== 'retrying') return

      setImageState(normalizedKey, {
        ...latest,
        status: 'loading',
        version: latest.version + 1
      })
    }, retryDelay)

    retryTimers.set(normalizedKey, timerId)
  }

  const getImageStatus = (key, url = '') => getImageState(key, url).status

  const shouldRenderImage = (key, url = '') => {
    const normalizedUrl = normalizeUrl(url)
    if (!normalizedUrl) return false
    const status = getImageStatus(key, normalizedUrl)
    return status !== 'failed' && status !== 'retrying'
  }

  const shouldShowLoading = (key, url = '') => {
    const normalizedUrl = normalizeUrl(url)
    if (!normalizedUrl) return false
    const status = getImageStatus(key, normalizedUrl)
    return status === 'idle' || status === 'loading' || status === 'retrying'
  }

  const shouldShowFallback = (key, url = '') => {
    const normalizedUrl = normalizeUrl(url)
    if (!normalizedUrl) return true
    return getImageStatus(key, normalizedUrl) === 'failed'
  }

  const getImageRenderKey = (key, url = '') => {
    const normalizedKey = normalizeKey(key)
    const normalizedUrl = normalizeUrl(url)
    const state = getImageState(normalizedKey, normalizedUrl)
    return `${normalizedKey || 'image'}::${normalizedUrl || 'empty'}::${state.version}`
  }

  onBeforeUnmount(() => {
    for (const timerId of retryTimers.values()) {
      clearTimeout(timerId)
    }
    retryTimers.clear()
  })

  return {
    getImageRenderKey,
    getImageStatus,
    markImageError,
    markImageLoad,
    shouldRenderImage,
    shouldShowFallback,
    shouldShowLoading,
    syncEntries,
    removeImageState
  }
}
