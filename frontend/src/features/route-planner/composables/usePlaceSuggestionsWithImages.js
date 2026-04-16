import { resolvePhotoUrlByPlaceId } from '../services/photoCacheService'
import { normalizePlaceId } from '../services/placeCoreUtils'

export const mapRegionPredictions = (predictions = []) => {
  const seen = new Set()

  return (Array.isArray(predictions) ? predictions : [])
    .map((prediction) => {
      const placeId = normalizePlaceId(prediction?.place_id || prediction?.placeId || '')
      if (!placeId || seen.has(placeId)) return null

      seen.add(placeId)
      return {
        id: placeId,
        placeId,
        title: String(prediction?.structured_formatting?.main_text || prediction?.description || '').trim(),
        subtitle: String(
          prediction?.structured_formatting?.secondary_text || prediction?.description || ''
        ).trim(),
        description: String(prediction?.description || '').trim(),
        image: ''
      }
    })
    .filter(Boolean)
}

const resolveSuggestionImage = async ({
  suggestion,
  size,
  fetchPlaceDetails,
  warningLabel
}) => {
  const placeId = normalizePlaceId(suggestion?.placeId || suggestion?.id || '')
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return ''

  try {
    const loadPhotoRef = async (targetPlaceId) => {
      const place = await fetchPlaceDetails(targetPlaceId, ['photos'])
      return String(place?.photos?.[0]?.photo_reference || '').trim()
    }

    return await resolvePhotoUrlByPlaceId({
      placeId: normalizedPlaceId,
      size,
      loadPhotoRef
    })
  } catch (error) {
    console.warn(`${warningLabel}:`, error)
    return ''
  }
}

export const enrichRegionSuggestionsWithImages = async ({
  suggestions = [],
  requestId,
  isRequestActive,
  getSuggestions,
  setSuggestions,
  fetchPlaceDetails,
  suggestionImageSize = { maxWidth: 200, maxHeight: 200 },
  concurrency = 1,
  warningLabel = 'Suggestion image load failed'
} = {}) => {
  const queue = (Array.isArray(suggestions) ? suggestions : []).filter((item) => item?.placeId && !item?.image)
  if (!queue.length) return

  const workerCount = Math.min(Math.max(1, Math.trunc(Number(concurrency) || 1)), queue.length)
  const workers = Array.from({ length: workerCount }, async () => {
    while (queue.length) {
      if (typeof isRequestActive === 'function' && !isRequestActive(requestId)) {
        return
      }

      const item = queue.shift()
      if (!item?.placeId || item.image) continue

      const image = await resolveSuggestionImage({
        suggestion: item,
        size: suggestionImageSize,
        fetchPlaceDetails,
        warningLabel
      })

      if (!image) continue
      if (typeof isRequestActive === 'function' && !isRequestActive(requestId)) {
        return
      }

      const current = Array.isArray(getSuggestions?.()) ? getSuggestions() : []
      const index = current.findIndex(
        (entry) => normalizePlaceId(entry?.placeId || entry?.id || '') === normalizePlaceId(item.placeId)
      )
      if (index === -1) continue

      const next = [...current]
      next[index] = {
        ...next[index],
        image
      }
      setSuggestions?.(next)
    }
  })

  await Promise.all(workers)
}
