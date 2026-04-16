import { ref } from 'vue'

const DEFAULT_GEOLOCATION_OPTIONS = Object.freeze({
  enableHighAccuracy: true,
  timeout: 8000,
  maximumAge: 60000
})

const resolveMapElement = (mapEl) => mapEl?.value || null
const resolvePulseRing = (mapLocatePulseEl) => mapLocatePulseEl?.value || null

export const useCurrentLocationMapBridge = ({
  currentLocationRef,
  currentLocationMarkerRef,
  isLiveLocationPendingRef,
  mapEl,
  mapLocatePulseEl,
  setMapViewport,
  defaultZoom = 11,
  markerClassName = 'current-location-marker',
  markerTitle = 'Current location',
  onBeforeSetLocation,
  onAfterSetLocation,
  onGeolocationUnsupported,
  onGeolocationError
} = {}) => {
  const currentLocation = currentLocationRef || ref(null)
  const currentLocationMarkerEl = currentLocationMarkerRef || ref(null)
  const isLiveLocationPending = isLiveLocationPendingRef || ref(false)

  const setCurrentLocation = (coords, { center = true } = {}) => {
    const lat = Number(coords?.lat)
    const lng = Number(coords?.lng)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return

    const normalizedCoords = { lat, lng }
    if (typeof onBeforeSetLocation === 'function') {
      onBeforeSetLocation(normalizedCoords, { center })
    }

    currentLocation.value = normalizedCoords

    const mapElement = resolveMapElement(mapEl)
    if (!mapElement) {
      if (typeof onAfterSetLocation === 'function') {
        onAfterSetLocation(normalizedCoords, {
          center,
          markerEl: null
        })
      }
      return
    }

    if (!currentLocationMarkerEl.value) {
      const markerEl = document.createElement('gmp-advanced-marker')
      markerEl.title = markerTitle
      const dot = document.createElement('div')
      dot.className = markerClassName
      markerEl.appendChild(dot)
      mapElement.appendChild(markerEl)
      currentLocationMarkerEl.value = markerEl
    }

    currentLocationMarkerEl.value.position = normalizedCoords

    if (center) {
      mapElement.center = normalizedCoords
      const fallbackZoom = Number(typeof defaultZoom === 'function' ? defaultZoom() : defaultZoom)
      const zoom = Math.max(Number(mapElement.zoom) || fallbackZoom || 11, 14)
      mapElement.zoom = zoom
      if (typeof setMapViewport === 'function') {
        setMapViewport({ center: normalizedCoords, zoom })
      }
    }

    if (typeof onAfterSetLocation === 'function') {
      onAfterSetLocation(normalizedCoords, {
        center,
        markerEl: currentLocationMarkerEl.value
      })
    }
  }

  const clearCurrentLocationMarker = () => {
    if (!currentLocationMarkerEl.value) return

    currentLocationMarkerEl.value.remove()
    currentLocationMarkerEl.value = null
  }

  const fetchCurrentLocation = ({ center = true, geolocationOptions = DEFAULT_GEOLOCATION_OPTIONS } = {}) =>
    new Promise((resolve, reject) => {
      if (!navigator?.geolocation) {
        const error = new Error('Geolocation is not supported')
        if (typeof onGeolocationUnsupported === 'function') {
          onGeolocationUnsupported(error)
        }
        reject(error)
        return
      }

      navigator.geolocation.getCurrentPosition(
        (position) => {
          const coords = {
            lat: position.coords.latitude,
            lng: position.coords.longitude
          }

          setCurrentLocation(coords, { center })
          resolve(coords)
        },
        (error) => {
          if (typeof onGeolocationError === 'function') {
            onGeolocationError(error)
          }
          reject(error)
        },
        {
          ...DEFAULT_GEOLOCATION_OPTIONS,
          ...(geolocationOptions || {})
        }
      )
    })

  const playLocationClickEffect = () => {
    const pulseRing = resolvePulseRing(mapLocatePulseEl)
    if (!pulseRing || typeof pulseRing.animate !== 'function') return

    pulseRing.getAnimations().forEach((animation) => animation.cancel())
    pulseRing.animate(
      [
        { opacity: 0.68, transform: 'scale(0.65)' },
        { opacity: 0, transform: 'scale(1.75)' }
      ],
      {
        duration: 320,
        easing: 'cubic-bezier(0.2, 0.9, 0.2, 1)',
        fill: 'forwards'
      }
    )
  }

  const locateCurrentLocation = async ({ center = true } = {}) => {
    playLocationClickEffect()
    if (isLiveLocationPending.value) return

    isLiveLocationPending.value = true
    try {
      await fetchCurrentLocation({ center })
    } finally {
      isLiveLocationPending.value = false
    }
  }

  return {
    currentLocation,
    currentLocationMarkerEl,
    isLiveLocationPending,
    setCurrentLocation,
    clearCurrentLocationMarker,
    fetchCurrentLocation,
    playLocationClickEffect,
    locateCurrentLocation
  }
}
