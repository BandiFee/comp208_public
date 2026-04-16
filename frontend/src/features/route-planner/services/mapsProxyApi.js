const API_BASE_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'

const MAPS_PLACE_DETAILS_ENDPOINT = `${API_BASE_URL}/api/v1/maps/place-details`
const MAPS_NEARBY_ENDPOINT = `${API_BASE_URL}/api/v1/maps/nearby-search`
const MAPS_REVERSE_GEOCODE_ENDPOINT = `${API_BASE_URL}/api/v1/maps/reverse-geocode`
const MAPS_PLACE_PHOTO_ENDPOINT = `${API_BASE_URL}/api/v1/maps/place-photo`

const parseErrorBody = async (response) => {
  try {
    const data = await response.json()
    if (typeof data?.message === 'string' && data.message.trim()) {
      return data.message.trim()
    }
  } catch {
    // Ignore parse errors and fall back to status text.
  }
  return `HTTP ${response.status}`
}

const requestJson = async (endpoint, { method = 'POST', body = null } = {}) => {
  const response = await fetch(endpoint, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  })

  if (!response.ok) {
    throw new Error(await parseErrorBody(response))
  }

  const data = await response.json()
  if (!data?.success) {
    throw new Error(data?.message || 'Maps proxy request failed')
  }

  return data.data || {}
}

export async function fetchPlaceDetails(payload = {}) {
  return requestJson(MAPS_PLACE_DETAILS_ENDPOINT, {
    method: 'POST',
    body: payload
  })
}

export async function fetchNearby(payload = {}) {
  return requestJson(MAPS_NEARBY_ENDPOINT, {
    method: 'POST',
    body: payload
  })
}

export async function fetchReverseGeocode(params = {}) {
  const query = new URLSearchParams()
  if (params.lat != null) query.set('lat', String(params.lat))
  if (params.lng != null) query.set('lng', String(params.lng))

  const endpoint = query.toString()
    ? `${MAPS_REVERSE_GEOCODE_ENDPOINT}?${query.toString()}`
    : MAPS_REVERSE_GEOCODE_ENDPOINT

  return requestJson(endpoint, { method: 'GET' })
}

export function buildPhotoProxyUrl(photoRef, size = {}) {
  const normalizedRef = String(photoRef || '').trim()
  if (!normalizedRef) return ''

  const query = new URLSearchParams()
  const maxWidth = Number(size?.maxWidth)
  const maxHeight = Number(size?.maxHeight)

  query.set('photoRef', normalizedRef)
  if (Number.isFinite(maxWidth) && maxWidth > 0) {
    query.set('maxWidth', String(Math.trunc(maxWidth)))
  }
  if (Number.isFinite(maxHeight) && maxHeight > 0) {
    query.set('maxHeight', String(Math.trunc(maxHeight)))
  }

  return `${MAPS_PLACE_PHOTO_ENDPOINT}?${query.toString()}`
}
