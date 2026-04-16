import { toLatLngLiteral } from './placesShared.js'

const toFiniteNumber = (value) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const resolveMapElement = (mapEl) =>
  mapEl && typeof mapEl === 'object' && 'value' in mapEl ? mapEl.value : mapEl

export const isPlaceInsideMapBounds = ({ mapEl, position } = {}) => {
  const mapElement = resolveMapElement(mapEl)
  const literal = toLatLngLiteral(position)
  if (!mapElement || !literal) return false

  const bounds = mapElement.innerMap?.getBounds?.()
  if (!bounds?.contains) return false

  return bounds.contains(literal)
}

export const focusMapOnPlacePosition = ({
  mapEl,
  position,
  getCurrentZoom,
  getInitialMapZoom,
  minZoom = 14,
  setMapViewport
} = {}) => {
  const mapElement = resolveMapElement(mapEl)
  const innerMap = mapElement?.innerMap
  const literal = toLatLngLiteral(position)
  if (!mapElement || !literal) return null

  mapElement.center = literal
  if (typeof innerMap?.panTo === 'function') {
    innerMap.panTo(literal)
  } else if (typeof innerMap?.setCenter === 'function') {
    innerMap.setCenter(literal)
  }

  const currentZoom = toFiniteNumber(typeof getCurrentZoom === 'function' ? getCurrentZoom() : null)
  const fallbackZoom = toFiniteNumber(typeof getInitialMapZoom === 'function' ? getInitialMapZoom() : null)
  const baseZoom = currentZoom ?? fallbackZoom ?? 12
  const requiredMinZoom = toFiniteNumber(minZoom) ?? 14
  const zoom = Math.max(baseZoom, requiredMinZoom)

  mapElement.zoom = zoom
  if (typeof innerMap?.setZoom === 'function') {
    innerMap.setZoom(zoom)
  }

  if (typeof setMapViewport === 'function') {
    setMapViewport({
      center: literal,
      zoom
    })
  }

  return {
    center: literal,
    zoom
  }
}
