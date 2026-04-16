export const createNearbyPlaceTransforms = ({
  placeTypeLabels = {},
  attractionTypeAllowlist = new Set(),
  attractionTypeWeight = {},
  normalizePlaceId,
  toLatLngLiteral,
  buildPhotoProxyUrl,
  placePhotoMaxWidth = 640,
  placePhotoMaxHeight = 480,
  attractionFilterMinResults = 12
} = {}) => {
  const capitalizeWord = (value) => value.charAt(0).toUpperCase() + value.slice(1)

  const formatPlaceType = (types = []) => {
    if (!Array.isArray(types) || !types.length) return 'Attraction'
    const preferred =
      types.find((type) => placeTypeLabels[type]) ||
      types.find((type) => !['point_of_interest', 'establishment'].includes(type))
    if (!preferred) return 'Attraction'
    if (placeTypeLabels[preferred]) return placeTypeLabels[preferred]
    return preferred
      .split('_')
      .filter(Boolean)
      .map(capitalizeWord)
      .join(' ')
  }

  const dedupeExplorePlaces = (list = []) => {
    const seen = new Set()
    return list.filter((item) => {
      const id = normalizePlaceId(item?.placeId || item?.id || '')
      if (!id || seen.has(id)) return false
      seen.add(id)
      return true
    })
  }

  const scoreTypeWeight = (types = []) =>
    (Array.isArray(types) ? types : []).reduce((highest, type) => {
      const normalizedType = String(type || '').trim()
      if (!normalizedType) return highest
      return Math.max(highest, Number(attractionTypeWeight[normalizedType] || 0))
    }, 0)

  const scoreRatingWeight = (rating) => {
    const normalized = Number(rating)
    if (!Number.isFinite(normalized)) return 0
    if (normalized >= 4.8) return 8
    if (normalized >= 4.5) return 6
    if (normalized >= 4.2) return 4
    if (normalized >= 4.0) return 2
    if (normalized >= 3.7) return 1
    return 0
  }

  const scoreReviewWeight = (reviews) => {
    const normalized = Number(reviews)
    if (!Number.isFinite(normalized) || normalized <= 0) return 0
    if (normalized >= 5000) return 8
    if (normalized >= 1000) return 6
    if (normalized >= 300) return 4
    if (normalized >= 80) return 3
    if (normalized >= 30) return 2
    if (normalized >= 5) return 1
    return 0
  }

  const scoreNearbyPlaceQuality = (place) => {
    const typeWeight = scoreTypeWeight(place?.rawTypes)
    const ratingWeight = scoreRatingWeight(place?.rating)
    const reviewWeight = scoreReviewWeight(place?.reviews)
    const imageBonus = place?.hasImage ? 2 : 0
    return typeWeight + ratingWeight + reviewWeight + imageBonus
  }

  const rankNearbyPlaces = (list = []) =>
    (Array.isArray(list) ? list : []).map((item) => ({
      ...item,
      score: scoreNearbyPlaceQuality(item)
    }))

  const compareNearbyPlacesByQuality = (left, right) => {
    const scoreDelta = (Number(right?.score) || 0) - (Number(left?.score) || 0)
    if (scoreDelta !== 0) return scoreDelta

    const reviewDelta = (Number(right?.reviews) || 0) - (Number(left?.reviews) || 0)
    if (reviewDelta !== 0) return reviewDelta

    const ratingDelta = (Number(right?.rating) || 0) - (Number(left?.rating) || 0)
    if (ratingDelta !== 0) return ratingDelta

    return String(left?.title || '').localeCompare(String(right?.title || ''), undefined, {
      sensitivity: 'base'
    })
  }

  const sortNearbyPlacesByQuality = (list = []) =>
    [...(Array.isArray(list) ? list : [])].sort(compareNearbyPlacesByQuality)

  const hasAllowedAttractionType = (types = []) =>
    (Array.isArray(types) ? types : []).some((type) =>
      attractionTypeAllowlist.has(String(type || '').trim())
    )

  const filterAttractionPlacesWithStages = (list = [], minCount = attractionFilterMinResults) => {
    const normalizedList = Array.isArray(list) ? list : []
    const minimumCount = Math.max(1, Math.trunc(Number(minCount) || 1))
    const stages = [
      (item) =>
        hasAllowedAttractionType(item?.rawTypes) &&
        Number(item?.rating) >= 4.2 &&
        Number(item?.reviews) >= 80,
      (item) =>
        hasAllowedAttractionType(item?.rawTypes) &&
        Number(item?.rating) >= 4.0 &&
        Number(item?.reviews) >= 30,
      (item) =>
        hasAllowedAttractionType(item?.rawTypes) &&
        (Number(item?.rating) >= 3.7 || Number(item?.reviews) >= 5),
      (item) => hasAllowedAttractionType(item?.rawTypes)
    ]

    for (let index = 0; index < stages.length; index += 1) {
      const filtered = normalizedList.filter((item) => stages[index](item))
      if (index === stages.length - 1 || filtered.length >= minimumCount) {
        return filtered
      }
    }

    return []
  }

  const mergePlacesKeepingDisplayedOrder = (nextPlaces = [], currentPlaces = []) => {
    const normalizedNextPlaces = Array.isArray(nextPlaces) ? nextPlaces : []
    const normalizedCurrentPlaces = Array.isArray(currentPlaces) ? currentPlaces : []
    if (!normalizedNextPlaces.length) return []
    if (!normalizedCurrentPlaces.length) {
      return sortNearbyPlacesByQuality(normalizedNextPlaces)
    }

    const nextById = new Map(
      normalizedNextPlaces
        .map((item) => [normalizePlaceId(item?.placeId || item?.id || ''), item])
        .filter(([id]) => Boolean(id))
    )

    const kept = []
    const keptIds = new Set()
    for (const item of normalizedCurrentPlaces) {
      const id = normalizePlaceId(item?.placeId || item?.id || '')
      if (!id || !nextById.has(id) || keptIds.has(id)) continue
      kept.push(nextById.get(id))
      keptIds.add(id)
    }

    const newcomers = normalizedNextPlaces.filter((item) => {
      const id = normalizePlaceId(item?.placeId || item?.id || '')
      return Boolean(id) && !keptIds.has(id)
    })

    return [...kept, ...sortNearbyPlacesByQuality(newcomers)]
  }

  const normalizeNearbyResult = (result) => {
    const placeId = normalizePlaceId(result?.place_id || result?.placeId || '')
    const position = toLatLngLiteral(result?.geometry?.location)
    if (!placeId || !position) return null

    const ratingRaw = Number(result?.rating)
    const rating = Number.isFinite(ratingRaw) ? Math.max(0, Math.min(5, ratingRaw)) : null
    const reviewsRaw = Number(result?.user_ratings_total)
    const reviews = Number.isFinite(reviewsRaw) ? Math.max(0, Math.trunc(reviewsRaw)) : 0
    const rawTypes = Array.isArray(result?.types)
      ? result.types.map((type) => String(type || '').trim()).filter(Boolean)
      : []
    const businessStatus = String(result?.business_status || '').trim()
    const photoRef = String(result?.photos?.[0]?.photo_reference || '').trim()
    const photoUrl = buildPhotoProxyUrl(photoRef, {
      maxWidth: placePhotoMaxWidth,
      maxHeight: placePhotoMaxHeight
    })
    const hasImage = Boolean(photoUrl)

    const normalized = {
      id: placeId,
      placeId,
      title: String(result?.name || 'Recommended place'),
      rating,
      reviews,
      type: formatPlaceType(rawTypes),
      location: String(result?.vicinity || result?.formatted_address || ''),
      image: photoUrl,
      position,
      rawTypes,
      businessStatus,
      hasImage,
      score: 0
    }

    normalized.score = scoreNearbyPlaceQuality(normalized)
    return normalized
  }

  return {
    dedupeExplorePlaces,
    rankNearbyPlaces,
    sortNearbyPlacesByQuality,
    filterAttractionPlacesWithStages,
    mergePlacesKeepingDisplayedOrder,
    normalizeNearbyResult
  }
}
