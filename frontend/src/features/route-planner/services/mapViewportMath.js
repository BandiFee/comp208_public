const DEFAULT_VIEWPORT_ZOOM_BOUNDS = Object.freeze({
  minZoom: 4,
  maxZoom: 14,
  fallbackZoom: 12
})

const ZOOM_BY_SPAN_THRESHOLDS = Object.freeze([
  { minSpan: 60, zoom: 4 },
  { minSpan: 30, zoom: 5 },
  { minSpan: 15, zoom: 6 },
  { minSpan: 8, zoom: 7 },
  { minSpan: 4, zoom: 8 },
  { minSpan: 2, zoom: 9 },
  { minSpan: 1, zoom: 10 },
  { minSpan: 0.4, zoom: 11 }
])

export const normalizeViewport = (viewport) => {
  if (!viewport || typeof viewport !== 'object') return null

  const northEastLat = Number(viewport?.northeast?.lat)
  const northEastLng = Number(viewport?.northeast?.lng)
  const southWestLat = Number(viewport?.southwest?.lat)
  const southWestLng = Number(viewport?.southwest?.lng)

  if (
    !Number.isFinite(northEastLat) ||
    !Number.isFinite(northEastLng) ||
    !Number.isFinite(southWestLat) ||
    !Number.isFinite(southWestLng)
  ) {
    return null
  }

  return {
    northeast: { lat: northEastLat, lng: northEastLng },
    southwest: { lat: southWestLat, lng: southWestLng }
  }
}

export const normalizeLngSpan = (northEastLng, southWestLng) => {
  const normalizedNorthEastLng = Number(northEastLng)
  const normalizedSouthWestLng = Number(southWestLng)
  if (!Number.isFinite(normalizedNorthEastLng) || !Number.isFinite(normalizedSouthWestLng)) {
    return Number.NaN
  }

  let span = normalizedNorthEastLng - normalizedSouthWestLng
  if (span < 0) span += 360

  return Math.max(0, span)
}

export const resolveZoomFromViewport = (
  viewport,
  {
    minZoom = DEFAULT_VIEWPORT_ZOOM_BOUNDS.minZoom,
    maxZoom = DEFAULT_VIEWPORT_ZOOM_BOUNDS.maxZoom,
    fallbackZoom = DEFAULT_VIEWPORT_ZOOM_BOUNDS.fallbackZoom
  } = {}
) => {
  const normalizedViewport = normalizeViewport(viewport)
  if (!normalizedViewport) return fallbackZoom

  const latSpan = Math.abs(normalizedViewport.northeast.lat - normalizedViewport.southwest.lat)
  const lngSpan = normalizeLngSpan(normalizedViewport.northeast.lng, normalizedViewport.southwest.lng)
  const span = Math.max(latSpan, lngSpan)

  if (!Number.isFinite(span)) return fallbackZoom

  const clampZoom = (zoom) => Math.min(maxZoom, Math.max(minZoom, Math.trunc(zoom)))
  const matched = ZOOM_BY_SPAN_THRESHOLDS.find((item) => span >= item.minSpan)
  if (matched) {
    return clampZoom(matched.zoom)
  }

  return clampZoom(fallbackZoom)
}
