import { ref, unref } from 'vue'
import { removeGoogleMapsListener } from './useRoutePlannerMapViewportBridge'
import { toLatLngLiteral } from '../services/placesShared.js'

const toValue = (value) => (typeof value === 'function' ? value() : unref(value))

export const useHoverMapCameraSession = ({
  mapEl,
  fitPaddingPx = 88
} = {}) => {
  const hoverCameraSessionActive = ref(false)
  let hoverCameraSnapshot = null
  let hoverCameraProgrammaticMove = false
  let mapDragStartListener = null
  let mapZoomChangedListener = null

  const getMapElement = () => toValue(mapEl)

  const captureCurrentMapCameraSnapshot = () => {
    const innerMap = getMapElement()?.innerMap
    if (!innerMap?.getCenter || !innerMap?.getZoom) return null

    const center = toLatLngLiteral(innerMap.getCenter())
    const zoom = Number(innerMap.getZoom())
    if (!center || !Number.isFinite(zoom)) return null

    return { center, zoom }
  }

  const isPlaceInsideCurrentMapBounds = (position) => {
    const literal = toLatLngLiteral(position)
    if (!literal) return true

    const bounds = getMapElement()?.innerMap?.getBounds?.()
    if (!bounds?.contains) return true

    return bounds.contains(literal)
  }

  const fitMapToIncludeHoveredPlace = (position) => {
    const literal = toLatLngLiteral(position)
    const innerMap = getMapElement()?.innerMap
    if (!literal || !innerMap) return
    if (!window.google?.maps?.LatLngBounds) return

    const currentBounds = innerMap.getBounds?.()
    if (!currentBounds?.getNorthEast || !currentBounds?.getSouthWest) return

    const northEast = currentBounds.getNorthEast()
    const southWest = currentBounds.getSouthWest()
    if (!northEast || !southWest) return

    const nextBounds = new window.google.maps.LatLngBounds()
    nextBounds.extend(northEast)
    nextBounds.extend(southWest)
    nextBounds.extend(literal)

    hoverCameraProgrammaticMove = true
    innerMap.fitBounds(nextBounds, fitPaddingPx)
  }

  const restoreMapFromHoverCameraSnapshot = () => {
    const snapshot = hoverCameraSnapshot
    if (!snapshot) {
      hoverCameraSessionActive.value = false
      hoverCameraProgrammaticMove = false
      return
    }

    const mapElement = getMapElement()
    const innerMap = mapElement?.innerMap
    hoverCameraProgrammaticMove = true

    if (mapElement) {
      mapElement.center = snapshot.center
      mapElement.zoom = snapshot.zoom
    }

    if (typeof innerMap?.panTo === 'function') {
      innerMap.panTo(snapshot.center)
    } else if (typeof innerMap?.setCenter === 'function') {
      innerMap.setCenter(snapshot.center)
    }

    if (Number.isFinite(snapshot.zoom) && typeof innerMap?.setZoom === 'function') {
      innerMap.setZoom(snapshot.zoom)
    }

    hoverCameraSnapshot = null
    hoverCameraSessionActive.value = false
  }

  const clearHoverPreview = ({ restore = false } = {}) => {
    if (restore) {
      restoreMapFromHoverCameraSnapshot()
      return
    }
    hoverCameraSessionActive.value = false
    hoverCameraSnapshot = null
    hoverCameraProgrammaticMove = false
  }

  const enterHoverPreview = (position) => {
    const literal = toLatLngLiteral(position)
    if (!literal) return
    if (isPlaceInsideCurrentMapBounds(literal)) return

    if (!hoverCameraSessionActive.value) {
      hoverCameraProgrammaticMove = false
      hoverCameraSnapshot = captureCurrentMapCameraSnapshot()
      hoverCameraSessionActive.value = Boolean(hoverCameraSnapshot)
    }
    if (!hoverCameraSessionActive.value) return

    fitMapToIncludeHoveredPlace(literal)
  }

  const leaveHoverPreview = ({ restore = true } = {}) => {
    if (!hoverCameraSessionActive.value) return
    if (restore) {
      restoreMapFromHoverCameraSnapshot()
      return
    }
    clearHoverPreview({ restore: false })
  }

  const consumeProgrammaticMoveFlag = () => {
    if (!hoverCameraProgrammaticMove) return false
    hoverCameraProgrammaticMove = false
    return true
  }

  const removeManualCancelListeners = () => {
    mapDragStartListener = removeGoogleMapsListener(mapDragStartListener)
    mapZoomChangedListener = removeGoogleMapsListener(mapZoomChangedListener)
  }

  const attachManualCancelListeners = () => {
    removeManualCancelListeners()
    const innerMap = getMapElement()?.innerMap
    if (!innerMap?.addListener) return

    mapDragStartListener = innerMap.addListener('dragstart', () => {
      if (!hoverCameraSessionActive.value) return
      clearHoverPreview({ restore: false })
    })

    mapZoomChangedListener = innerMap.addListener('zoom_changed', () => {
      if (!hoverCameraSessionActive.value) return
      if (hoverCameraProgrammaticMove) return
      clearHoverPreview({ restore: false })
    })
  }

  return {
    hoverCameraSessionActive,
    enterHoverPreview,
    leaveHoverPreview,
    clearHoverPreview,
    consumeProgrammaticMoveFlag,
    attachManualCancelListeners,
    removeManualCancelListeners
  }
}
