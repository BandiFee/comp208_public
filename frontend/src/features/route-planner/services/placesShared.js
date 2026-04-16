import { normalizePlaceId } from './placeCoreUtils'

const DEFAULT_PLACE_DETAILS_FIELD_MAP = {
  id: 'place_id',
  location: 'geometry',
  addressComponents: 'address_components',
  formattedAddress: 'formatted_address',
  displayName: 'name'
}

export const toLatLngLiteral = (position) => {
  if (!position) return null
  if (typeof position.lat === 'function' && typeof position.lng === 'function') {
    const lat = Number(position.lat())
    const lng = Number(position.lng())
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
    return { lat, lng }
  }
  if (typeof position.lat === 'number' && typeof position.lng === 'number') {
    if (!Number.isFinite(position.lat) || !Number.isFinite(position.lng)) return null
    return { lat: position.lat, lng: position.lng }
  }
  if (typeof position.latitude === 'number' && typeof position.longitude === 'number') {
    if (!Number.isFinite(position.latitude) || !Number.isFinite(position.longitude)) return null
    return { lat: position.latitude, lng: position.longitude }
  }
  return null
}

export { normalizePlaceId }

export const getPlacesStatusName = (status) => {
  const statusMap = window.google?.maps?.places?.PlacesServiceStatus || {}
  return Object.entries(statusMap).find(([, value]) => value === status)?.[0] || String(status)
}

export const mapPlaceDetailsFields = (
  fields = [],
  { defaultFields = ['place_id', 'name', 'formatted_address', 'geometry'], fieldMap = {} } = {}
) => {
  const fallbackFields = Array.isArray(defaultFields) ? defaultFields : []
  if (!fields.length) {
    return fallbackFields
  }

  const mergedFieldMap = {
    ...DEFAULT_PLACE_DETAILS_FIELD_MAP,
    ...(fieldMap || {})
  }

  const mapped = fields
    .map((field) => mergedFieldMap[field] || field)
    .filter((field) => typeof field === 'string' && field.length > 0)

  return [...new Set(mapped.length ? mapped : fallbackFields)]
}

export const mapPredictions = (predictions = []) =>
  predictions.map((prediction) => ({
    id: normalizePlaceId(prediction.place_id || prediction.placeId),
    primary: prediction.structured_formatting?.main_text || prediction.description,
    secondary: prediction.structured_formatting?.secondary_text || '',
    description: prediction.description || ''
  }))

export const dedupeSuggestions = (suggestions = []) => {
  const seen = new Set()
  return suggestions.filter((item) => {
    const key = item.id || item.description
    if (!key || seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  })
}
