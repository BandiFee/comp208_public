import { canUseStorage, readJsonStorage, writeJsonStorage } from './storage/jsonStorage'

export const EXPLORE_SEARCH_STATE_STORAGE_KEY = 'mlm-explore-search-state-v1'

const EXPLORE_SEARCH_STATE_STORAGE_VERSION = 2
const MAX_QUERY_LENGTH = 180
const MAX_CITY_NAME_LENGTH = 120
const MAX_PLACE_TEXT_LENGTH = 240
const MAX_PLACE_TYPES = 20
const MAX_RAW_TYPES = 32
const MAX_NEXT_PAGE_TOKEN_LENGTH = 4096
const MAX_NEARBY_RADIUS_METERS = 50000
const MAX_NEARBY_QUEUE_ENTRIES = 32

const normalizeText = (value, maxLength = MAX_PLACE_TEXT_LENGTH) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, Math.max(1, Math.trunc(Number(maxLength) || MAX_PLACE_TEXT_LENGTH)))

const normalizePlaceId = (value) => normalizeText(String(value || '').replace(/^places\//, ''), 128)

const normalizeLatLngLiteral = (value) => {
  const lat = Number(value?.lat)
  const lng = Number(value?.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

const normalizeNumberOrNull = (value) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return null
  return parsed
}

const normalizeInteger = (value, fallback = 0) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(0, Math.trunc(parsed))
}

const normalizeStringList = (values = [], maxSize = MAX_RAW_TYPES) =>
  (Array.isArray(values) ? values : [])
    .map((item) => normalizeText(item, 80))
    .filter(Boolean)
    .slice(0, Math.max(1, Math.trunc(Number(maxSize) || MAX_RAW_TYPES)))

const normalizeStoredPlace = (item) => {
  const placeId = normalizePlaceId(item?.placeId || item?.id || '')
  const position = normalizeLatLngLiteral(item?.position)
  if (!placeId || !position) return null

  const rating = normalizeNumberOrNull(item?.rating)
  const score = normalizeNumberOrNull(item?.score)
  const reviews = normalizeInteger(item?.reviews, 0)

  return {
    id: placeId,
    placeId,
    title: normalizeText(item?.title || 'Recommended place', MAX_PLACE_TEXT_LENGTH) || 'Recommended place',
    rating: rating === null ? null : Math.max(0, Math.min(5, rating)),
    reviews,
    type: normalizeText(item?.type, 80),
    location: normalizeText(item?.location, MAX_PLACE_TEXT_LENGTH),
    image: normalizeText(item?.image, 2048),
    position,
    rawTypes: normalizeStringList(item?.rawTypes, MAX_PLACE_TYPES),
    businessStatus: normalizeText(item?.businessStatus, 64),
    hasImage: Boolean(item?.hasImage || item?.image),
    score: score === null ? 0 : score
  }
}

const normalizeStoredPlaces = (places = []) =>
  (Array.isArray(places) ? places : []).map((item) => normalizeStoredPlace(item)).filter(Boolean)

const normalizeSnapshot = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const center = normalizeLatLngLiteral(value.center)
  const query = normalizeText(value.query, MAX_QUERY_LENGTH).toLowerCase()
  const zoom = normalizeNumberOrNull(value.zoom)
  if (!center || zoom === null) return null
  return {
    center,
    query,
    zoom
  }
}

const normalizeScrollTop = (value) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return 0
  return Math.max(0, Math.trunc(parsed))
}

const normalizeNearbyRadius = (value) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return Math.max(1, Math.min(MAX_NEARBY_RADIUS_METERS, Math.trunc(parsed)))
}

const normalizeNearbyRequest = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const location = normalizeLatLngLiteral(value.location)
  const radius = normalizeNearbyRadius(value.radius)
  if (!location || radius === null) return null

  const keyword = normalizeText(value.keyword, MAX_QUERY_LENGTH)
  const type = normalizeText(value.type, 64)
  return {
    location,
    radius,
    ...(keyword ? { keyword } : {}),
    ...(type ? { type } : {})
  }
}

const normalizeNearbyPaginationEntry = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const request = normalizeNearbyRequest(value.request || value)
  if (!request) return null

  return {
    request,
    nextPageToken: normalizeText(value.nextPageToken, MAX_NEXT_PAGE_TOKEN_LENGTH)
  }
}

const normalizeNearbyPaginationState = (value) => {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    activeEntry: normalizeNearbyPaginationEntry(source.activeEntry),
    expansionQueue: (Array.isArray(source.expansionQueue) ? source.expansionQueue : [])
      .map((entry) => normalizeNearbyPaginationEntry(entry))
      .filter(Boolean)
      .slice(0, MAX_NEARBY_QUEUE_ENTRIES)
  }
}

const normalizeSearchState = (payload) => {
  const source = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  const hasNearbyPaginationState = Object.prototype.hasOwnProperty.call(source, 'nearbyPagination')
  return {
    query: normalizeText(source.query, MAX_QUERY_LENGTH),
    cityName: normalizeText(source.cityName, MAX_CITY_NAME_LENGTH),
    places: normalizeStoredPlaces(source.places),
    lastNearbySnapshot: normalizeSnapshot(source.lastNearbySnapshot),
    panelScrollTop: normalizeScrollTop(source.panelScrollTop),
    nearbyPagination: normalizeNearbyPaginationState(source.nearbyPagination),
    hasNearbyPaginationState
  }
}

export const readExploreSearchState = () => {
  const fallback = normalizeSearchState({})
  if (!canUseStorage()) return fallback
  const parsed = readJsonStorage(EXPLORE_SEARCH_STATE_STORAGE_KEY, fallback, {
    errorLabel: 'Explore search state'
  })
  return normalizeSearchState(parsed)
}

export const writeExploreSearchState = (payload = {}) => {
  if (!canUseStorage()) return false
  const normalized = normalizeSearchState(payload)
  return writeJsonStorage(
    EXPLORE_SEARCH_STATE_STORAGE_KEY,
    {
      version: EXPLORE_SEARCH_STATE_STORAGE_VERSION,
      ...normalized
    },
    { errorLabel: 'Explore search state' }
  )
}
