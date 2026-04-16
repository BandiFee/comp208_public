import { normalizePlaceId } from './placesShared'
import { readJsonStorage, writeJsonStorage } from './storage/jsonStorage'

export const RECENT_CITIES_STORAGE_KEY = 'mlm-explore-recent-cities-v1'

const DEFAULT_MAX_RECENT_CITIES = 8

const normalizeRecentCityItem = (item) => {
  const placeId = normalizePlaceId(item?.placeId || item?.id || '')
  if (!placeId) return null

  const title = String(item?.title || '').trim()
  const subtitle = String(item?.subtitle || '').trim()
  if (!title) return null

  return {
    id: placeId,
    placeId,
    title,
    subtitle: subtitle || title,
    image: String(item?.image || '').trim()
  }
}

const normalizeRecentCities = (items = [], maxItems = DEFAULT_MAX_RECENT_CITIES) =>
  (Array.isArray(items) ? items : [])
    .map((item) => normalizeRecentCityItem(item))
    .filter(Boolean)
    .slice(0, Math.max(1, Math.trunc(Number(maxItems) || DEFAULT_MAX_RECENT_CITIES)))

export const readRecentCities = ({ maxItems = DEFAULT_MAX_RECENT_CITIES } = {}) =>
  normalizeRecentCities(
    readJsonStorage(RECENT_CITIES_STORAGE_KEY, [], {
      errorLabel: 'Recent cities'
    }),
    maxItems
  )

export const writeRecentCities = (items = [], { maxItems = DEFAULT_MAX_RECENT_CITIES } = {}) =>
  writeJsonStorage(RECENT_CITIES_STORAGE_KEY, normalizeRecentCities(items, maxItems), {
    errorLabel: 'Recent cities'
  })

export const pushRecentCity = (item, { maxItems = DEFAULT_MAX_RECENT_CITIES } = {}) => {
  const normalized = normalizeRecentCityItem(item)
  if (!normalized) {
    return readRecentCities({ maxItems })
  }

  const existing = readRecentCities({ maxItems }).filter((city) => city.placeId !== normalized.placeId)
  const next = [normalized, ...existing].slice(0, Math.max(1, Math.trunc(Number(maxItems) || DEFAULT_MAX_RECENT_CITIES)))
  writeRecentCities(next, { maxItems })
  return next
}

