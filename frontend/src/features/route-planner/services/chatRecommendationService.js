import { fetchAiProviders, streamAiChatResponse } from './aiTransport'
import { fetchPlacesAutocomplete } from './placesAutocompleteApi'
import { buildPhotoProxyUrl, fetchPlaceDetails as fetchProxyPlaceDetails } from './mapsProxyApi'
import { normalizePlaceId } from './placeCoreUtils'
import { mapPlaceDetailsFields, toLatLngLiteral } from './placesShared'

const MAX_RECOMMENDATIONS_DEFAULT = 20
const PLACE_IMAGE_MAX_WIDTH = 640
const PLACE_IMAGE_MAX_HEIGHT = 480

const PLACE_TYPE_LABELS = {
  tourist_attraction: 'Attraction',
  museum: 'Museum',
  art_gallery: 'Art Gallery',
  park: 'Park',
  church: 'Church',
  stadium: 'Stadium',
  shopping_mall: 'Shopping Mall'
}

const toFiniteNumberOrNull = (value) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return null
  return parsed
}

const toPositiveInteger = (value, fallback = 0) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback
  return Math.max(0, Math.trunc(parsed))
}

const buildSpecificFallbackReason = ({ place = {}, type = '', location = '', rating = null } = {}) => {
  const title = String(place?.name || '').trim() || 'This stop'
  const normalizedType = String(type || '').trim() || 'attraction'
  const normalizedLocation = String(location || '').trim()
  const locationSegment = normalizedLocation ? `in ${normalizedLocation}` : 'in the area'
  const ratingSegment =
    Number.isFinite(Number(rating)) && Number(rating) > 0
      ? ` with a ${Number(rating).toFixed(1)} rating`
      : ''

  return `${title} is a high-value ${normalizedType.toLowerCase()} ${locationSegment}${ratingSegment}, making it a practical stop for a focused itinerary.`
}

const formatPlaceType = (types = []) => {
  const normalized = Array.isArray(types)
    ? types.map((type) => String(type || '').trim()).filter(Boolean)
    : []
  if (!normalized.length) return 'Attraction'

  const preferred =
    normalized.find((type) => PLACE_TYPE_LABELS[type]) ||
    normalized.find((type) => !['point_of_interest', 'establishment'].includes(type))
  if (!preferred) return 'Attraction'

  if (PLACE_TYPE_LABELS[preferred]) return PLACE_TYPE_LABELS[preferred]
  return preferred
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

const resolvePlaceDetails = async (placeId) => {
  const details = await fetchProxyPlaceDetails({
    placeId,
    fields: mapPlaceDetailsFields([
      'id',
      'displayName',
      'formattedAddress',
      'location',
      'types',
      'rating',
      'user_ratings_total',
      'vicinity',
      'photos',
      'business_status'
    ])
  })

  return details?.place || null
}

const normalizeSearchContext = (value = '', maxLength = 180) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, Math.max(0, Math.trunc(Number(maxLength) || 180)))

const buildAutocompleteInputs = ({ query = '', searchContext = '' } = {}) => {
  const normalizedQuery = String(query || '').trim()
  if (!normalizedQuery) return []

  const normalizedContext = normalizeSearchContext(searchContext)
  if (!normalizedContext) return [normalizedQuery]

  const queryLower = normalizedQuery.toLowerCase()
  const contextLower = normalizedContext.toLowerCase()
  if (queryLower.includes(contextLower)) {
    return [normalizedQuery]
  }

  return [`${normalizedQuery} ${normalizedContext}`, normalizedQuery]
}

const normalizeRecommendationKey = (recommendation = {}) =>
  String(recommendation?.query || recommendation?.name || '')
    .trim()
    .toLowerCase()

const resolvePlaceByQuery = async (query = '', { searchContext = '', locationBias = null } = {}) => {
  const normalizedQuery = String(query || '').trim()
  if (!normalizedQuery) return null

  const inputs = buildAutocompleteInputs({
    query: normalizedQuery,
    searchContext
  })

  const attempts = [
    { locationBias },
    { locationBias: null }
  ]

  for (const attempt of attempts) {
    for (const input of inputs) {
      const autocomplete = await fetchPlacesAutocomplete({
        input,
        locationBias: attempt.locationBias
      })
      const predictions = Array.isArray(autocomplete?.predictions) ? autocomplete.predictions : []
      if (!predictions.length) continue

      for (const prediction of predictions) {
        const placeId = normalizePlaceId(prediction?.place_id || prediction?.placeId || '')
        if (!placeId) continue

        try {
          const place = await resolvePlaceDetails(placeId)
          const position = toLatLngLiteral(place?.geometry?.location)
          if (!place || !position) continue

          return {
            placeId,
            place,
            position
          }
        } catch (error) {
          console.warn('Failed to resolve place details for recommendation candidate', error)
        }
      }
    }
  }

  return null
}

const resolveRecommendationPlace = async (
  recommendation = {},
  { normalizedMessage = '', locationBias = null } = {}
) => {
  const query = String(recommendation?.query || recommendation?.name || '').trim()
  if (!query) return null

  try {
    const resolvedPlace = await resolvePlaceByQuery(query, {
      searchContext: normalizedMessage,
      locationBias
    })
    return mapRecommendationToPlaceCard(recommendation, resolvedPlace)
  } catch (error) {
    console.warn('Failed to map travel recommendation to place', error)
    return null
  }
}

const mapRecommendationToPlaceCard = (recommendation = {}, resolvedPlace = null) => {
  if (!resolvedPlace) return null

  const { placeId, place, position } = resolvedPlace
  const title = String(place?.name || recommendation?.name || recommendation?.query || 'Recommended place').trim()
  const name = String(recommendation?.name || title).trim()
  const query = String(recommendation?.query || recommendation?.name || title).trim()
  const aiReason = String(recommendation?.reason || '').trim()
  const rating = toFiniteNumberOrNull(place?.rating)
  const reviews = toPositiveInteger(place?.user_ratings_total, 0)
  const type = formatPlaceType(place?.types)
  const location = String(place?.formatted_address || place?.vicinity || '').trim()
  const reason = aiReason || buildSpecificFallbackReason({ place, type, location, rating })
  const photoRef = String(place?.photos?.[0]?.photo_reference || '').trim()
  const image = buildPhotoProxyUrl(
    photoRef,
    {
      maxWidth: PLACE_IMAGE_MAX_WIDTH,
      maxHeight: PLACE_IMAGE_MAX_HEIGHT
    }
  )

  return {
    id: placeId,
    placeId,
    title: title || 'Recommended place',
    name: name || title || 'Recommended place',
    reason,
    query,
    rating,
    reviews,
    type,
    location,
    image: String(image || '').trim(),
    position
  }
}

const toReplyText = (value) => {
  const normalized = String(value || '').trim()
  return normalized || 'I can help with travel planning and itinerary recommendations.'
}

export const fetchChatAiProviders = fetchAiProviders

export const streamChatAssistantTurn = async ({
  message = '',
  history = [],
  limit = MAX_RECOMMENDATIONS_DEFAULT,
  provider = '',
  model = '',
  webSearch,
  locationBias = null,
  signal,
  onStatus,
  onReplyDelta,
  onReplyComplete,
  onRecommendationItem,
  onRecommendationResolved
} = {}) => {
  const normalizedMessage = String(message || '').trim()
  if (!normalizedMessage) {
    return {
      provider: null,
      model: null,
      intent: 'general',
      reply: '',
      places: []
    }
  }

  const maxCount = Math.max(1, Math.trunc(Number(limit) || MAX_RECOMMENDATIONS_DEFAULT))
  const recommendationOrder = []
  const seenRecommendationKeys = new Set()
  const resolvedPlacesByKey = new Map()
  const emittedResolvedPlaceIds = new Set()
  const resolutionTasks = []

  const queueRecommendationResolution = (recommendation = {}, { notifyItem = false } = {}) => {
    const normalizedKey = normalizeRecommendationKey(recommendation)
    if (!normalizedKey || seenRecommendationKeys.has(normalizedKey)) return
    if (recommendationOrder.length >= maxCount) return

    seenRecommendationKeys.add(normalizedKey)
    recommendationOrder.push(normalizedKey)
    const recommendationIndex = recommendationOrder.length - 1

    if (notifyItem && typeof onRecommendationItem === 'function') {
      onRecommendationItem(recommendation, recommendationIndex)
    }

    const task = resolveRecommendationPlace(recommendation, {
      normalizedMessage,
      locationBias
    }).then((mapped) => {
      if (!mapped) return null

      resolvedPlacesByKey.set(normalizedKey, mapped)
      if (!emittedResolvedPlaceIds.has(mapped.placeId) && typeof onRecommendationResolved === 'function') {
        emittedResolvedPlaceIds.add(mapped.placeId)
        onRecommendationResolved(mapped, recommendation, recommendationIndex)
      }

      return mapped
    })

    resolutionTasks.push(task)
  }

  const aiResponse = await streamAiChatResponse({
    message: normalizedMessage,
    history,
    provider,
    model,
    webSearch,
    signal,
    onStatus,
    onReplyDelta,
    onComplete: (payload) => {
      if (typeof onReplyComplete === 'function') {
        onReplyComplete(payload)
      }
    },
    onRecommendationItem: (payload) => {
      const recommendation =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? payload.recommendation
          : null
      queueRecommendationResolution(recommendation, { notifyItem: true })
    }
  })

  const intent = aiResponse?.intent === 'travel' ? 'travel' : 'general'
  const reply = toReplyText(aiResponse?.reply)
  const citations = Array.isArray(aiResponse?.citations) ? aiResponse.citations : []
  const sources = Array.isArray(aiResponse?.sources) ? aiResponse.sources : []
  if (intent !== 'travel') {
    return {
      provider: aiResponse?.provider || null,
      model: aiResponse?.model || null,
      intent,
      reply,
      citations,
      sources,
      places: []
    }
  }

  const rawRecommendations = Array.isArray(aiResponse?.recommendations) ? aiResponse.recommendations : []
  for (const recommendation of rawRecommendations) {
    queueRecommendationResolution(recommendation, { notifyItem: false })
  }
  if (resolutionTasks.length) {
    await Promise.allSettled(resolutionTasks)
  }

  const resolvedPlaces = []
  const seenPlaceIds = new Set()
  for (const key of recommendationOrder) {
    const mapped = resolvedPlacesByKey.get(key)
    if (!mapped || seenPlaceIds.has(mapped.placeId)) continue
    seenPlaceIds.add(mapped.placeId)
    resolvedPlaces.push(mapped)
  }

  return {
    provider: aiResponse?.provider || null,
    model: aiResponse?.model || null,
    intent,
    reply,
    citations,
    sources,
    places: resolvedPlaces
  }
}
