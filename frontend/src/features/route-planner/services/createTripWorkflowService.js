import { normalizePlaceId } from './placeCoreUtils'

const buildTripId = () => `trip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

const normalizeTripDraft = (payload = {}) => {
  const tripName = String(payload?.tripName || '').trim()
  const details = String(payload?.details || '').trim()
  const destinationName = String(payload?.destinationName || '').trim()
  const destinationPlaceId = normalizePlaceId(payload?.destinationPlaceId || '')

  return {
    tripName,
    details,
    destinationName,
    destinationPlaceId
  }
}

const buildTripEntity = ({ draft, cover }) => ({
  id: buildTripId(),
  name: draft.tripName,
  details: draft.details,
  coverUrl: String(cover?.coverUrl || ''),
  coverSource: String(cover?.coverSource || 'local-fallback'),
  placeId: String(cover?.placeId || ''),
  destinationName: draft.destinationName,
  destinationPlaceId: draft.destinationPlaceId,
  createdAt: new Date().toISOString()
})

export const createTripFromDraft = async ({ payload = {}, resolveTripCover }) => {
  if (typeof resolveTripCover !== 'function') {
    throw new Error('resolveTripCover must be a function')
  }

  const draft = normalizeTripDraft(payload)
  if (!draft.tripName) {
    return null
  }

  const cover = await resolveTripCover({
    tripName: draft.tripName,
    destinationName: draft.destinationName,
    destinationPlaceId: draft.destinationPlaceId
  })

  return buildTripEntity({ draft, cover })
}
