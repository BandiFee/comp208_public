import {
  fetchNearby,
  fetchPlaceDetails
} from './mapsProxyApi'
import { fetchPlacesAutocomplete } from './placesAutocompleteApi'
import {
  getPhotoUrl,
  prefetchPhotoUrl,
  rememberPlacePhotoRef
} from './photoCacheService'
import { normalizePlaceId } from './placeCoreUtils'

const TRIP_FALLBACK_COVERS = [
  '/trip-covers/cover-01.jpg',
  '/trip-covers/cover-02.jpg',
  '/trip-covers/cover-03.jpg',
  '/trip-covers/cover-04.jpg',
  '/trip-covers/cover-05.jpg',
  '/trip-covers/cover-06.jpg'
]

const DEFAULT_NEARBY_RADIUS_METERS = 12000
const ATTRACTION_TYPE = 'tourist_attraction'
const COVER_IMAGE_SIZE = Object.freeze({ maxWidth: 1200, maxHeight: 800 })
const NEARBY_MAX_PLACES = 12

const randomItem = (list = []) => {
  if (!Array.isArray(list) || !list.length) return ''
  const index = Math.floor(Math.random() * list.length)
  return list[index] || ''
}

const normalizeLatLng = (value) => {
  const lat = Number(value?.lat)
  const lng = Number(value?.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

const pickRandomFallbackCover = () => randomItem(TRIP_FALLBACK_COVERS) || TRIP_FALLBACK_COVERS[0]

const fallbackResult = (placeId = '') => ({
  coverUrl: pickRandomFallbackCover(),
  coverSource: 'local-fallback',
  placeId
})

const normalizePhotoRef = (value) => String(value || '').trim()

const toFiniteNumber = (value) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const scorePhoto = (photo, place, baseScore = 0) => {
  const width = toFiniteNumber(photo?.width)
  const height = toFiniteNumber(photo?.height)
  const ratio = width && height && height > 0 ? width / height : null

  let score = baseScore

  if (ratio !== null) {
    if (ratio >= 1.2 && ratio <= 2.2) score += 4
    else if (ratio >= 1) score += 2
  }

  if (width !== null && height !== null) {
    if (width >= 1200 && height >= 700) score += 3
    else if (width >= 900 && height >= 500) score += 2
    else if (width >= 600 && height >= 350) score += 1
  }

  const rating = toFiniteNumber(place?.rating)
  if (rating !== null) {
    if (rating >= 4.6) score += 3
    else if (rating >= 4.2) score += 2
    else if (rating >= 3.8) score += 1
  }

  const reviewCount = toFiniteNumber(place?.user_ratings_total)
  if (reviewCount !== null) {
    if (reviewCount >= 1000) score += 3
    else if (reviewCount >= 200) score += 2
    else if (reviewCount >= 50) score += 1
  }

  return {
    photoRef: normalizePhotoRef(photo?.photo_reference),
    score,
    width: width ?? 0,
    height: height ?? 0
  }
}

const collectCoverCandidates = (place, baseScore = 0) => {
  const photos = Array.isArray(place?.photos) ? place.photos : []
  return photos
    .map((photo) => scorePhoto(photo, place, baseScore))
    .filter((item) => item.photoRef)
}

const pickBestPhotoCandidate = (candidates = []) => {
  if (!Array.isArray(candidates) || !candidates.length) return null

  const sorted = [...candidates].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (b.width !== a.width) return b.width - a.width
    return b.height - a.height
  })

  return sorted[0] || null
}

const resolvePlaceIdFromQuery = async (query, { cityOnly = false } = {}) => {
  const normalizedQuery = String(query || '').trim()
  if (!normalizedQuery) return ''

  const autocompleteData = await fetchPlacesAutocomplete({
    input: normalizedQuery,
    ...(cityOnly ? { types: ['(cities)'] } : {})
  })

  const predictions = Array.isArray(autocompleteData?.predictions) ? autocompleteData.predictions : []
  const first = predictions.find((item) => normalizePlaceId(item?.place_id || item?.placeId))
  return normalizePlaceId(first?.place_id || first?.placeId || '')
}

const resolveCoverByPlaceId = async (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return null

  const placeDetailsData = await fetchPlaceDetails({
    placeId: normalizedPlaceId,
    fields: ['geometry', 'photos', 'types', 'rating', 'user_ratings_total']
  })
  const destinationPlace = placeDetailsData?.place
  const center = normalizeLatLng(destinationPlace?.geometry?.location)
  if (!center) return null

  // Prefer the destination place's own photos when available.
  const destinationCandidates = collectCoverCandidates(destinationPlace, 12)
  const destinationPhoto = pickBestPhotoCandidate(destinationCandidates)
  if (destinationPhoto?.photoRef) {
    rememberPlacePhotoRef(normalizedPlaceId, destinationPhoto.photoRef)
    const coverUrl = getPhotoUrl(destinationPhoto.photoRef, COVER_IMAGE_SIZE)
    if (coverUrl) {
      void prefetchPhotoUrl(coverUrl)
      return {
        coverUrl,
        coverSource: 'google',
        placeId: normalizedPlaceId
      }
    }
  }

  const nearbyData = await fetchNearby({
    location: center,
    radius: DEFAULT_NEARBY_RADIUS_METERS,
    type: ATTRACTION_TYPE
  })
  const places = (Array.isArray(nearbyData?.places) ? nearbyData.places : []).slice(0, NEARBY_MAX_PLACES)
  const nearbyCandidates = places.flatMap((place) => collectCoverCandidates(place, 0))
  const selectedPhoto = pickBestPhotoCandidate(nearbyCandidates)
  if (!selectedPhoto?.photoRef) return null

  const coverUrl = getPhotoUrl(selectedPhoto.photoRef, COVER_IMAGE_SIZE)
  if (!coverUrl) return null
  void prefetchPhotoUrl(coverUrl)

  return {
    coverUrl,
    coverSource: 'google',
    placeId: normalizedPlaceId
  }
}

const tryResolveCoverByPlaceId = async (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return null

  try {
    return await resolveCoverByPlaceId(normalizedPlaceId)
  } catch {
    return null
  }
}

const tryResolvePlaceIdFromQuery = async (query, options = {}) => {
  try {
    return await resolvePlaceIdFromQuery(query, options)
  } catch {
    return ''
  }
}

export async function resolveTripCover({
  tripName = '',
  destinationName = '',
  destinationPlaceId = ''
} = {}) {
  const normalizedTripName = String(tripName || '').trim()
  const normalizedDestinationName = String(destinationName || '').trim()
  const normalizedDestinationPlaceId = normalizePlaceId(destinationPlaceId)

  let fallbackPlaceId = ''

  if (normalizedDestinationPlaceId) {
    fallbackPlaceId = normalizedDestinationPlaceId
    const destinationCover = await tryResolveCoverByPlaceId(normalizedDestinationPlaceId)
    if (destinationCover) return destinationCover
  }

  if (normalizedDestinationName) {
    const destinationPlaceByName = await tryResolvePlaceIdFromQuery(normalizedDestinationName)
    if (destinationPlaceByName) {
      fallbackPlaceId = fallbackPlaceId || destinationPlaceByName
      if (destinationPlaceByName !== normalizedDestinationPlaceId) {
        const destinationCover = await tryResolveCoverByPlaceId(destinationPlaceByName)
        if (destinationCover) return destinationCover
      }
    }
  }

  if (normalizedTripName) {
    const tripNamePlaceId = await tryResolvePlaceIdFromQuery(normalizedTripName)
    if (tripNamePlaceId) {
      fallbackPlaceId = fallbackPlaceId || tripNamePlaceId
      const tripNameCover = await tryResolveCoverByPlaceId(tripNamePlaceId)
      if (tripNameCover) return tripNameCover
    }
  }

  return fallbackResult(fallbackPlaceId)
}
