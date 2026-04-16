import { normalizePlaceId, toLatLngLiteral } from './placesShared'
import { readJsonStorage, removeStorageKey, writeJsonStorage } from './storage/jsonStorage'

export const TRIPS_GALLERY_STORAGE_KEY = 'mlm-trips-gallery-v1'
export const MAX_TRIP_PLACES = 20
const TRIPS_GALLERY_STORAGE_VERSION = 1
const TRIPS_LAST_LOCATION_STORAGE_KEY = 'mlm-trips-last-location-v1'
const TRIPS_LAST_LOCATION_STORAGE_VERSION = 1
const TRIPS_MAIN_VIEW = 'main'
const TRIPS_DETAIL_VIEW = 'detail'
const LEGACY_GLOBAL_PLANNER_KEY = 'mlm-route-state-v1'
const TRIP_PLANNER_STORAGE_PREFIX = `${LEGACY_GLOBAL_PLANNER_KEY}:trip:`
const LEGACY_SHARED_VIEWPORT_KEY = 'route-planner-map-viewport-v1'
export const EXPLORE_VIEWPORT_STORAGE_KEY = `${LEGACY_SHARED_VIEWPORT_KEY}:explore`
export const CHAT_VIEWPORT_STORAGE_KEY = `${LEGACY_SHARED_VIEWPORT_KEY}:chat`
const TRIP_VIEWPORT_STORAGE_PREFIX = `${LEGACY_SHARED_VIEWPORT_KEY}:trip:`

const normalizeStoredPlaceId = (value) => normalizePlaceId(String(value || '').trim())

const normalizeLatLngLiteral = (value) => {
  const lat = Number(value?.lat)
  const lng = Number(value?.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

const normalizeViewportZoom = (value) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return null
  return Math.max(1, Math.min(22, parsed))
}

const normalizeTrip = (item) => {
  const id = String(item?.id || '').trim()
  const name = String(item?.name || '').trim()
  if (!id || !name) return null

  return {
    id,
    name,
    details: String(item?.details || ''),
    coverUrl: String(item?.coverUrl || ''),
    coverSource: String(item?.coverSource || 'local-fallback'),
    placeId: String(item?.placeId || ''),
    destinationName: String(item?.destinationName || ''),
    destinationPlaceId: normalizeStoredPlaceId(item?.destinationPlaceId),
    destinationCenter: normalizeLatLngLiteral(item?.destinationCenter),
    createdAt: String(item?.createdAt || '')
  }
}

const normalizeTripList = (list = []) =>
  (Array.isArray(list) ? list : []).map((item) => normalizeTrip(item)).filter(Boolean)

const normalizeTripsLastLocation = (payload) => {
  if (!payload || Array.isArray(payload) || typeof payload !== 'object') return null

  const view = String(payload?.view || '').trim()
  const tripId = String(payload?.tripId || '').trim()

  if (view === TRIPS_MAIN_VIEW) {
    return {
      view: TRIPS_MAIN_VIEW,
      tripId: ''
    }
  }

  if (view === TRIPS_DETAIL_VIEW && tripId) {
    return {
      view: TRIPS_DETAIL_VIEW,
      tripId
    }
  }

  return null
}

const persistTripsLastLocation = ({ view, tripId = '' }) =>
  writeJsonStorage(
    TRIPS_LAST_LOCATION_STORAGE_KEY,
    {
      version: TRIPS_LAST_LOCATION_STORAGE_VERSION,
      view,
      tripId: String(tripId || '').trim()
    },
    { errorLabel: TRIPS_LAST_LOCATION_STORAGE_KEY }
  )

const readTripsLastLocation = () => {
  const payload = readJsonStorage(TRIPS_LAST_LOCATION_STORAGE_KEY, {}, {
    errorLabel: TRIPS_LAST_LOCATION_STORAGE_KEY
  })
  return normalizeTripsLastLocation(payload)
}

export const buildTripPlannerKey = (tripId) => {
  const normalizedTripId = String(tripId || '').trim()
  if (!normalizedTripId) return ''
  return `${TRIP_PLANNER_STORAGE_PREFIX}${normalizedTripId}`
}

export const buildTripViewportKey = (tripId) => {
  const normalizedTripId = String(tripId || '').trim()
  if (!normalizedTripId) return ''
  return `${TRIP_VIEWPORT_STORAGE_PREFIX}${normalizedTripId}`
}

export const isTripPlannerStorageKey = (storageKey) =>
  String(storageKey || '').startsWith(TRIP_PLANNER_STORAGE_PREFIX)

export const readTripsGallery = () => {
  const payload = readJsonStorage(TRIPS_GALLERY_STORAGE_KEY, {}, {
    errorLabel: TRIPS_GALLERY_STORAGE_KEY
  })
  const trips = normalizeTripList(payload?.trips)
  return trips
}

const writeTripsGallery = (trips = []) => {
  const normalizedTrips = normalizeTripList(trips)
  const persisted = writeJsonStorage(
    TRIPS_GALLERY_STORAGE_KEY,
    {
      version: TRIPS_GALLERY_STORAGE_VERSION,
      trips: normalizedTrips
    },
    { errorLabel: TRIPS_GALLERY_STORAGE_KEY }
  )
  if (!persisted) {
    return readTripsGallery()
  }
  return normalizedTrips
}

export const findTripById = (tripId) => {
  const normalizedTripId = String(tripId || '').trim()
  if (!normalizedTripId) return null
  return readTripsGallery().find((trip) => trip.id === normalizedTripId) || null
}

export const rememberTripsMainPage = () =>
  persistTripsLastLocation({
    view: TRIPS_MAIN_VIEW,
    tripId: ''
  })

export const rememberTripDetailPage = (tripId) => {
  const normalizedTripId = String(tripId || '').trim()
  if (!normalizedTripId) return false

  return persistTripsLastLocation({
    view: TRIPS_DETAIL_VIEW,
    tripId: normalizedTripId
  })
}

export const resolveTripsEntryPath = () => {
  const fallbackPath = '/trips'
  const lastLocation = readTripsLastLocation()

  if (!lastLocation) {
    rememberTripsMainPage()
    return fallbackPath
  }

  if (lastLocation.view === TRIPS_DETAIL_VIEW) {
    const targetTrip = findTripById(lastLocation.tripId)
    if (targetTrip) {
      return `/trip/${targetTrip.id}`
    }
    rememberTripsMainPage()
    return fallbackPath
  }

  return fallbackPath
}

export const appendTrip = (trip) => {
  const normalizedTrip = normalizeTrip(trip)
  if (!normalizedTrip) return readTripsGallery()

  const existingTrips = readTripsGallery().filter((item) => item.id !== normalizedTrip.id)
  const nextTrips = [normalizedTrip, ...existingTrips]
  return writeTripsGallery(nextTrips)
}

export const removeTripById = (tripId) => {
  const normalizedTripId = String(tripId || '').trim()
  if (!normalizedTripId) {
    return {
      trips: readTripsGallery(),
      removedTrip: null
    }
  }

  const currentTrips = readTripsGallery()
  const removedTrip = currentTrips.find((trip) => trip.id === normalizedTripId) || null
  const nextTrips = currentTrips.filter((trip) => trip.id !== normalizedTripId)
  const persistedTrips = writeTripsGallery(nextTrips)
  const removed =
    Boolean(removedTrip) && !persistedTrips.some((trip) => trip.id === normalizedTripId)

  return {
    trips: persistedTrips,
    removedTrip: removed ? removedTrip : null
  }
}

export const readTripPlannerState = (tripId) => {
  const plannerKey = buildTripPlannerKey(tripId)
  if (!plannerKey) return {}
  const payload = readJsonStorage(plannerKey, {}, { errorLabel: plannerKey })
  if (!payload || Array.isArray(payload) || typeof payload !== 'object') return {}
  return payload
}

const writeTripPlannerState = (tripId, state = {}) => {
  const plannerKey = buildTripPlannerKey(tripId)
  if (!plannerKey) return false
  return writeJsonStorage(plannerKey, state && typeof state === 'object' ? state : {}, {
    errorLabel: plannerKey
  })
}

export const clearTripPlannerState = (tripId) => {
  const plannerKey = buildTripPlannerKey(tripId)
  if (!plannerKey) return false
  return removeStorageKey(plannerKey, { errorLabel: 'trip planner key' })
}

const clearLegacyGlobalPlannerState = () => {
  return removeStorageKey(LEGACY_GLOBAL_PLANNER_KEY, { errorLabel: 'legacy planner key' })
}

const clearLegacySharedViewportState = () =>
  removeStorageKey(LEGACY_SHARED_VIEWPORT_KEY, { errorLabel: 'legacy shared viewport key' })

export const clearLegacyPlannerStorage = () => {
  const clearedGlobal = clearLegacyGlobalPlannerState()
  const clearedSharedViewport = clearLegacySharedViewportState()
  return clearedGlobal && clearedSharedViewport
}

export const clearTripViewportState = (tripId) => {
  const viewportKey = buildTripViewportKey(tripId)
  if (!viewportKey) return false
  return removeStorageKey(viewportKey, { errorLabel: 'trip viewport key' })
}

export const readViewportStateByKey = (storageKey) => {
  const normalizedStorageKey = String(storageKey || '').trim()
  if (!normalizedStorageKey) {
    return {
      center: null,
      zoom: null
    }
  }

  const payload = readJsonStorage(normalizedStorageKey, {}, { errorLabel: normalizedStorageKey })
  if (!payload || Array.isArray(payload) || typeof payload !== 'object') {
    return {
      center: null,
      zoom: null
    }
  }

  return {
    center: normalizeLatLngLiteral(payload.center),
    zoom: normalizeViewportZoom(payload.zoom)
  }
}

const normalizePlannerPlace = (item) => {
  const placeId = normalizePlaceId(item?.sourcePlaceId || item?.placeId || item?.id || '')
  const position = toLatLngLiteral(item?.position)
  if (!placeId || !position) return null

  return {
    id: String(item?.id || `${placeId}-${Date.now()}-${Math.trunc(Math.random() * 10000)}`),
    sourcePlaceId: placeId,
    label: String(item?.label || item?.title || 'Location'),
    address: String(item?.address || item?.location || ''),
    image: String(item?.image || '').trim(),
    position
  }
}

const normalizePlannerPlaceId = (item) =>
  normalizePlaceId(item?.sourcePlaceId || item?.placeId || item?.id || '')

const collectPlannerPlaceIds = (places = []) => {
  const normalized = []
  const seen = new Set()

  for (const item of Array.isArray(places) ? places : []) {
    const placeId = normalizePlannerPlaceId(item)
    if (!placeId || seen.has(placeId)) continue
    seen.add(placeId)
    normalized.push(placeId)
  }

  return normalized
}

export const getTripPlannerPlaceCount = (tripId) => {
  const normalizedTripId = String(tripId || '').trim()
  if (!normalizedTripId) return 0

  const state = readTripPlannerState(normalizedTripId)
  const places = Array.isArray(state?.places) ? state.places : []
  return places.filter((item) => Boolean(normalizePlannerPlaceId(item))).length
}

export const getTripsWithPlannerMeta = (trips = readTripsGallery()) =>
  (Array.isArray(trips) ? trips : [])
    .map((trip) => {
      const state = readTripPlannerState(trip?.id)
      const plannerPlaceIds = collectPlannerPlaceIds(state?.places)
      const placeCount = plannerPlaceIds.length
      return {
        ...trip,
        plannerPlaceIds,
        placeCount,
        isFull: placeCount >= MAX_TRIP_PLACES
      }
    })
    .filter(Boolean)

export const isPlaceInTripPlanner = (tripId, placeId) => {
  const normalizedTripId = String(tripId || '').trim()
  const normalizedPlaceId = normalizePlaceId(String(placeId || '').trim())
  if (!normalizedTripId || !normalizedPlaceId) return false

  const state = readTripPlannerState(normalizedTripId)
  const places = Array.isArray(state?.places) ? state.places : []
  return places.some((item) => normalizePlannerPlaceId(item) === normalizedPlaceId)
}

export const removePlaceFromTripPlanner = (tripId, placeId) => {
  const normalizedTripId = String(tripId || '').trim()
  if (!normalizedTripId) return { removed: false, reason: 'invalid-trip' }

  const normalizedPlaceId = normalizePlaceId(String(placeId || '').trim())
  if (!normalizedPlaceId) return { removed: false, reason: 'invalid-place' }

  const state = readTripPlannerState(normalizedTripId)
  const places = Array.isArray(state?.places) ? [...state.places] : []
  const nextPlaces = places.filter((item) => normalizePlannerPlaceId(item) !== normalizedPlaceId)

  if (nextPlaces.length === places.length) {
    return { removed: false, reason: 'not-found' }
  }

  const nextState = {
    ...state,
    places: nextPlaces
  }
  const persisted = writeTripPlannerState(normalizedTripId, nextState)
  if (!persisted) {
    return { removed: false, reason: 'persist-failed' }
  }
  return { removed: true }
}

export const upsertPlaceIntoTripPlanner = (tripId, placeCard) => {
  const normalizedTripId = String(tripId || '').trim()
  if (!normalizedTripId) return { added: false, reason: 'invalid-trip' }

  const normalizedPlace = normalizePlannerPlace({
    sourcePlaceId: normalizePlaceId(placeCard?.placeId || placeCard?.id || ''),
    label: String(placeCard?.title || placeCard?.label || 'Location'),
    address: String(placeCard?.location || placeCard?.address || ''),
    image: String(placeCard?.image || '').trim(),
    position: placeCard?.position,
    id: `${normalizePlaceId(placeCard?.placeId || placeCard?.id || '')}-${Date.now()}-${Math.trunc(
      Math.random() * 10000
    )}`
  })

  if (!normalizedPlace) {
    return { added: false, reason: 'invalid-place' }
  }

  const state = readTripPlannerState(normalizedTripId)
  const places = Array.isArray(state?.places) ? [...state.places] : []
  const existingIndex = places.findIndex(
    (item) => normalizePlannerPlaceId(item) === normalizedPlace.sourcePlaceId
  )

  if (existingIndex >= 0) {
    const existingPlace = places[existingIndex]
    const existingImage = String(existingPlace?.image || '').trim()
    const incomingImage = String(normalizedPlace?.image || '').trim()

    if (!existingImage && incomingImage) {
      const existingPlacePayload =
        existingPlace && typeof existingPlace === 'object' && !Array.isArray(existingPlace)
          ? existingPlace
          : {}
      places[existingIndex] = {
        ...existingPlacePayload,
        image: incomingImage
      }
      const nextState = {
        ...state,
        places
      }
      const persisted = writeTripPlannerState(normalizedTripId, nextState)
      if (!persisted) {
        return { added: false, reason: 'persist-failed', imageUpdated: false }
      }
      return { added: false, reason: 'exists', imageUpdated: true }
    }

    return { added: false, reason: 'exists', imageUpdated: false }
  }

  if (places.length >= MAX_TRIP_PLACES) {
    return { added: false, reason: 'limit-reached', imageUpdated: false }
  }

  places.push(normalizedPlace)

  const nextState = {
    ...state,
    places
  }

  const persisted = writeTripPlannerState(normalizedTripId, nextState)
  if (!persisted) {
    return { added: false, reason: 'persist-failed', imageUpdated: false }
  }
  return { added: true, imageUpdated: false }
}

export const collectAllTripPlaces = () => {
  const trips = readTripsGallery()
  const collected = []

  for (const trip of trips) {
    const state = readTripPlannerState(trip.id)
    const places = Array.isArray(state?.places) ? state.places : []

    for (const place of places) {
      const normalized = normalizePlannerPlace(place)
      if (!normalized) continue

      collected.push({
        tripId: trip.id,
        tripName: trip.name,
        placeId: normalized.sourcePlaceId,
        label: normalized.label,
        position: normalized.position
      })
    }
  }

  return collected
}
