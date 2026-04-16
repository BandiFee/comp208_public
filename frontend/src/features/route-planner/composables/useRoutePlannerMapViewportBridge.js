import { computed, ref, unref, watch } from 'vue'
import { toLatLngLiteral } from '../services/placesShared.js'

const toValue = (value) => (typeof value === 'function' ? value() : unref(value))

const toFiniteNumber = (value) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export const removeGoogleMapsListener = (listener) => {
  if (!listener) return null
  if (typeof listener.remove === 'function') {
    listener.remove()
  } else if (typeof window !== 'undefined' && window.google?.maps?.event?.removeListener) {
    window.google.maps.event.removeListener(listener)
  }
  return null
}

export const useRoutePlannerMapViewportBridge = ({
  mapViewportEl,
  mapWidth,
  mapHeight,
  mapZoom,
  defaultZoom = 11,
  isLiveLocationPending,
  setMapViewport,
  resolvedCenter = null
} = {}) => {
  const mapEl = ref(null)
  const previewMarkerEl = ref(null)
  const mapLocatePulseEl = ref(null)
  let mapIdleListener = null

  const locationControlTitle = computed(() =>
    toValue(isLiveLocationPending) ? 'Locating current location...' : 'Locate current location'
  )

  const mapSizeStyle = computed(() => {
    const width = toValue(mapWidth)
    const height = toValue(mapHeight)
    return {
      '--map-width': typeof width === 'number' ? `${width}px` : width,
      '--map-height': typeof height === 'number' ? `${height}px` : height
    }
  })

  const getInitialMapZoom = () => {
    const persistedZoom = toFiniteNumber(toValue(mapZoom))
    if (persistedZoom !== null) return persistedZoom

    const fallbackZoom = toFiniteNumber(toValue(defaultZoom))
    return fallbackZoom !== null ? fallbackZoom : 11
  }

  const syncMapViewportRefs = () => {
    const viewportEl = toValue(mapViewportEl)
    mapEl.value = viewportEl?.getMapElement?.() || null
    previewMarkerEl.value = viewportEl?.getPreviewMarkerElement?.() || null
    mapLocatePulseEl.value = viewportEl?.getLocatePulseElement?.() || null
  }

  watch(
    () => toValue(mapViewportEl),
    () => {
      syncMapViewportRefs()
    },
    { flush: 'post' }
  )

  const syncSharedMapViewport = () => {
    if (!mapEl.value?.innerMap) {
      return {
        center: null,
        zoom: null
      }
    }

    const center = toLatLngLiteral(mapEl.value.innerMap.getCenter?.())
    const zoom = toFiniteNumber(mapEl.value.innerMap.getZoom?.())

    if (resolvedCenter && center) {
      resolvedCenter.value = center
    }

    if (typeof setMapViewport === 'function') {
      setMapViewport({
        center: center || undefined,
        zoom: zoom ?? undefined
      })
    }

    return {
      center,
      zoom
    }
  }

  const removeMapIdleListener = () => {
    mapIdleListener = removeGoogleMapsListener(mapIdleListener)
  }

  const attachMapIdleListener = (handler) => {
    removeMapIdleListener()
    if (!mapEl.value?.innerMap?.addListener || typeof handler !== 'function') return
    mapIdleListener = mapEl.value.innerMap.addListener('idle', handler)
  }

  const getCurrentMapZoom = () => {
    const mapZoomValue = toFiniteNumber(mapEl.value?.zoom)
    if (mapZoomValue !== null) return mapZoomValue

    const innerZoom = toFiniteNumber(mapEl.value?.innerMap?.getZoom?.())
    if (innerZoom !== null) return innerZoom

    return getInitialMapZoom()
  }

  const setMapZoom = (nextZoom) => {
    if (!mapEl.value) return

    const normalizedZoom = Number(nextZoom)
    if (!Number.isFinite(normalizedZoom)) return

    const boundedZoom = Math.max(1, Math.min(22, Math.round(normalizedZoom)))
    mapEl.value.zoom = boundedZoom
    if (typeof mapEl.value.innerMap?.setZoom === 'function') {
      mapEl.value.innerMap.setZoom(boundedZoom)
    }

    if (typeof setMapViewport === 'function') {
      setMapViewport({
        center: toLatLngLiteral(mapEl.value.innerMap?.getCenter?.()),
        zoom: boundedZoom
      })
    }
  }

  const zoomInMap = () => {
    setMapZoom(getCurrentMapZoom() + 1)
  }

  const zoomOutMap = () => {
    setMapZoom(getCurrentMapZoom() - 1)
  }

  return {
    mapEl,
    previewMarkerEl,
    mapLocatePulseEl,
    locationControlTitle,
    mapSizeStyle,
    getInitialMapZoom,
    syncMapViewportRefs,
    syncSharedMapViewport,
    removeMapIdleListener,
    attachMapIdleListener,
    getCurrentMapZoom,
    setMapZoom,
    zoomInMap,
    zoomOutMap
  }
}
