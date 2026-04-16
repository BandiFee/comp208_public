import { ref } from 'vue'
import { readJsonStorage, writeJsonStorage } from '../services/storage/jsonStorage'

const normalizeCenter = (center) => {
  if (!center || typeof center !== 'object') return null
  const lat = Number(center.lat)
  const lng = Number(center.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

const normalizeZoom = (zoom) => {
  const parsed = Number(zoom)
  if (!Number.isFinite(parsed)) return null
  return Math.max(1, Math.min(22, parsed))
}

export const useRoutePlannerMapViewportState = ({
  defaultCenter = null,
  defaultZoom = null,
  storageKey = ''
} = {}) => {
  const mapCenter = ref(null)
  const mapZoom = ref(null)
  const normalizedStorageKey = String(storageKey || '').trim()

  const readPersistedState = () => {
    if (!normalizedStorageKey) return
    const parsed = readJsonStorage(normalizedStorageKey, null, {
      errorLabel: 'route planner map viewport state'
    })
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return

    const center = normalizeCenter(parsed.center)
    if (center) {
      mapCenter.value = center
    }

    const zoom = normalizeZoom(parsed.zoom)
    if (zoom !== null) {
      mapZoom.value = zoom
    }
  }

  const persistState = () => {
    if (!normalizedStorageKey) return
    writeJsonStorage(
      normalizedStorageKey,
      {
        center: mapCenter.value,
        zoom: mapZoom.value
      },
      { errorLabel: 'route planner map viewport state' }
    )
  }

  const initializeDefaults = ({ defaultCenter: nextDefaultCenter, defaultZoom: nextDefaultZoom }) => {
    if (!mapCenter.value) {
      const center = normalizeCenter(nextDefaultCenter)
      if (center) {
        mapCenter.value = center
      }
    }

    if (mapZoom.value === null) {
      const zoom = normalizeZoom(nextDefaultZoom)
      if (zoom !== null) {
        mapZoom.value = zoom
      }
    }
  }

  readPersistedState()
  initializeDefaults({ defaultCenter, defaultZoom })
  persistState()

  const setMapViewport = ({ center, zoom } = {}) => {
    let changed = false

    if (center !== undefined) {
      const normalizedCenter = normalizeCenter(center)
      if (normalizedCenter) {
        mapCenter.value = normalizedCenter
        changed = true
      }
    }

    if (zoom !== undefined) {
      const normalizedZoom = normalizeZoom(zoom)
      if (normalizedZoom !== null) {
        mapZoom.value = normalizedZoom
        changed = true
      }
    }

    if (changed) {
      persistState()
    }
  }

  return {
    mapCenter,
    mapZoom,
    setMapViewport
  }
}
