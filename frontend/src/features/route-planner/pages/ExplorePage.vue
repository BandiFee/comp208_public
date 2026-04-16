<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import LeftDock from '../components/LeftDock.vue'
import MapViewport from '../components/MapViewport.vue'
import ExplorePanel from '../components/ExplorePanel.vue'
import ExploreMobileNav from '../components/ExploreMobileNav.vue'
import CreateTripModal from '../components/CreateTripModal.vue'
import SaveToTripModal from '../components/SaveToTripModal.vue'
import ChatPickerOverlay from '../components/chat/ChatPickerOverlay.vue'
import MapPlacePopup from '../components/shared/MapPlacePopup.vue'
import RoutePlannerShellLayout from '../components/shared/RoutePlannerShellLayout.vue'
import { useMobileBottomNavInset } from '../composables/useMobileBottomNavInset'
import { useMobileViewportState } from '../composables/useMobileViewportState'
import { useRoutePlannerUiState } from '../composables/useRoutePlannerUiState'
import { useRoutePlannerMapViewportState } from '../composables/useRoutePlannerMapViewportState'
import { useCurrentLocationMapBridge } from '../composables/useCurrentLocationMapBridge'
import { useRoutePlannerMapViewportBridge } from '../composables/useRoutePlannerMapViewportBridge'
import { useHoverMapCameraSession } from '../composables/useHoverMapCameraSession'
import { useExplorePlaceSearch } from '../composables/useExplorePlaceSearch'
import { useTripSaveFlow } from '../composables/useTripSaveFlow'
import {
  dedupeSuggestions,
  mapPlaceDetailsFields as mapSharedPlaceDetailsFields,
  mapPredictions,
  normalizePlaceId,
  toLatLngLiteral
} from '../services/placesShared.js'
import {
  configureGoogleMapsApiLoader,
  loadGoogleMapsExtendedApiLoader
} from '../services/googleMapsLoader.js'
import {
  fetchNearby,
  fetchPlaceDetails as fetchProxyPlaceDetails,
  fetchReverseGeocode
} from '../services/mapsProxyApi.js'
import {
  getPhotoUrl,
  prefetchPhotoUrl,
  prefetchPhotoUrls,
  rememberPlacePhotoRef
} from '../services/photoCacheService.js'
import { resolveZoomFromViewport } from '../services/mapViewportMath'
import { focusMapOnPlacePosition, isPlaceInsideMapBounds } from '../services/mapPlaceFocus'
import { createNearbyPlaceTransforms } from '../services/nearbyPlacesTransforms.js'
import {
  pushRecentCity as pushStoredRecentCity,
  readRecentCities,
  RECENT_CITIES_STORAGE_KEY
} from '../services/recentCitiesStorage'
import { resolveTripCover } from '../services/tripCoverService'
import {
  EXPLORE_SEARCH_STATE_STORAGE_KEY,
  readExploreSearchState,
  writeExploreSearchState
} from '../services/exploreSearchStateStorage.js'
import { hasStorageKey } from '../services/storage/jsonStorage'
import {
  EXPLORE_VIEWPORT_STORAGE_KEY,
  MAX_TRIP_PLACES,
  TRIPS_GALLERY_STORAGE_KEY,
  clearLegacyPlannerStorage,
  collectAllTripPlaces,
  isTripPlannerStorageKey,
  resolveTripsEntryPath,
} from '../services/tripsStorageService'

const DEFAULT_GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
const DEFAULT_CITY_NAME = 'Current area'
const TOAST_DURATION_MS = 2000
const MAP_IDLE_REFRESH_DELAY_MS = 500
const SEARCH_REFRESH_DELAY_MS = 450
const CITY_SEARCH_DELAY_MS = 250
const NEARBY_BASE_RADIUS_DEFAULT_METERS = 5000
const NEARBY_NEXT_PAGE_DELAY_MS = 2200
const NEARBY_SEED_FETCH_CONCURRENCY = 2
const NEARBY_MAX_REQUEST_RADIUS_METERS = 50000
const NEARBY_MAX_PERSISTED_QUEUE_ENTRIES = 32
const NEARBY_PAGE_TOKEN_MAX_LENGTH = 4096
const NEARBY_COVERAGE_PROFILES = Object.freeze([
  { maxSpanExclusive: 2, rows: 3, cols: 3, radius: 12000, initialSeedCount: 1, maxRequests: 6 },
  { maxSpanExclusive: 8, rows: 4, cols: 4, radius: 20000, initialSeedCount: 2, maxRequests: 10 },
  { maxSpanExclusive: 20, rows: 5, cols: 5, radius: 35000, initialSeedCount: 3, maxRequests: 14 },
  {
    maxSpanExclusive: Number.POSITIVE_INFINITY,
    rows: 6,
    cols: 6,
    radius: 50000,
    initialSeedCount: 4,
    maxRequests: 16
  }
])
const NEARBY_REFRESH_CENTER_PRECISION = 4
const NEARBY_REFRESH_ZOOM_THRESHOLD = 0.75
const MAP_MANUAL_EXPLORE_MOVE_RATIO_THRESHOLD = 0.24
const MAP_MANUAL_EXPLORE_ZOOM_DELTA_THRESHOLD = 0.75
const CURRENT_LOCATION_MARKER_PULSE_DURATION_MS = 900
const ATTRACTION_FILTER_MIN_RESULTS = 12
const NO_ATTRACTIONS_FOUND_MESSAGE = 'No attractions found for this area.'
const EXPLORE_EMPTY_STATE_GUIDE_MESSAGE =
  'Search for a place, switch city, or use current location to start exploring.'
const PLACE_PHOTO_MAX_WIDTH = 640
const PLACE_PHOTO_MAX_HEIGHT = 480
const CITY_SUGGESTION_PHOTO_MAX_WIDTH = 200
const CITY_SUGGESTION_PHOTO_MAX_HEIGHT = 200
const CITY_SUGGESTION_IMAGE_CONCURRENCY = 1
const MAX_RECENT_CITIES = 8
const LOCATION_PICKER_ZOOM_MIN = 4
const LOCATION_PICKER_ZOOM_MAX = 14
const LOCATION_PICKER_ZOOM_FALLBACK = 12
const NEARBY_IMAGE_PREFETCH_LIMIT = 8
const SCROLL_STATE_PERSIST_DEBOUNCE_MS = 120
const PAGINATION_RECOVERY_TOAST_MESSAGE = 'Pagination expired, refreshing results...'
const router = useRouter()
const {
  dockExpanded,
  setDockExpanded,
  toggleDock,
  exploreMapPanelCollapsed,
  setExploreMapPanelCollapsed
} = useRoutePlannerUiState()

const props = defineProps({
  apiKey: { type: String, default: '' },
  mapId: { type: String, default: '' },
  center: {
    type: Object,
    default: () => ({ lat: 53.405876, lng: -2.965778 })
  },
  zoom: { type: Number, default: 12 },
  mapWidth: { type: [Number, String], default: '100%' },
  mapHeight: { type: [Number, String], default: '100dvh' }
})

const {
  mapCenter: sharedMapCenter,
  mapZoom: sharedMapZoom,
  setMapViewport
} = useRoutePlannerMapViewportState({
  defaultCenter: props.center,
  defaultZoom: props.zoom,
  storageKey: EXPLORE_VIEWPORT_STORAGE_KEY
})
const {
  isMobileViewport,
  viewportHeight: mobileViewportHeight,
  start: startMobileViewport,
  stop: stopMobileViewport
} = useMobileViewportState()
const {
  elementRef: mobileNavLayerEl,
  height: mobileNavHeight,
  start: startMobileNavInset,
  stop: stopMobileNavInset
} = useMobileBottomNavInset({
  enabled: isMobileViewport
})

const apiLoaderEl = ref(null)
const mapViewportEl = ref(null)
const explorePanelEl = ref(null)
const mobileSheetTop = ref(null)

const resolvedCenter = ref(sharedMapCenter.value || props.center)
const isLiveLocationPending = ref(false)
const chatPickerOpen = ref(false)
const chatPickerPrevDockExpanded = ref(null)
const panelCollapsed = computed({
  get: () => exploreMapPanelCollapsed.value,
  set: (value) => {
    setExploreMapPanelCollapsed(value)
  }
})
const shellClass = computed(() => [
  'map-shell',
  {
    'sidebar-collapsed': !isMobileViewport.value && panelCollapsed.value,
    'dock-collapsed': !isMobileViewport.value && !dockExpanded.value,
    'is-mobile': isMobileViewport.value
  }
])
const mobileNavActiveItem = computed(() => (chatPickerOpen.value ? 'chat' : 'explore'))
const isMobileNavVisible = computed(() => {
  if (!isMobileViewport.value) return false
  if (!Number.isFinite(mobileSheetTop.value) || !Number.isFinite(mobileViewportHeight.value) || mobileViewportHeight.value <= 0) {
    return true
  }
  return mobileSheetTop.value <= mobileViewportHeight.value - 180
})
const shouldCenterMobilePlacePopup = computed(
  () => isMobileViewport.value && openPlaceSource.value === 'explore-card'
)
const shouldShowMobileExploreAreaButton = computed(
  () =>
    isMobileViewport.value &&
    showExploreAreaButton.value &&
    Number.isFinite(mobileSheetTop.value) &&
    mobileSheetTop.value > 172
)
const mobileExploreAreaButtonStyle = computed(() => {
  if (!Number.isFinite(mobileSheetTop.value)) return null
  const top = Math.max(92, Math.trunc(mobileSheetTop.value - 58))
  return {
    top: `${top}px`,
    bottom: 'auto'
  }
})
const mobileMapControlsStyle = computed(() => {
  if (!isMobileViewport.value || !Number.isFinite(mobileSheetTop.value)) return null
  const top = Math.max(36, Math.trunc(mobileSheetTop.value - 148))
  return {
    top: `${top}px`,
    right: '12px',
    bottom: 'auto',
    alignItems: 'flex-end',
    gap: '8px'
  }
})
const shellStyle = computed(() => [
  mapSizeStyle.value,
  {
    '--mobile-nav-height': `${isMobileNavVisible.value ? mobileNavHeight.value : 0}px`
  }
])
const {
  mapEl,
  previewMarkerEl,
  mapLocatePulseEl,
  locationControlTitle,
  mapSizeStyle,
  getInitialMapZoom,
  syncMapViewportRefs,
  removeMapIdleListener,
  attachMapIdleListener,
  getCurrentMapZoom,
  setMapZoom,
  zoomInMap,
  zoomOutMap
} = useRoutePlannerMapViewportBridge({
  mapViewportEl,
  mapWidth: () => props.mapWidth,
  mapHeight: () => props.mapHeight,
  mapZoom: sharedMapZoom,
  defaultZoom: () => props.zoom,
  isLiveLocationPending,
  setMapViewport,
  resolvedCenter
})
const {
  currentLocation,
  currentLocationMarkerEl,
  clearCurrentLocationMarker: clearCurrentLocationMarkerBridge,
  fetchCurrentLocation,
  playLocationClickEffect
} = useCurrentLocationMapBridge({
  isLiveLocationPendingRef: isLiveLocationPending,
  mapEl,
  mapLocatePulseEl,
  setMapViewport,
  defaultZoom: () => props.zoom,
  markerClassName: 'current-location-marker explore-current-location-marker',
  onBeforeSetLocation: () => {
    hideExploreAreaButton()
  },
  onAfterSetLocation: (coords) => {
    resolvedCenter.value = coords

    if (pulseCurrentLocationMarkerOnNextFix) {
      playCurrentLocationMarkerPulse()
      pulseCurrentLocationMarkerOnNextFix = false
    }

    scheduleCityRefresh(120)
    scheduleNearbyPlacesRefresh(120)
  }
})

const places = ref([])
const exploreLoading = ref(false)
const exploreLoadingMore = ref(false)
const exploreHasMore = ref(false)
const exploreError = ref('')
const cityName = ref(DEFAULT_CITY_NAME)
const addedPlaceIds = ref([])
const toastMessage = ref('')
const showResetExploreConfirm = ref(false)
const showTripLimitModal = ref(false)
const tripLimitMessage = ref('')
const recentCities = ref([])
const nearbyPlacesPool = ref([])
const showExploreAreaButton = ref(false)
const forceShowExploreAreaButton = ref(false)
const hoveredPlaceId = ref('')
const isMapCameraSettled = ref(false)
const openPlaceId = ref('')
const openPlaceAnchorEl = ref(null)
const openPlaceSource = ref('')
const mapPopupRepositionKey = ref(0)

const addedPlaceIdSet = computed(
  () =>
    new Set(
      (Array.isArray(addedPlaceIds.value) ? addedPlaceIds.value : [])
        .map((value) => normalizePlaceId(value))
        .filter(Boolean)
    )
)

let nearbyRequestId = 0
let geocodeRequestId = 0
let nearbyRefreshTimer = null
let cityRefreshTimer = null
let toastTimer = null
let currentLocationMarkerPulseTimer = null
let pulseCurrentLocationMarkerOnNextFix = false
let pendingNearbyForceRefresh = false
const lastNearbySnapshot = ref(null)
let lastNearbyCoverageProfile = null
let activeNearbyPager = null
let nearbyExpansionQueue = []
let explorePlaceMarkersById = new Map()
let restoringExploreSearchState = false
let hideMarkersUntilReveal = false
let markerRevealRafId = null
let markerRevealNestedRafId = null
let pendingExplorePanelScrollTop = 0
let legacyPaginationBootstrapNeeded = false
let paginationFallbackRefreshInFlight = false
let explorePanelScrollRestoreTimers = []
let explorePanelScrollPersistTimer = null
let initialScrollRestorePending = false
let mapPopupAnchorSyncRafId = null
let mapPopupAnchorSyncNestedRafId = null

const emptyStateMessage = computed(() =>
  lastNearbySnapshot.value ? NO_ATTRACTIONS_FOUND_MESSAGE : EXPLORE_EMPTY_STATE_GUIDE_MESSAGE
)
const activePlaceCardId = computed(() => openPlaceId.value || hoveredPlaceId.value)
const openPlace = computed(() => {
  const normalizedPlaceId = normalizePlaceId(openPlaceId.value)
  if (!normalizedPlaceId) return null
  return (
    (Array.isArray(places.value) ? places.value : []).find(
      (place) => normalizePlaceId(place?.placeId || place?.id || '') === normalizedPlaceId
    ) || null
  )
})

const DEFAULT_MARKER_Z_INDEX = 1
const HOVERED_MARKER_Z_INDEX = 999
const HOVER_CAMERA_FIT_PADDING_PX = 88
const ADDED_PLACE_AUTO_FIT_PADDING_PX = 80
const ADDED_PLACE_SINGLE_FOCUS_MIN_ZOOM = 14
const {
  hoverCameraSessionActive,
  enterHoverPreview: enterHoverCameraPreview,
  leaveHoverPreview: leaveHoverCameraPreview,
  clearHoverPreview: clearHoverCameraSession,
  consumeProgrammaticMoveFlag,
  attachManualCancelListeners: attachHoverCameraManualListeners,
  removeManualCancelListeners: removeHoverCameraManualListeners
} = useHoverMapCameraSession({
  mapEl,
  fitPaddingPx: HOVER_CAMERA_FIT_PADDING_PX
})
const ATTRACTION_TYPE_ALLOWLIST = new Set([
  'tourist_attraction',
  'museum',
  'art_gallery',
  'amusement_park',
  'zoo',
  'aquarium',
  'park',
  'natural_feature',
  'church',
  'hindu_temple',
  'mosque',
  'synagogue'
])
const ATTRACTION_TYPE_WEIGHT = Object.freeze({
  tourist_attraction: 8,
  museum: 7,
  art_gallery: 7,
  natural_feature: 6,
  park: 5,
  amusement_park: 5,
  zoo: 5,
  aquarium: 5,
  church: 4,
  hindu_temple: 4,
  mosque: 4,
  synagogue: 4
})

const PLACE_TYPE_LABELS = {
  tourist_attraction: 'Attraction',
  museum: 'Museum',
  art_gallery: 'Art Gallery',
  park: 'Park',
  church: 'Church',
  stadium: 'Stadium',
  shopping_mall: 'Shopping Mall'
}

const focusSearchInput = () => {
  if (typeof explorePanelEl.value?.focusSearch === 'function') {
    explorePanelEl.value.focusSearch()
  }
}

const handleMobileSheetTopChange = (value) => {
  const parsed = Number(value)
  mobileSheetTop.value = Number.isFinite(parsed) ? parsed : null
}

const openTripsPage = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  router.push(resolveTripsEntryPath())
}

const handleDockToggle = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
    setDockExpanded(true)
    return
  }
  toggleDock()
}

const openChatPage = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
    return
  }
  chatPickerPrevDockExpanded.value = Boolean(dockExpanded.value)
  if (dockExpanded.value) {
    setDockExpanded(false)
  }
  chatPickerOpen.value = true
}

const openNewChatPage = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  router.push('/chat?new=1')
}

const closeChatPicker = () => {
  chatPickerOpen.value = false
  if (chatPickerPrevDockExpanded.value !== null) {
    setDockExpanded(chatPickerPrevDockExpanded.value)
    chatPickerPrevDockExpanded.value = null
  }
}

const enterChatFromPicker = (chatId) => {
  closeChatPicker()
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) {
    router.push('/chat')
    return
  }
  router.push(`/chat/${encodeURIComponent(normalizedChatId)}`)
}

const openExplorePanel = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  if (isMobileViewport.value && typeof explorePanelEl.value?.toggleMobileSheetFromNav === 'function') {
    explorePanelEl.value.toggleMobileSheetFromNav()
    return
  }
  if (!isMobileViewport.value) {
    panelCollapsed.value = false
  }
  nextTick(() => {
    focusSearchInput()
  })
}

const toggleExploreMapPanel = () => {
  if (isMobileViewport.value) return
  panelCollapsed.value = !panelCollapsed.value
  if (!panelCollapsed.value) {
    nextTick(() => {
      focusSearchInput()
    })
  }
}

const getMapSearchOrigin = () => {
  if (mapEl.value?.innerMap?.getCenter) {
    const center = mapEl.value.innerMap.getCenter()
    const literal = toLatLngLiteral(center)
    if (literal) return literal
  }
  if (resolvedCenter.value) return resolvedCenter.value
  if (currentLocation.value) return currentLocation.value
  return props.center
}

const hideExploreAreaButton = () => {
  forceShowExploreAreaButton.value = false
  showExploreAreaButton.value = false
}

const getAbsoluteLongitudeDelta = (fromLng, toLng) => {
  const from = Number(fromLng)
  const to = Number(toLng)
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0
  const raw = Math.abs(to - from)
  return raw > 180 ? 360 - raw : raw
}

const wrapLongitude = (value) => {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return 0
  return ((numeric + 540) % 360) - 180
}

const getMapBoundsLiteral = () => {
  const bounds = mapEl.value?.innerMap?.getBounds?.()
  if (!bounds?.getNorthEast || !bounds?.getSouthWest) return null
  const northEast = toLatLngLiteral(bounds.getNorthEast())
  const southWest = toLatLngLiteral(bounds.getSouthWest())
  if (!northEast || !southWest) return null
  return {
    north: Math.max(northEast.lat, southWest.lat),
    south: Math.min(northEast.lat, southWest.lat),
    east: northEast.lng,
    west: southWest.lng
  }
}

const getNormalizedGridBounds = () => {
  const bounds = getMapBoundsLiteral()
  if (!bounds) return null

  let east = Number(bounds.east)
  let west = Number(bounds.west)
  if (!Number.isFinite(east) || !Number.isFinite(west)) return null
  if (east < west) {
    east += 360
  }

  return {
    north: Number(bounds.north),
    south: Number(bounds.south),
    east,
    west
  }
}

const getCurrentMapSpanDegrees = () => {
  const bounds = mapEl.value?.innerMap?.getBounds?.()
  if (!bounds?.getNorthEast || !bounds?.getSouthWest) return null
  const northEast = toLatLngLiteral(bounds.getNorthEast())
  const southWest = toLatLngLiteral(bounds.getSouthWest())
  if (!northEast || !southWest) return null
  const latSpan = Math.max(Math.abs(northEast.lat - southWest.lat), 1e-6)
  const lngSpan = Math.max(getAbsoluteLongitudeDelta(northEast.lng, southWest.lng), 1e-6)
  return { latSpan, lngSpan }
}

const normalizeNearbyRadius = (value) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return NEARBY_BASE_RADIUS_DEFAULT_METERS
  return Math.min(NEARBY_MAX_REQUEST_RADIUS_METERS, Math.max(1, Math.trunc(parsed)))
}

const resolveNearbyCoverageProfile = (spanDegrees) => {
  const normalizedSpan = Number(spanDegrees)
  const safeSpan = Number.isFinite(normalizedSpan) && normalizedSpan > 0 ? normalizedSpan : 0
  const matchedProfile =
    NEARBY_COVERAGE_PROFILES.find((profile) => safeSpan < profile.maxSpanExclusive) ||
    NEARBY_COVERAGE_PROFILES[NEARBY_COVERAGE_PROFILES.length - 1]

  return {
    ...matchedProfile,
    rows: Math.max(1, Math.trunc(Number(matchedProfile.rows) || 1)),
    cols: Math.max(1, Math.trunc(Number(matchedProfile.cols) || 1)),
    radius: normalizeNearbyRadius(matchedProfile.radius),
    initialSeedCount: Math.max(1, Math.trunc(Number(matchedProfile.initialSeedCount) || 1)),
    maxRequests: Math.max(1, Math.trunc(Number(matchedProfile.maxRequests) || 1))
  }
}

const getDistanceScoreFromOrigin = (origin, target) => {
  const from = toLatLngLiteral(origin)
  const to = toLatLngLiteral(target)
  if (!from || !to) return Number.POSITIVE_INFINITY

  const latDelta = Math.abs(to.lat - from.lat)
  const lngDelta = getAbsoluteLongitudeDelta(from.lng, to.lng)
  const midLat = ((from.lat + to.lat) / 2) * (Math.PI / 180)
  const normalizedLng = lngDelta * Math.max(0.1, Math.abs(Math.cos(midLat)))
  return Math.sqrt(latDelta ** 2 + normalizedLng ** 2)
}

const getMapMoveRatio = (fromCenter, toCenter) => {
  if (!fromCenter || !toCenter) return 0
  const span = getCurrentMapSpanDegrees()
  if (!span) return 0
  const latDelta = Math.abs(Number(toCenter.lat) - Number(fromCenter.lat))
  const lngDelta = getAbsoluteLongitudeDelta(fromCenter.lng, toCenter.lng)
  if (!Number.isFinite(latDelta) || !Number.isFinite(lngDelta)) return 0
  return Math.max(latDelta / span.latSpan, lngDelta / span.lngSpan)
}

const shouldShowExploreAreaTrigger = ({ center, zoom }) => {
  const snapshot = lastNearbySnapshot.value
  if (!snapshot?.center || !center) return false
  if (exploreLoading.value || exploreLoadingMore.value) return false

  const normalizedQuery = normalizeLabelText(searchQuery.value).toLowerCase()
  if (normalizedQuery !== String(snapshot.query || '')) return false

  const movedRatio = getMapMoveRatio(snapshot.center, center)
  const zoomDelta = Math.abs((Number(zoom) || 0) - (Number(snapshot.zoom) || 0))
  return (
    movedRatio >= MAP_MANUAL_EXPLORE_MOVE_RATIO_THRESHOLD ||
    zoomDelta >= MAP_MANUAL_EXPLORE_ZOOM_DELTA_THRESHOLD
  )
}

const syncExploreAreaButtonState = ({ center, zoom }) => {
  if (forceShowExploreAreaButton.value) {
    showExploreAreaButton.value = true
    return
  }
  showExploreAreaButton.value = shouldShowExploreAreaTrigger({ center, zoom })
}

const normalizeLabelText = (value) => String(value || '').replace(/\s+/g, ' ').trim()

const stripLeadingPlaceName = (address, placeName) => {
  const normalizedAddress = normalizeLabelText(address)
  const normalizedPlaceName = normalizeLabelText(placeName)
  if (!normalizedAddress || !normalizedPlaceName) return normalizedAddress

  const lowerAddress = normalizedAddress.toLowerCase()
  const lowerPlaceName = normalizedPlaceName.toLowerCase()
  if (!lowerAddress.startsWith(lowerPlaceName)) return normalizedAddress

  return normalizedAddress.slice(normalizedPlaceName.length).replace(/^[,\s-]+/, '').trim()
}

const shortenAddressText = (address, maxSegments = 2) => {
  const segments = normalizeLabelText(address)
    .split(',')
    .map((segment) => segment.trim())
    .filter(Boolean)
  if (!segments.length) return ''
  const count = Math.max(1, Number(maxSegments) || 2)
  return segments.slice(0, count).join(', ')
}

const extractAddressFromSuggestion = (suggestion) => {
  const description = normalizeLabelText(suggestion?.description)
  const primary = normalizeLabelText(suggestion?.primary)
  if (!description) return normalizeLabelText(suggestion?.secondary)
  if (!primary) return description
  if (!description.toLowerCase().startsWith(primary.toLowerCase())) return description
  return description.slice(primary.length).replace(/^[,\s-]+/, '').trim()
}

const buildSearchQueryFromSuggestion = (suggestion, place) => {
  const placeName = normalizeLabelText(place?.name || suggestion?.primary)
  const formattedAddress = stripLeadingPlaceName(place?.formatted_address, placeName)
  const suggestedAddress = stripLeadingPlaceName(extractAddressFromSuggestion(suggestion), placeName)
  const secondaryAddress = stripLeadingPlaceName(suggestion?.secondary, placeName)
  const shortAddress =
    shortenAddressText(formattedAddress, 2) ||
    shortenAddressText(suggestedAddress, 2) ||
    shortenAddressText(secondaryAddress, 2)

  if (placeName && shortAddress) return `${placeName}, ${shortAddress}`
  if (placeName) return placeName
  if (shortAddress) return shortAddress
  return normalizeLabelText(suggestion?.description)
}

const openTripLimitModalForTrip = (tripId) => {
  const normalizedTripId = String(tripId || '').trim()
  const targetTrip = galleryTrips.value.find((trip) => trip.id === normalizedTripId) || null
  tripLimitMessage.value = `${targetTrip?.name || 'This trip'} already has ${MAX_TRIP_PLACES} places. Remove one before adding another.`
  showTripLimitModal.value = true
}

const closeTripLimitModal = () => {
  showTripLimitModal.value = false
  tripLimitMessage.value = ''
}

const formatExploreMarkerLabel = (label) => {
  const normalized = String(label || '').trim()
  if (!normalized) return 'Location'
  if (normalized.length <= 24) return normalized
  return `${normalized.slice(0, 23)}…`
}

const buildExplorePlaceMarkerContent = (label) => {
  const markerContent = document.createElement('div')
  markerContent.className = 'explore-place-marker'

  const anchor = document.createElement('span')
  anchor.className = 'explore-place-marker-anchor'
  anchor.setAttribute('aria-hidden', 'true')

  const text = document.createElement('span')
  text.className = 'explore-place-marker-label'
  text.textContent = formatExploreMarkerLabel(label)

  const dot = document.createElement('span')
  dot.className = 'explore-place-marker-dot'
  dot.textContent = '+'

  markerContent.appendChild(dot)
  markerContent.appendChild(anchor)
  markerContent.appendChild(text)
  return markerContent
}

const clearMapPopupAnchorSyncFrames = () => {
  if (mapPopupAnchorSyncRafId) {
    cancelAnimationFrame(mapPopupAnchorSyncRafId)
    mapPopupAnchorSyncRafId = null
  }
  if (mapPopupAnchorSyncNestedRafId) {
    cancelAnimationFrame(mapPopupAnchorSyncNestedRafId)
    mapPopupAnchorSyncNestedRafId = null
  }
}

const closeExplorePlacePopup = () => {
  clearMapPopupAnchorSyncFrames()
  openPlaceId.value = ''
  openPlaceAnchorEl.value = null
  openPlaceSource.value = ''
}

const resolveExploreMarkerAnchorEl = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return null
  const markerEl = explorePlaceMarkersById.get(normalizedPlaceId)
  if (!(markerEl instanceof HTMLElement)) return null
  return markerEl.querySelector('.explore-place-marker-anchor') || markerEl
}

const syncExplorePlacePopupAnchor = (placeId = openPlaceId.value, fallbackAnchorEl = null) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) {
    openPlaceAnchorEl.value = null
    return
  }

  openPlaceAnchorEl.value =
    resolveExploreMarkerAnchorEl(normalizedPlaceId) ||
    (fallbackAnchorEl instanceof HTMLElement ? fallbackAnchorEl : null)
  mapPopupRepositionKey.value += 1
}

const queueExplorePlacePopupAnchorSync = (placeId = openPlaceId.value, fallbackAnchorEl = null) => {
  clearMapPopupAnchorSyncFrames()
  mapPopupAnchorSyncRafId = requestAnimationFrame(() => {
    mapPopupAnchorSyncRafId = null
    mapPopupAnchorSyncNestedRafId = requestAnimationFrame(() => {
      mapPopupAnchorSyncNestedRafId = null
      syncExplorePlacePopupAnchor(placeId, fallbackAnchorEl)
    })
  })
}

const openExplorePlacePopup = (place, { source = '', anchorEl = null } = {}) => {
  const normalizedPlaceId = normalizePlaceId(place?.placeId || place?.id || '')
  if (!normalizedPlaceId) return

  openPlaceId.value = normalizedPlaceId
  openPlaceSource.value = String(source || '').trim()
  syncExplorePlacePopupAnchor(normalizedPlaceId, anchorEl)
  queueExplorePlacePopupAnchorSync(normalizedPlaceId, anchorEl)
}

const applyExploreMarkerVisualState = (markerEl, { placeId = '', isHovered = false, isOpen = false } = {}) => {
  if (!markerEl) return
  const markerContent = markerEl.querySelector('.explore-place-marker')
  if (!markerContent) return
  const normalizedPlaceId = normalizePlaceId(placeId)
  const isAdded = normalizedPlaceId ? addedPlaceIdSet.value.has(normalizedPlaceId) : false
  const isHighlighted = Boolean(isHovered || isOpen || isAdded)

  markerContent.classList.toggle('is-added', isAdded)
  markerContent.classList.toggle('is-hovered', Boolean(isHovered))
  markerContent.classList.toggle('is-open', Boolean(isOpen))
  const nextZIndex = isHighlighted ? HOVERED_MARKER_Z_INDEX : DEFAULT_MARKER_Z_INDEX
  markerEl.style.zIndex = String(nextZIndex)
  markerEl.setAttribute('z-index', String(nextZIndex))
  if ('zIndex' in markerEl) {
    markerEl.zIndex = nextZIndex
  }
}

const applyAllExploreMarkerStates = () => {
  for (const [placeId, markerEl] of explorePlaceMarkersById.entries()) {
    applyExploreMarkerVisualState(markerEl, {
      placeId,
      isHovered: placeId === hoveredPlaceId.value,
      isOpen: placeId === openPlaceId.value
    })
  }
}

const focusMapToAllExplorePlaces = () => {
  const innerMap = mapEl.value?.innerMap
  if (!innerMap || !mapEl.value) return

  const placePositions = (Array.isArray(places.value) ? places.value : [])
    .map((item) => toLatLngLiteral(item?.position))
    .filter(Boolean)
  if (!placePositions.length) return

  clearHoverCameraSession({ restore: false })
  hideExploreAreaButton()

  if (placePositions.length === 1) {
    focusMapOnPlacePosition({
      mapEl,
      position: placePositions[0],
      getCurrentZoom: getCurrentMapZoom,
      getInitialMapZoom,
      minZoom: ADDED_PLACE_SINGLE_FOCUS_MIN_ZOOM,
      setMapViewport
    })
    return
  }

  if (!window.google?.maps?.LatLngBounds) return
  const bounds = new window.google.maps.LatLngBounds()
  for (const position of placePositions) {
    bounds.extend(position)
  }
  innerMap.fitBounds(bounds, ADDED_PLACE_AUTO_FIT_PADDING_PX)
}

const scrollExplorePanelToPlace = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return

  const scrollToPlace = () => {
    if (typeof explorePanelEl.value?.scrollToPlace === 'function') {
      explorePanelEl.value.scrollToPlace(normalizedPlaceId)
    }
  }

  if (panelCollapsed.value) {
    panelCollapsed.value = false
    nextTick(() => {
      scrollToPlace()
    })
    return
  }

  scrollToPlace()
}

const collapseExplorePanelForMapPlace = () => {
  if (!isMobileViewport.value) return
  if (typeof explorePanelEl.value?.collapseMobileSheet === 'function') {
    explorePanelEl.value.collapseMobileSheet()
  }
}

const handleExploreMarkerClick = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return
  const place = (Array.isArray(places.value) ? places.value : []).find(
    (item) => normalizePlaceId(item?.placeId || item?.id || '') === normalizedPlaceId
  )
  if (!place) return
  clearHoverCameraSession({ restore: false })
  setHoveredPlaceId(normalizedPlaceId)
  openExplorePlacePopup(place, {
    source: 'explore-marker',
    anchorEl: resolveExploreMarkerAnchorEl(normalizedPlaceId)
  })
  if (isMobileViewport.value) {
    collapseExplorePanelForMapPlace()
    return
  }
  scrollExplorePanelToPlace(normalizedPlaceId)
}

const attachExploreMarkerInteractions = ({ markerEl, markerContent, placeId }) => {
  if (!markerEl || !markerContent || !placeId) return

  markerEl.setAttribute('gmp-clickable', '')

  markerContent.addEventListener('mouseenter', () => {
    setHoveredPlaceId(placeId)
  })

  markerContent.addEventListener('mouseleave', () => {
    if (hoveredPlaceId.value === placeId) {
      setHoveredPlaceId('')
    }
  })

  markerContent.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    handleExploreMarkerClick(placeId)
  })
}

const setHoveredPlaceId = (nextId) => {
  const normalizedNextId = normalizePlaceId(String(nextId || ''))
  const normalizedCurrentId = normalizePlaceId(String(hoveredPlaceId.value || ''))
  if (normalizedCurrentId === normalizedNextId) return

  if (normalizedCurrentId) {
    const previousMarker = explorePlaceMarkersById.get(normalizedCurrentId)
    applyExploreMarkerVisualState(previousMarker, {
      placeId: normalizedCurrentId,
      isHovered: false,
      isOpen: normalizedCurrentId === openPlaceId.value
    })
  }

  hoveredPlaceId.value = normalizedNextId || ''

  if (normalizedNextId) {
    const nextMarker = explorePlaceMarkersById.get(normalizedNextId)
    applyExploreMarkerVisualState(nextMarker, {
      placeId: normalizedNextId,
      isHovered: true,
      isOpen: normalizedNextId === openPlaceId.value
    })
  }
}

const clearExplorePlaceMarkers = () => {
  for (const marker of explorePlaceMarkersById.values()) {
    marker.remove()
  }
  explorePlaceMarkersById = new Map()
  hoveredPlaceId.value = ''
  closeExplorePlacePopup()
}

const applyExploreMarkerVisibility = (markerEl) => {
  if (!markerEl) return
  markerEl.style.visibility = hideMarkersUntilReveal ? 'hidden' : 'visible'
}

const clearMarkerRevealFrames = () => {
  if (markerRevealRafId) {
    cancelAnimationFrame(markerRevealRafId)
    markerRevealRafId = null
  }
  if (markerRevealNestedRafId) {
    cancelAnimationFrame(markerRevealNestedRafId)
    markerRevealNestedRafId = null
  }
}

const revealExploreMarkersAfterLayout = () => {
  clearMarkerRevealFrames()
  markerRevealRafId = requestAnimationFrame(() => {
    markerRevealRafId = null
    markerRevealNestedRafId = requestAnimationFrame(() => {
      markerRevealNestedRafId = null
      hideMarkersUntilReveal = false
      for (const marker of explorePlaceMarkersById.values()) {
        applyExploreMarkerVisibility(marker)
      }
    })
  })
}

const syncExplorePlaceMarkers = (explorePlaces = []) => {
  if (!isMapCameraSettled.value) return
  if (!mapEl.value) return

  const nextById = new Map()
  for (const place of Array.isArray(explorePlaces) ? explorePlaces : []) {
    const placeId = normalizePlaceId(place?.placeId || place?.id || '')
    const position = toLatLngLiteral(place?.position)
    if (!placeId || !position) continue
    nextById.set(placeId, {
      placeId,
      label: String(place?.title || ''),
      position
    })
  }

  for (const [placeId, marker] of explorePlaceMarkersById.entries()) {
    if (nextById.has(placeId)) continue
    marker.remove()
    explorePlaceMarkersById.delete(placeId)
  }

  for (const place of nextById.values()) {
    const existingMarker = explorePlaceMarkersById.get(place.placeId)
    if (existingMarker) {
      existingMarker.position = place.position
      existingMarker.title = place.label
      applyExploreMarkerVisibility(existingMarker)
      const labelEl = existingMarker.querySelector('.explore-place-marker-label')
      if (labelEl) {
        labelEl.textContent = formatExploreMarkerLabel(place.label)
      }
      applyExploreMarkerVisualState(existingMarker, {
        placeId: place.placeId,
        isHovered: place.placeId === hoveredPlaceId.value,
        isOpen: place.placeId === openPlaceId.value
      })
      continue
    }

    const markerEl = document.createElement('gmp-advanced-marker')
    markerEl.title = place.label
    markerEl.position = place.position
    markerEl.setAttribute('anchor-left', '-50%')
    markerEl.setAttribute('anchor-top', '-50%')
    const markerContent = buildExplorePlaceMarkerContent(place.label)
    attachExploreMarkerInteractions({
      markerEl,
      markerContent,
      placeId: place.placeId
    })
    markerEl.appendChild(markerContent)
    applyExploreMarkerVisibility(markerEl)
    applyExploreMarkerVisualState(markerEl, {
      placeId: place.placeId,
      isHovered: place.placeId === hoveredPlaceId.value,
      isOpen: place.placeId === openPlaceId.value
    })
    mapEl.value.appendChild(markerEl)
    explorePlaceMarkersById.set(place.placeId, markerEl)
  }

  if (hoveredPlaceId.value && !nextById.has(hoveredPlaceId.value)) {
    setHoveredPlaceId('')
  }

  if (openPlaceId.value && !nextById.has(openPlaceId.value)) {
    closeExplorePlacePopup()
  } else if (openPlaceId.value) {
    syncExplorePlacePopupAnchor()
  }

  if (hideMarkersUntilReveal) {
    revealExploreMarkersAfterLayout()
  }
}

const syncAddedPlacesFromTrips = () => {
  const tripPlaces = collectAllTripPlaces()
  const sourceIds = new Set(
    tripPlaces
      .map((item) => normalizePlaceId(item?.placeId || item?.id || ''))
      .filter(Boolean)
  )
  addedPlaceIds.value = [...sourceIds]
  syncExplorePlaceMarkers(places.value)
}

const handleCardHoverEnter = (card) => {
  if (isMobileViewport.value) return
  const placeId = normalizePlaceId(card?.placeId || card?.id || '')
  if (!placeId) return
  setHoveredPlaceId(placeId)
  enterHoverCameraPreview(card?.position)
}

const handleCardHoverLeave = (card) => {
  if (isMobileViewport.value) return
  const placeId = normalizePlaceId(card?.placeId || card?.id || '')
  if (!placeId || placeId !== hoveredPlaceId.value) return
  setHoveredPlaceId('')
  leaveHoverCameraPreview({ restore: true })
}

const handleCardSelect = (card) => {
  const placeId = normalizePlaceId(card?.placeId || card?.id || '')
  if (!placeId) return
  setHoveredPlaceId(placeId)
  clearHoverCameraSession({ restore: false })
  const position = toLatLngLiteral(card?.position)
  if (position && mapEl.value && !isPlaceInsideMapBounds({ mapEl, position })) {
    mapEl.value.center = position
    if (typeof mapEl.value.innerMap?.panTo === 'function') {
      mapEl.value.innerMap.panTo(position)
    } else if (typeof mapEl.value.innerMap?.setCenter === 'function') {
      mapEl.value.innerMap.setCenter(position)
    }
    setMapViewport({
      center: position
    })
  }
  openExplorePlacePopup(card, {
    source: 'explore-card'
  })
}

const loadRecentCities = () => {
  recentCities.value = readRecentCities({ maxItems: MAX_RECENT_CITIES })
}

const pushRecentCity = (item) => {
  recentCities.value = pushStoredRecentCity(item, { maxItems: MAX_RECENT_CITIES })
}

const showToast = (message) => {
  const normalized = String(message || '').trim()
  if (!normalized) return
  toastMessage.value = normalized
  if (toastTimer) {
    clearTimeout(toastTimer)
  }
  toastTimer = setTimeout(() => {
    toastMessage.value = ''
    toastTimer = null
  }, TOAST_DURATION_MS)
}

const prefetchPlaceCardImage = (card) => {
  const imageUrl = String(card?.image || '').trim()
  if (!imageUrl) return
  void prefetchPhotoUrl(imageUrl)
}

const {
  showSaveToTripModal,
  showCreateTripModal: showCreateTripModalFromSave,
  createTripRequestInFlight,
  activeTripIdInSaveModal,
  galleryTrips,
  addedTripIdsForPendingCard,
  syncTripsGallery,
  closeSaveToTripModal,
  openSaveToTripModalForPlace,
  openCreateTripFromSave,
  closeCreateTripModal: closeCreateTripModalFromSave,
  toggleTripActionsInSaveModal,
  savePendingPlaceToTrip,
  removePlaceFromTripInSaveModal,
  submitCreateTrip: submitCreateTripFromSave
} = useTripSaveFlow({
  resolveTripCover,
  showToast,
  onTripLimit: ({ tripId }) => {
    openTripLimitModalForTrip(tripId)
  },
  onPlaceSaved: ({ placeCard, result }) => {
    syncAddedPlacesFromTrips()
    if (result.added || result.imageUpdated) {
      prefetchPlaceCardImage(placeCard)
    }
    if (result.added) {
      focusMapToAllExplorePlaces()
    }
  },
  onPlaceRemoved: () => {
    syncAddedPlacesFromTrips()
  },
  onTripCreated: ({ hadPendingPlace, placeCard, saveResult }) => {
    if (hadPendingPlace) {
      syncAddedPlacesFromTrips()
    }
    if (saveResult?.added || saveResult?.imageUpdated) {
      prefetchPlaceCardImage(placeCard)
    }
    if (saveResult?.added) {
      focusMapToAllExplorePlaces()
    }
  }
})

const {
  dedupeExplorePlaces,
  rankNearbyPlaces,
  sortNearbyPlacesByQuality,
  filterAttractionPlacesWithStages,
  mergePlacesKeepingDisplayedOrder,
  normalizeNearbyResult
} = createNearbyPlaceTransforms({
  placeTypeLabels: PLACE_TYPE_LABELS,
  attractionTypeAllowlist: ATTRACTION_TYPE_ALLOWLIST,
  attractionTypeWeight: ATTRACTION_TYPE_WEIGHT,
  normalizePlaceId,
  toLatLngLiteral,
  buildPhotoProxyUrl: getPhotoUrl,
  placePhotoMaxWidth: PLACE_PHOTO_MAX_WIDTH,
  placePhotoMaxHeight: PLACE_PHOTO_MAX_HEIGHT,
  attractionFilterMinResults: ATTRACTION_FILTER_MIN_RESULTS
})

const buildNearbyExpansionRequests = ({ origin, baseRequest, coverageProfile }) => {
  if (!origin) return []
  const profile = coverageProfile || resolveNearbyCoverageProfile(0)
  const shared = {}
  if (typeof baseRequest?.keyword === 'string' && baseRequest.keyword.trim()) {
    shared.keyword = baseRequest.keyword.trim()
  }
  if (typeof baseRequest?.type === 'string' && baseRequest.type.trim()) {
    shared.type = baseRequest.type.trim()
  }

  const requestRadius = normalizeNearbyRadius(baseRequest?.radius ?? profile.radius)
  const maxRequests = Math.max(1, Math.trunc(Number(profile?.maxRequests) || 1))
  const rowCount = Math.max(1, Math.trunc(Number(profile?.rows) || 1))
  const colCount = Math.max(1, Math.trunc(Number(profile?.cols) || 1))

  const buildRequestKey = (location, radius) => {
    const normalizedLocation = toLatLngLiteral(location)
    const normalizedRadius = Math.max(1, Math.trunc(Number(radius) || 0))
    if (!normalizedLocation || !normalizedRadius) return ''
    return `${normalizedLocation.lat.toFixed(5)}:${normalizedLocation.lng.toFixed(
      5
    )}:${normalizedRadius}:${shared.keyword || ''}:${shared.type || ''}`
  }

  const seenRequestKeys = new Set()
  const requests = []
  const pushRequest = (location, radius = requestRadius) => {
    const normalizedLocation = toLatLngLiteral(location)
    const normalizedRadius = normalizeNearbyRadius(radius)
    if (!normalizedLocation || !normalizedRadius) return

    const key = buildRequestKey(normalizedLocation, normalizedRadius)
    if (!key || seenRequestKeys.has(key)) return
    seenRequestKeys.add(key)

    requests.push({
      location: normalizedLocation,
      radius: normalizedRadius,
      ...shared
    })
  }

  pushRequest(toLatLngLiteral(baseRequest?.location) || origin, requestRadius)

  const bounds = getNormalizedGridBounds()
  if (bounds) {
    const latStep = (bounds.north - bounds.south) / rowCount
    const lngStep = (bounds.east - bounds.west) / colCount
    const gridRequests = []

    for (let row = 0; row < rowCount; row += 1) {
      for (let col = 0; col < colCount; col += 1) {
        const centerLat = bounds.south + latStep * (row + 0.5)
        const centerLng = wrapLongitude(bounds.west + lngStep * (col + 0.5))
        const location = { lat: centerLat, lng: centerLng }
        gridRequests.push({
          location,
          distanceScore: getDistanceScoreFromOrigin(origin, location)
        })
      }
    }

    gridRequests
      .sort((left, right) => left.distanceScore - right.distanceScore)
      .forEach((item) => {
        pushRequest(item.location, requestRadius)
      })
  }

  return requests.slice(0, maxRequests)
}

const normalizeNearbyPageToken = (value) =>
  String(value || '')
    .trim()
    .slice(0, NEARBY_PAGE_TOKEN_MAX_LENGTH)

const normalizeNearbyRequestPayload = (request) => {
  if (!request || typeof request !== 'object' || Array.isArray(request)) return null
  const location = toLatLngLiteral(request.location)
  const radius = normalizeNearbyRadius(request.radius)
  if (!location || !radius) return null

  const keyword = normalizeLabelText(request.keyword)
  const type = normalizeLabelText(request.type)
  return {
    location,
    radius,
    ...(keyword ? { keyword } : {}),
    ...(type ? { type } : {})
  }
}

const createNearbyQueueEntry = (request, { nextPageToken = '' } = {}) => {
  const normalizedRequest = normalizeNearbyRequestPayload(request)
  if (!normalizedRequest) return null
  return {
    request: normalizedRequest,
    nextPageToken: normalizeNearbyPageToken(nextPageToken)
  }
}

const normalizeNearbyQueueEntry = (entry) => {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
  return createNearbyQueueEntry(entry.request || entry, {
    nextPageToken: entry.nextPageToken
  })
}

const buildNearbyPaginationSnapshot = () => {
  const activeEntry = normalizeNearbyQueueEntry(
    typeof activeNearbyPager?.snapshot === 'function' ? activeNearbyPager.snapshot() : null
  )
  const expansionQueue = nearbyExpansionQueue
    .map((entry) => normalizeNearbyQueueEntry(entry))
    .filter(Boolean)
    .slice(0, NEARBY_MAX_PERSISTED_QUEUE_ENTRIES)

  return {
    activeEntry,
    expansionQueue
  }
}

const syncExploreHasMore = ({ pagerHasNext = false } = {}) => {
  exploreHasMore.value = Boolean(pagerHasNext || nearbyExpansionQueue.length > 0)
}

const clearActiveNearbyPager = ({ persist = true } = {}) => {
  if (activeNearbyPager && typeof activeNearbyPager.dispose === 'function') {
    activeNearbyPager.dispose()
  }
  activeNearbyPager = null
  nearbyExpansionQueue = []
  exploreHasMore.value = false
  exploreLoadingMore.value = false
  legacyPaginationBootstrapNeeded = false
  if (persist && !restoringExploreSearchState) {
    persistExploreSearchState()
  }
}

const createNearbyPager = (request, { nextPageToken: initialNextPageToken = '' } = {}) => {
  const baseRequest = normalizeNearbyRequestPayload(request)
  if (!baseRequest) {
    throw new Error('Invalid nearby pager request')
  }

  let disposed = false
  let nextPageToken = normalizeNearbyPageToken(initialNextPageToken)
  let nextPageTimer = null

  const runRequest = async (payload) => {
    if (disposed) {
      throw new Error('Nearby pager disposed')
    }
    const data = await fetchNearby(payload)
    if (disposed) {
      throw new Error('Nearby pager disposed')
    }
    const results = Array.isArray(data?.places) ? data.places : []
    nextPageToken = normalizeNearbyPageToken(data?.nextPageToken)

    return {
      results,
      hasNextPage: Boolean(nextPageToken)
    }
  }

  const loadFirstPage = () => runRequest(baseRequest)

  const loadNextPage = async () => {
    if (!nextPageToken) {
      return Promise.resolve({ results: [], hasNextPage: false })
    }

    await new Promise((resolve, reject) => {
      nextPageTimer = window.setTimeout(() => {
        nextPageTimer = null
        if (disposed) {
          reject(new Error('Nearby pager disposed'))
          return
        }
        resolve()
      }, NEARBY_NEXT_PAGE_DELAY_MS)
    })

    return runRequest({
      ...baseRequest,
      pageToken: nextPageToken
    })
  }

  const dispose = () => {
    disposed = true
    if (nextPageTimer) {
      clearTimeout(nextPageTimer)
      nextPageTimer = null
    }
    nextPageToken = ''
  }

  return {
    loadFirstPage,
    loadNextPage,
    hasNextPage: () => Boolean(nextPageToken),
    snapshot: () =>
      createNearbyQueueEntry(baseRequest, {
        nextPageToken
      }),
    dispose
  }
}

const restoreNearbyPaginationSnapshot = (paginationSnapshot) => {
  const source =
    paginationSnapshot && typeof paginationSnapshot === 'object' && !Array.isArray(paginationSnapshot)
      ? paginationSnapshot
      : {}
  const restoredActiveEntry = normalizeNearbyQueueEntry(source.activeEntry)
  const restoredExpansionQueue = (Array.isArray(source.expansionQueue) ? source.expansionQueue : [])
    .map((entry) => normalizeNearbyQueueEntry(entry))
    .filter(Boolean)
    .slice(0, NEARBY_MAX_PERSISTED_QUEUE_ENTRIES)

  if (activeNearbyPager && typeof activeNearbyPager.dispose === 'function') {
    activeNearbyPager.dispose()
  }

  try {
    activeNearbyPager = restoredActiveEntry
      ? createNearbyPager(restoredActiveEntry.request, {
          nextPageToken: restoredActiveEntry.nextPageToken
        })
      : null
  } catch (error) {
    console.warn('Failed to restore nearby pagination pager state', error)
    activeNearbyPager = null
  }

  nearbyExpansionQueue = restoredExpansionQueue
  syncExploreHasMore({ pagerHasNext: Boolean(activeNearbyPager?.hasNextPage?.()) })
}

const applyNearbyPlaces = ({ origin }) => {
  const unique = dedupeExplorePlaces(nearbyPlacesPool.value)
  const targetMinimum = Math.max(
    1,
    Math.min(
      ATTRACTION_FILTER_MIN_RESULTS,
      Math.max(4, Math.trunc(Number(lastNearbyCoverageProfile?.initialSeedCount || 1)) * 2)
    )
  )
  const filtered = filterAttractionPlacesWithStages(unique, targetMinimum)
  const ranked = sortNearbyPlacesByQuality(rankNearbyPlaces(filtered))

  nearbyPlacesPool.value = ranked
  places.value = mergePlacesKeepingDisplayedOrder(ranked, places.value)
  syncExplorePlaceMarkers(places.value)

  const imageUrls = places.value
    .map((item) => String(item?.image || '').trim())
    .filter(Boolean)
    .slice(0, NEARBY_IMAGE_PREFETCH_LIMIT)
  if (imageUrls.length) {
    void prefetchPhotoUrls(imageUrls)
  }

  if (!origin) return
  // Keep snapshot center stable for pagination consistency.
  lastNearbySnapshot.value = {
    ...(lastNearbySnapshot.value || {}),
    center: origin
  }
}

const startNearbySearchPager = async (queueEntry, requestId) => {
  const normalizedEntry = normalizeNearbyQueueEntry(queueEntry)
  const request = normalizedEntry?.request
  if (!request) return null

  const pager = createNearbyPager(request, {
    nextPageToken: normalizedEntry.nextPageToken
  })
  const firstPage = normalizedEntry.nextPageToken
    ? await pager.loadNextPage()
    : await pager.loadFirstPage()
  if (requestId !== nearbyRequestId) {
    pager.dispose()
    return null
  }
  if (activeNearbyPager && activeNearbyPager !== pager) {
    activeNearbyPager.dispose()
  }
  activeNearbyPager = pager
  return firstPage
}

const fetchNearbyFirstPage = async (request) => {
  const data = await fetchNearby(request)
  const results = Array.isArray(data?.places) ? data.places : []
  const nextPageToken = normalizeNearbyPageToken(data?.nextPageToken)

  return {
    request,
    results,
    nextPageToken,
    hasNextPage: Boolean(nextPageToken)
  }
}

const runNearbySeedRequests = async (requests = [], requestId) => {
  const normalizedRequests = Array.isArray(requests) ? requests : []
  if (!normalizedRequests.length) return []

  const queue = normalizedRequests.map((request, index) => ({ request, index }))
  const pages = []
  const workerCount = Math.min(NEARBY_SEED_FETCH_CONCURRENCY, queue.length)

  const workers = Array.from({ length: workerCount }, async () => {
    while (queue.length) {
      if (requestId !== nearbyRequestId) return

      const next = queue.shift()
      if (!next?.request) continue

      try {
        const page = await fetchNearbyFirstPage(next.request)
        if (requestId !== nearbyRequestId) return
        pages.push({
          ...page,
          seedIndex: next.index
        })
      } catch (error) {
        console.warn('Seed nearby request failed', error)
      }
    }
  })

  await Promise.all(workers)
  return pages.sort((left, right) => left.seedIndex - right.seedIndex)
}

const shouldSkipNearbyRefresh = ({ center, query, zoom, force }) => {
  if (force || !lastNearbySnapshot.value) {
    return false
  }
  const previous = lastNearbySnapshot.value
  if (previous.query !== query) {
    return false
  }

  const zoomDelta = Math.abs((Number(zoom) || 0) - (Number(previous.zoom) || 0))
  const buildCenterSnapshotKey = (value) => {
    const lat = Number(value?.lat)
    const lng = Number(value?.lng)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return ''
    return `${lat.toFixed(NEARBY_REFRESH_CENTER_PRECISION)}:${lng.toFixed(
      NEARBY_REFRESH_CENTER_PRECISION
    )}`
  }
  const previousCenterKey = buildCenterSnapshotKey(previous.center)
  const nextCenterKey = buildCenterSnapshotKey(center)
  if (!previousCenterKey || !nextCenterKey) {
    return false
  }
  return previousCenterKey === nextCenterKey && zoomDelta < NEARBY_REFRESH_ZOOM_THRESHOLD
}

const loadNearbyPlaces = async ({ force = false } = {}) => {
  const origin = getMapSearchOrigin()
  if (!origin) return
  const keyword = searchQuery.value.trim()
  const normalizedKeyword = normalizeLabelText(keyword)
  if (normalizedKeyword.length > 0 && normalizedKeyword.length < 2) {
    return
  }
  const normalizedQuery = normalizedKeyword.toLowerCase()
  const mapZoom = getCurrentMapZoom()
  const mapSpan = getCurrentMapSpanDegrees()
  const coverageSpan = mapSpan ? Math.max(mapSpan.latSpan, mapSpan.lngSpan) : 0
  const coverageProfile = resolveNearbyCoverageProfile(coverageSpan)
  if (shouldSkipNearbyRefresh({ center: origin, query: normalizedQuery, zoom: mapZoom, force })) {
    return
  }

  const requestId = ++nearbyRequestId
  hideExploreAreaButton()
  clearActiveNearbyPager({ persist: false })
  legacyPaginationBootstrapNeeded = false
  nearbyPlacesPool.value = []
  exploreLoading.value = true
  exploreLoadingMore.value = false
  exploreError.value = ''
  const request = {
    location: origin,
    radius: coverageProfile.radius,
    type: 'tourist_attraction'
  }
  if (keyword) {
    request.keyword = keyword
  }

  try {
    const allRequests = buildNearbyExpansionRequests({
      origin,
      baseRequest: request,
      coverageProfile
    })
    const seedCount = Math.min(
      Math.max(1, Math.trunc(Number(coverageProfile?.initialSeedCount) || 1)),
      allRequests.length || 1
    )
    const seedRequests = allRequests.slice(0, seedCount)
    const queuedExpansionEntries = allRequests
      .slice(seedCount)
      .map((queuedRequest) => createNearbyQueueEntry(queuedRequest))
      .filter(Boolean)

    const seedPages = await runNearbySeedRequests(seedRequests, requestId)
    if (requestId !== nearbyRequestId) return
    if (!seedPages) return

    nearbyPlacesPool.value = seedPages
      .flatMap((page) => page.results)
      .map((item) => normalizeNearbyResult(item))
      .filter(Boolean)

    const seedPagerEntries = seedPages
      .filter((page) => page.hasNextPage)
      .map((page) =>
        createNearbyQueueEntry(page.request, {
          nextPageToken: page.nextPageToken
        })
      )
      .filter(Boolean)
    const [initialPagerSeed, ...remainingSeedPagerEntries] = seedPagerEntries
    activeNearbyPager = initialPagerSeed
      ? createNearbyPager(initialPagerSeed.request, {
          nextPageToken: initialPagerSeed.nextPageToken
        })
      : null
    nearbyExpansionQueue = [...remainingSeedPagerEntries, ...queuedExpansionEntries]

    if (requestId !== nearbyRequestId) return

    lastNearbyCoverageProfile = coverageProfile
    applyNearbyPlaces({ origin })
    syncExploreHasMore({ pagerHasNext: Boolean(activeNearbyPager?.hasNextPage?.()) })
    exploreError.value = keyword && nearbyPlacesPool.value.length === 0 ? NO_ATTRACTIONS_FOUND_MESSAGE : ''
    lastNearbySnapshot.value = {
      center: origin,
      query: normalizedQuery,
      zoom: mapZoom
    }
    paginationFallbackRefreshInFlight = false
    persistExploreSearchState()
  } catch (error) {
    if (requestId !== nearbyRequestId) return
    clearActiveNearbyPager({ persist: false })
    nearbyPlacesPool.value = []
    places.value = []
    clearExplorePlaceMarkers()
    exploreError.value = 'Failed to load nearby places. Please try again.'
    paginationFallbackRefreshInFlight = false
    persistExploreSearchState()
    console.error('Nearby places error:', error)
  } finally {
    if (requestId === nearbyRequestId) {
      exploreLoading.value = false
    }
  }
}

const isNearbyPaginationTokenError = (error) => {
  const message = String(error?.message || error || '').trim().toLowerCase()
  if (!message) return false
  return (
    message.includes('pagetoken') ||
    message.includes('page token') ||
    message.includes('invalid_request') ||
    message.includes('invalid request')
  )
}

const loadMoreNearbyPlaces = async () => {
  if (legacyPaginationBootstrapNeeded) {
    legacyPaginationBootstrapNeeded = false
    await loadNearbyPlaces({ force: true })
    return
  }
  if (!exploreHasMore.value) return
  if (exploreLoading.value || exploreLoadingMore.value) return

  const requestId = nearbyRequestId
  exploreLoadingMore.value = true

  try {
    const origin = lastNearbySnapshot.value?.center || getMapSearchOrigin()
    let appendedCount = 0
    let pagerHasNext = Boolean(activeNearbyPager?.hasNextPage?.())

    const appendResults = (results = []) => {
      const nextNormalized = results
        .map((item) => normalizeNearbyResult(item))
        .filter(Boolean)
      if (!nextNormalized.length) return 0

      const existingIds = new Set(
        nearbyPlacesPool.value
          .map((item) => normalizePlaceId(item?.placeId || item?.id || ''))
          .filter(Boolean)
      )
      const appended = nextNormalized.filter((item) => {
        const id = normalizePlaceId(item?.placeId || item?.id || '')
        if (!id || existingIds.has(id)) return false
        existingIds.add(id)
        return true
      })
      if (!appended.length) return 0
      nearbyPlacesPool.value = [...nearbyPlacesPool.value, ...appended]
      return appended.length
    }

    for (let attempts = 0; attempts < 4; attempts += 1) {
      if (requestId !== nearbyRequestId) return

      if (activeNearbyPager?.hasNextPage?.()) {
        const nextPage = await activeNearbyPager.loadNextPage()
        if (requestId !== nearbyRequestId) return
        appendedCount += appendResults(nextPage.results)
        pagerHasNext = Boolean(nextPage.hasNextPage)
        if (appendedCount > 0 || pagerHasNext) {
          break
        }
      }

      const nextExpansionEntry = nearbyExpansionQueue.shift()
      if (!nextExpansionEntry) {
        pagerHasNext = false
        break
      }
      const nextExpansionPage = await startNearbySearchPager(nextExpansionEntry, requestId)
      if (!nextExpansionPage) {
        persistExploreSearchState()
        return
      }
      appendedCount += appendResults(nextExpansionPage.results)
      pagerHasNext = Boolean(nextExpansionPage.hasNextPage)
      if (appendedCount > 0 || pagerHasNext) {
        break
      }
    }

    applyNearbyPlaces({ origin })
    syncExploreHasMore({ pagerHasNext })
    persistExploreSearchState()
  } catch (error) {
    if (requestId !== nearbyRequestId) return
    console.error('Load more nearby places error:', error)
    if (isNearbyPaginationTokenError(error) && !paginationFallbackRefreshInFlight) {
      paginationFallbackRefreshInFlight = true
      showToast(PAGINATION_RECOVERY_TOAST_MESSAGE)
      try {
        await loadNearbyPlaces({ force: true })
      } finally {
        paginationFallbackRefreshInFlight = false
      }
      return
    }
    showToast('Could not load more places.')
  } finally {
    if (requestId === nearbyRequestId) {
      exploreLoadingMore.value = false
    }
  }
}

const scheduleNearbyPlacesRefresh = (delayMs = MAP_IDLE_REFRESH_DELAY_MS, { force = false } = {}) => {
  hideExploreAreaButton()
  if (force) {
    pendingNearbyForceRefresh = true
  }
  if (nearbyRefreshTimer) {
    clearTimeout(nearbyRefreshTimer)
    nearbyRefreshTimer = null
  }
  const delay = Number.isFinite(Number(delayMs)) ? Math.max(0, Number(delayMs)) : 0
  nearbyRefreshTimer = setTimeout(() => {
    nearbyRefreshTimer = null
    const nextForce = pendingNearbyForceRefresh
    pendingNearbyForceRefresh = false
    void loadNearbyPlaces({ force: nextForce })
  }, delay)
}

const reverseGeocodeCity = async (coords) => {
  const data = await fetchReverseGeocode(coords)
  return String(data?.cityName || DEFAULT_CITY_NAME)
}

const refreshCityName = async () => {
  const requestId = ++geocodeRequestId
  const origin = getMapSearchOrigin()
  if (!origin) {
    cityName.value = DEFAULT_CITY_NAME
    return
  }

  try {
    const nextCity = await reverseGeocodeCity(origin)
    if (requestId !== geocodeRequestId) return
    cityName.value = String(nextCity || DEFAULT_CITY_NAME)
  } catch (error) {
    if (requestId !== geocodeRequestId) return
    cityName.value = DEFAULT_CITY_NAME
    console.warn('Reverse geocoding city failed:', error)
  }
}

const scheduleCityRefresh = (delayMs = MAP_IDLE_REFRESH_DELAY_MS) => {
  if (cityRefreshTimer) {
    clearTimeout(cityRefreshTimer)
    cityRefreshTimer = null
  }
  const delay = Number.isFinite(Number(delayMs)) ? Math.max(0, Number(delayMs)) : 0
  cityRefreshTimer = setTimeout(() => {
    cityRefreshTimer = null
    void refreshCityName()
  }, delay)
}

const notifySearchQueryNormalizedChange = (normalizedQuery) => {
  if (normalizedQuery !== String(lastNearbySnapshot.value?.query || '')) {
    nearbyRequestId += 1
    clearActiveNearbyPager()
  }
}

const invalidateNearbySearch = () => {
  nearbyRequestId += 1
  clearActiveNearbyPager()
}

const {
  searchQuery,
  globalSuggestions,
  citySuggestions,
  citySuggestionLoading,
  onCityQueryInput,
  onSearchInput,
  onSearchFocus,
  onSearchBlur,
  clearSearch,
  selectSuggestion,
  fetchPlaceDetails,
  disposeSearch
} = useExplorePlaceSearch({
  previewMarkerEl,
  mapEl,
  resolvedCenter,
  setMapViewport,
  getMapSearchOrigin,
  hideExploreAreaButton,
  scheduleNearbyPlacesRefresh,
  scheduleCityRefresh,
  notifySearchQueryNormalizedChange,
  invalidateNearbySearch,
  buildSearchQueryFromSuggestion,
  normalizeLabelText,
  getDefaultZoom: () => Number(props.zoom) || 11,
  mapSharedPlaceDetailsFields,
  fetchProxyPlaceDetails,
  mapPredictions,
  dedupeSuggestions,
  normalizePlaceId,
  toLatLngLiteral,
  constants: {
    searchRefreshDelayMs: SEARCH_REFRESH_DELAY_MS,
    mapIdleRefreshDelayMs: MAP_IDLE_REFRESH_DELAY_MS,
    citySearchDelayMs: CITY_SEARCH_DELAY_MS,
    cityImageEnrichDelayMs: 400,
    autocompleteRadiusMeters: 8000,
    citySuggestionPhotoMaxWidth: CITY_SUGGESTION_PHOTO_MAX_WIDTH,
    citySuggestionPhotoMaxHeight: CITY_SUGGESTION_PHOTO_MAX_HEIGHT,
    citySuggestionImageConcurrency: CITY_SUGGESTION_IMAGE_CONCURRENCY
  }
})

const normalizePersistedPanelScrollTop = (value) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return 0
  return Math.max(0, Math.trunc(parsed))
}

const clearExplorePanelScrollRestoreTimers = () => {
  for (const timer of explorePanelScrollRestoreTimers) {
    clearTimeout(timer)
  }
  explorePanelScrollRestoreTimers = []
}

const applyPersistedExplorePanelScroll = () => {
  const panelScrollTop = normalizePersistedPanelScrollTop(pendingExplorePanelScrollTop)
  if (panelScrollTop <= 0) return false
  if (typeof explorePanelEl.value?.restoreContentScrollTop !== 'function') return false
  const currentScrollTop =
    typeof explorePanelEl.value?.getContentScrollTop === 'function'
      ? normalizePersistedPanelScrollTop(explorePanelEl.value.getContentScrollTop())
      : 0
  if (Math.abs(currentScrollTop - panelScrollTop) <= 2) return true

  explorePanelEl.value.restoreContentScrollTop(panelScrollTop)
  return false
}

const restorePersistedExplorePanelScroll = () => {
  clearExplorePanelScrollRestoreTimers()
  const delays = [0, 120, 260, 420, 700]
  const lastDelay = delays[delays.length - 1]
  for (const delayMs of delays) {
    const timer = setTimeout(() => {
      const settled = applyPersistedExplorePanelScroll()
      if (settled) {
        initialScrollRestorePending = false
        clearExplorePanelScrollRestoreTimers()
        return
      }
      if (delayMs === lastDelay) {
        initialScrollRestorePending = false
      }
    }, delayMs)
    explorePanelScrollRestoreTimers.push(timer)
  }
}

const readExplorePanelScrollForPersistence = () => {
  const fallback = normalizePersistedPanelScrollTop(pendingExplorePanelScrollTop)
  if (typeof explorePanelEl.value?.getContentScrollTop === 'function') {
    const current = normalizePersistedPanelScrollTop(explorePanelEl.value.getContentScrollTop())
    if (initialScrollRestorePending && current <= 0 && fallback > 0) {
      return fallback
    }
    return current
  }
  return fallback
}

const clearExplorePanelScrollPersistTimer = () => {
  if (!explorePanelScrollPersistTimer) return
  clearTimeout(explorePanelScrollPersistTimer)
  explorePanelScrollPersistTimer = null
}

const schedulePersistExploreStateFromScroll = () => {
  if (restoringExploreSearchState) return
  clearExplorePanelScrollPersistTimer()
  explorePanelScrollPersistTimer = setTimeout(() => {
    explorePanelScrollPersistTimer = null
    persistExploreSearchState()
  }, SCROLL_STATE_PERSIST_DEBOUNCE_MS)
}

const handleExplorePanelScrollPosition = (scrollTop) => {
  initialScrollRestorePending = false
  pendingExplorePanelScrollTop = normalizePersistedPanelScrollTop(scrollTop)
  schedulePersistExploreStateFromScroll()
}

const restorePersistedExploreSearchState = () => {
  restoringExploreSearchState = true
  try {
    const restoredState = readExploreSearchState()
    searchQuery.value = String(restoredState?.query || '')
    cityName.value = String(restoredState?.cityName || DEFAULT_CITY_NAME)
    places.value = Array.isArray(restoredState?.places) ? restoredState.places : []
    nearbyPlacesPool.value = [...places.value]
    lastNearbySnapshot.value = restoredState?.lastNearbySnapshot || null
    pendingExplorePanelScrollTop = normalizePersistedPanelScrollTop(restoredState?.panelScrollTop)
    initialScrollRestorePending = pendingExplorePanelScrollTop > 0
    clearActiveNearbyPager({ persist: false })
    restoreNearbyPaginationSnapshot(restoredState?.nearbyPagination)
    legacyPaginationBootstrapNeeded =
      Boolean(lastNearbySnapshot.value) && places.value.length > 0 && !exploreHasMore.value
    if (legacyPaginationBootstrapNeeded) {
      exploreHasMore.value = true
    }
    paginationFallbackRefreshInFlight = false
    exploreError.value = ''
    hideExploreAreaButton()
  } finally {
    restoringExploreSearchState = false
  }
}

const persistExploreSearchState = () => {
  pendingExplorePanelScrollTop = readExplorePanelScrollForPersistence()
  return writeExploreSearchState({
    query: searchQuery.value,
    cityName: cityName.value,
    places: places.value,
    lastNearbySnapshot: lastNearbySnapshot.value,
    panelScrollTop: pendingExplorePanelScrollTop,
    nearbyPagination: buildNearbyPaginationSnapshot()
  })
}

watch([searchQuery, cityName, places, lastNearbySnapshot], () => {
  if (restoringExploreSearchState) return
  persistExploreSearchState()
})

const hasPersistedExploreSearchState = () => {
  return hasStorageKey(EXPLORE_SEARCH_STATE_STORAGE_KEY, {
    errorLabel: 'Explore search state'
  })
}

const selectCity = async (cityItem) => {
  const placeId = normalizePlaceId(cityItem?.placeId || cityItem?.id || '')
  if (!placeId) return
  try {
    const place = await fetchPlaceDetails(placeId, [
      'place_id',
      'name',
      'formatted_address',
      'geometry',
      'photos'
    ])
    const location = toLatLngLiteral(place?.geometry?.location)
    if (!location) {
      showToast('Could not locate this location.')
      return
    }

    resolvedCenter.value = location
    currentLocation.value = null
    cityName.value = String(place?.name || cityItem?.title || DEFAULT_CITY_NAME)
    citySuggestions.value = []

    if (previewMarkerEl.value) {
      previewMarkerEl.value.position = location
    }
    if (mapEl.value) {
      mapEl.value.center = location
      const zoom = resolveZoomFromViewport(place?.geometry?.viewport, {
        minZoom: LOCATION_PICKER_ZOOM_MIN,
        maxZoom: LOCATION_PICKER_ZOOM_MAX,
        fallbackZoom: LOCATION_PICKER_ZOOM_FALLBACK
      })
      mapEl.value.zoom = zoom
      setMapViewport({ center: location, zoom })
    }

    const cityPhotoRef = String(place?.photos?.[0]?.photo_reference || '').trim()
    const citySearchQuery = [place?.name, place?.formatted_address]
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .join(' ')
    rememberPlacePhotoRef(placeId, cityPhotoRef)
    const cityPhoto = getPhotoUrl(cityPhotoRef, { maxWidth: 200, maxHeight: 200 }, {
      searchQuery: citySearchQuery
    })
    if (cityPhoto) {
      void prefetchPhotoUrl(cityPhoto)
    }
    pushRecentCity({
      placeId,
      title: String(place?.name || cityItem?.title || DEFAULT_CITY_NAME),
      subtitle: String(place?.formatted_address || cityItem?.subtitle || DEFAULT_CITY_NAME),
      image: cityPhoto
    })

    scheduleNearbyPlacesRefresh(100, { force: true })
    showToast(`Switched to ${cityName.value}`)
  } catch (error) {
    console.error('Select location error:', error)
    showToast('Could not switch location.')
  }
}

const useCurrentLocationFromCityPicker = async () => {
  try {
    await fetchCurrentLocation({ center: true })
    showToast('Using current location')
  } catch (error) {
    console.warn('Use current location failed:', error)
    showToast('Current location unavailable.')
  }
}

const viewTripFromSaveModal = (tripId) => {
  const normalizedTripId = String(tripId || '').trim()
  if (!normalizedTripId) return
  closeSaveToTripModal({ clearPending: true })
  router.push(`/trip/${normalizedTripId}`)
}

const handleAddPlace = (card) => {
  openSaveToTripModalForPlace(card)
}

const cacheExplorePlaceImage = (imageUrl) => {
  const normalizedUrl = String(imageUrl || '').trim()
  if (!normalizedUrl) return
  void prefetchPhotoUrl(normalizedUrl)
}

const openResetExploreConfirm = () => {
  showResetExploreConfirm.value = true
}

const cancelResetExploreConfirm = () => {
  showResetExploreConfirm.value = false
}

const confirmResetExplore = () => {
  showResetExploreConfirm.value = false
  handleResetExplore()
}

const handleResetExplore = () => {
  clearExplorePanelScrollPersistTimer()
  clearExplorePanelScrollRestoreTimers()
  restoringExploreSearchState = true
  try {
    clearSearch()
    clearHoverCameraSession({ restore: false })
    clearActiveNearbyPager({ persist: false })
    legacyPaginationBootstrapNeeded = false
    paginationFallbackRefreshInFlight = false
    pendingNearbyForceRefresh = false
    nearbyPlacesPool.value = []
    places.value = []
    exploreLoading.value = false
    exploreLoadingMore.value = false
    exploreHasMore.value = false
    exploreError.value = ''
    lastNearbySnapshot.value = null
    pendingExplorePanelScrollTop = 0
    initialScrollRestorePending = false
    citySuggestions.value = []
    citySuggestionLoading.value = false
    clearExplorePlaceMarkers()
    hideExploreAreaButton()
    if (previewMarkerEl.value) {
      previewMarkerEl.value.position = null
    }
  } finally {
    restoringExploreSearchState = false
  }

  if (typeof explorePanelEl.value?.restoreContentScrollTop === 'function') {
    explorePanelEl.value.restoreContentScrollTop(0)
  }
  forceShowExploreAreaButton.value = true
  showExploreAreaButton.value = true
  persistExploreSearchState()
  showToast('Explore reset.')
}

const retryLoadNearby = () => {
  hideExploreAreaButton()
  scheduleNearbyPlacesRefresh(0, { force: true })
}

const playCurrentLocationMarkerPulse = () => {
  const markerEl = currentLocationMarkerEl.value
  const dotEl = markerEl?.querySelector?.('.explore-current-location-marker')
  if (!(dotEl instanceof HTMLElement)) return
  dotEl.classList.remove('is-pulsing')
  // Force reflow so repeated clicks restart the CSS animation.
  void dotEl.offsetWidth
  dotEl.classList.add('is-pulsing')
  if (currentLocationMarkerPulseTimer) {
    clearTimeout(currentLocationMarkerPulseTimer)
  }
  currentLocationMarkerPulseTimer = setTimeout(() => {
    dotEl.classList.remove('is-pulsing')
    currentLocationMarkerPulseTimer = null
  }, CURRENT_LOCATION_MARKER_PULSE_DURATION_MS + 80)
}

const clearCurrentLocationMarker = () => {
  pulseCurrentLocationMarkerOnNextFix = false
  if (currentLocationMarkerPulseTimer) {
    clearTimeout(currentLocationMarkerPulseTimer)
    currentLocationMarkerPulseTimer = null
  }
  clearCurrentLocationMarkerBridge()
}

const locateCurrentLocation = async () => {
  playLocationClickEffect()
  if (isLiveLocationPending.value) return

  if (currentLocationMarkerEl.value) {
    playCurrentLocationMarkerPulse()
    pulseCurrentLocationMarkerOnNextFix = false
  } else {
    pulseCurrentLocationMarkerOnNextFix = true
  }

  isLiveLocationPending.value = true
  try {
    await fetchCurrentLocation({ center: true })
  } catch (error) {
    pulseCurrentLocationMarkerOnNextFix = false
    console.warn('Locate current location failed', error)
  } finally {
    isLiveLocationPending.value = false
  }
}

const exploreCurrentArea = () => {
  hideExploreAreaButton()
  scheduleNearbyPlacesRefresh(0, { force: true })
  scheduleCityRefresh(0)
}

const handleMapIdle = () => {
  consumeProgrammaticMoveFlag()
  if (!mapEl.value?.innerMap) return
  if (hoverCameraSessionActive.value) return

  const center = mapEl.value.innerMap.getCenter?.()
  const centerLiteral = toLatLngLiteral(center)
  const zoom = Number(mapEl.value.innerMap.getZoom?.())
  if (centerLiteral) {
    resolvedCenter.value = centerLiteral
  }
  setMapViewport({
    center: centerLiteral || undefined,
    zoom: Number.isFinite(zoom) ? zoom : undefined
  })
  syncExploreAreaButtonState({ center: centerLiteral, zoom })

  if (!isMapCameraSettled.value) {
    isMapCameraSettled.value = true
    hideMarkersUntilReveal = true
    syncExplorePlaceMarkers(places.value)
  }

  if (openPlaceId.value) {
    queueExplorePlacePopupAnchorSync()
  }
}

const handleStorageEvent = (event) => {
  if (!event?.key) return
  if (event.key === TRIPS_GALLERY_STORAGE_KEY) {
    syncTripsGallery()
    syncAddedPlacesFromTrips()
    return
  }
  if (isTripPlannerStorageKey(event.key)) {
    syncAddedPlacesFromTrips()
    return
  }
  if (event.key === RECENT_CITIES_STORAGE_KEY) {
    loadRecentCities()
  }
}

const bootstrapNearbyDataIfNeeded = ({ force = false } = {}) => {
  if (!force && lastNearbySnapshot.value) return
  scheduleCityRefresh(0)
  scheduleNearbyPlacesRefresh(0, { force: true })
}

onMounted(async () => {
  startMobileViewport()
  startMobileNavInset()
  clearLegacyPlannerStorage()
  isMapCameraSettled.value = false
  hideMarkersUntilReveal = false
  clearMarkerRevealFrames()
  syncMapViewportRefs()
  syncTripsGallery()
  syncAddedPlacesFromTrips()
  loadRecentCities()
  const hasPersistedSearchState = hasPersistedExploreSearchState()
  restorePersistedExploreSearchState()
  await nextTick()
  restorePersistedExplorePanelScroll()

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorageEvent)
  }

  const apiKey = String(props.apiKey || DEFAULT_GOOGLE_MAPS_API_KEY).trim()
  const loaderConfigured = configureGoogleMapsApiLoader(apiLoaderEl.value, {
    apiKey,
    libraries: 'places,marker'
  })
  if (!loaderConfigured) {
    console.error('Cannot load Google Maps API: set VITE_GOOGLE_MAPS_API_KEY in frontend env.')
    return
  }

  await loadGoogleMapsExtendedApiLoader()

  const mapOptions = {
    center: resolvedCenter.value,
    zoom: getInitialMapZoom(),
    disableDefaultUI: true,
    fullscreenControl: false,
    mapTypeControl: false,
    streetViewControl: false,
    zoomControl: false,
    cameraControl: false,
    maxZoom: 22,
    mapId: props.mapId || 'DEMO_MAP_ID'
  }

  await customElements.whenDefined('gmp-map')
  if (!mapEl.value?.innerMap) {
    return
  }

  mapEl.value.innerMap.setOptions(mapOptions)
  setMapViewport({
    center: toLatLngLiteral(resolvedCenter.value),
    zoom: getInitialMapZoom()
  })
  attachMapIdleListener(handleMapIdle)
  attachHoverCameraManualListeners()

  if (previewMarkerEl.value) {
    previewMarkerEl.value.position = null
  }

  if (!hasPersistedSearchState) {
    try {
      await fetchCurrentLocation({ center: true })
    } catch (error) {
      console.warn('Initial current location fetch failed:', error)
      bootstrapNearbyDataIfNeeded({ force: true })
    }
    bootstrapNearbyDataIfNeeded()
    return
  }
  bootstrapNearbyDataIfNeeded()
})

onBeforeRouteLeave(() => {
  clearExplorePanelScrollPersistTimer()
  pendingExplorePanelScrollTop = readExplorePanelScrollForPersistence()
  if (!restoringExploreSearchState) {
    persistExploreSearchState()
  }
  clearExplorePanelScrollRestoreTimers()
})

watch([hoveredPlaceId, openPlaceId, addedPlaceIds], () => {
  applyAllExploreMarkerStates()
})

watch(
  isMobileViewport,
  (mobile) => {
    if (!mobile) return
    setHoveredPlaceId('')
    clearHoverCameraSession({ restore: false })
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  clearMapPopupAnchorSyncFrames()
  clearExplorePanelScrollPersistTimer()
  persistExploreSearchState()
  isMapCameraSettled.value = false
  hideMarkersUntilReveal = false
  clearMarkerRevealFrames()
  clearExplorePanelScrollRestoreTimers()
  disposeSearch()
  if (nearbyRefreshTimer) {
    clearTimeout(nearbyRefreshTimer)
    nearbyRefreshTimer = null
  }
  if (cityRefreshTimer) {
    clearTimeout(cityRefreshTimer)
    cityRefreshTimer = null
  }
  if (toastTimer) {
    clearTimeout(toastTimer)
    toastTimer = null
  }

  removeMapIdleListener()
  removeHoverCameraManualListeners()
  clearHoverCameraSession({ restore: false })
  isLiveLocationPending.value = false
  clearCurrentLocationMarker()
  clearActiveNearbyPager({ persist: false })
  clearExplorePlaceMarkers()
  closeExplorePlacePopup()
  nearbyRequestId += 1
  geocodeRequestId += 1
  pendingNearbyForceRefresh = false

  if (typeof window !== 'undefined') {
    window.removeEventListener('storage', handleStorageEvent)
  }
  stopMobileNavInset()
  stopMobileViewport()
})
</script>

<template>
  <gmpx-api-loader ref="apiLoaderEl" solution-channel="GMP_QB_addressselection_v4_cABC">
  </gmpx-api-loader>
  <RoutePlannerShellLayout
      :shell-class="shellClass"
      :shell-style="shellStyle"
  >
    <aside v-if="!isMobileViewport" class="dock-column">
      <LeftDock
          :dock-expanded="dockExpanded"
          :defer-expanded-extras="true"
          :expanded-extras-delay-ms="220"
          :active-item-override="chatPickerOpen ? 'chat' : ''"
          @toggle-dock="handleDockToggle"
          @open-chat="openChatPage"
          @new-chat="openNewChatPage"
          @open-trips="openTripsPage"
          @open-explore="openExplorePanel"
      />
    </aside>

    <section class="content-column" :class="{ 'is-hidden': !isMobileViewport && panelCollapsed, 'is-mobile': isMobileViewport }">
      <ExplorePanel
          ref="explorePanelEl"
          v-model:searchQuery="searchQuery"
          :mobile="isMobileViewport"
          :mobile-nav-visible="isMobileNavVisible"
          :city-name="cityName"
          :global-suggestions="globalSuggestions"
          :places="places"
          :loading="exploreLoading"
          :loading-more="exploreLoadingMore"
          :has-more="exploreHasMore"
          :error="exploreError"
          :empty-state-message="emptyStateMessage"
          :added-ids="addedPlaceIds"
          :active-place-id="activePlaceCardId"
          :city-suggestions="citySuggestions"
          :recent-cities="recentCities"
          :city-suggestion-loading="citySuggestionLoading"
          @search-input="onSearchInput"
          @search-focus="onSearchFocus"
          @search-blur="onSearchBlur"
          @select-suggestion="selectSuggestion"
          @clear-search="clearSearch"
          @add-place="handleAddPlace"
          @select-card="handleCardSelect"
          @cache-place-image="cacheExplorePlaceImage"
          @card-hover-enter="handleCardHoverEnter"
          @card-hover-leave="handleCardHoverLeave"
          @retry-load="retryLoadNearby"
          @load-more="loadMoreNearbyPlaces"
          @city-query-input="onCityQueryInput"
          @select-city="selectCity"
          @use-current-location="useCurrentLocationFromCityPicker"
          @content-scroll="handleExplorePanelScrollPosition"
          @reset-explore="openResetExploreConfirm"
          @mobile-sheet-top-change="handleMobileSheetTopChange"
      />
    </section>

    <section class="map-column">
      <MapPlacePopup
        :open="Boolean(openPlace)"
        :place="openPlace"
        :anchor-el="openPlaceAnchorEl"
        :centered="shouldCenterMobilePlacePopup"
        :is-saved="addedPlaceIdSet.has(normalizePlaceId(openPlace?.placeId || openPlace?.id || ''))"
        :reposition-key="mapPopupRepositionKey"
        @close="closeExplorePlacePopup"
        @save="openSaveToTripModalForPlace"
      />

      <MapViewport
          ref="mapViewportEl"
          :is-live-location-tracking="false"
          :is-live-location-pending="isLiveLocationPending"
          :location-control-title="locationControlTitle"
          :controls-style="mobileMapControlsStyle"
          @toggle-live-location="locateCurrentLocation"
          @zoom-in="zoomInMap"
          @zoom-out="zoomOutMap"
      >
        <template #overlay>
          <button
              v-if="showExploreAreaButton && !isMobileViewport"
              type="button"
              class="explore-area-btn"
              aria-label="Explore this area"
              @click="exploreCurrentArea"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle
                  cx="10.6"
                  cy="10.6"
                  r="5.7"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.35"
              />
              <path
                  d="m15.05 15.05 4.05 4.05"
                  fill="none"
                  stroke="currentColor"
                  stroke-linecap="round"
                  stroke-width="1.35"
              />
            </svg>
            <span>Explore this area</span>
          </button>
          <button
              v-if="shouldShowMobileExploreAreaButton"
              type="button"
              class="explore-area-btn is-mobile"
              :style="mobileExploreAreaButtonStyle"
              aria-label="Explore this area"
              @click="exploreCurrentArea"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle
                  cx="10.6"
                  cy="10.6"
                  r="5.7"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.35"
              />
              <path
                  d="m15.05 15.05 4.05 4.05"
                  fill="none"
                  stroke="currentColor"
                  stroke-linecap="round"
                  stroke-width="1.35"
              />
            </svg>
            <span>Explore this area</span>
          </button>
        </template>
      </MapViewport>
    </section>

    <button
      v-if="!isMobileViewport"
      type="button"
      class="explore-map-toggle-btn"
      :aria-label="panelCollapsed ? 'Show explore panel' : 'Hide explore panel'"
      :title="panelCollapsed ? 'Show explore panel' : 'Hide explore panel'"
      @click="toggleExploreMapPanel"
    >
      <svg
        v-if="panelCollapsed"
        class="explore-map-toggle-glyph"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <path d="M4 12h10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
        <path d="m10 8 4 4-4 4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
        <path d="M18 5v14" stroke="#000000" stroke-width="2.2" stroke-linecap="round" />
      </svg>
      <svg
        v-else
        class="explore-map-toggle-glyph"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <path d="M20 12H10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
        <path d="m14 8-4 4 4 4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
        <path d="M6 5v14" stroke="#000000" stroke-width="2.2" stroke-linecap="round" />
      </svg>
    </button>

    <div v-if="isMobileViewport" ref="mobileNavLayerEl" class="mobile-nav-layer" :class="{ 'is-hidden': !isMobileNavVisible }">
      <ExploreMobileNav
        :active-item="mobileNavActiveItem"
        @open-chat="openChatPage"
        @open-trips="openTripsPage"
        @open-explore="openExplorePanel"
      />
    </div>

    <ChatPickerOverlay
      :open="chatPickerOpen"
      @close="closeChatPicker"
      @enter-chat="enterChatFromPicker"
    />

    <SaveToTripModal
      :open="showSaveToTripModal"
      :trips="galleryTrips"
      :added-trip-ids="addedTripIdsForPendingCard"
      :active-trip-id="activeTripIdInSaveModal"
      @close="closeSaveToTripModal"
      @select-trip="savePendingPlaceToTrip"
      @trip-limit="openTripLimitModalForTrip"
      @view-trip="viewTripFromSaveModal"
      @remove-from-trip="removePlaceFromTripInSaveModal"
      @toggle-trip-actions="toggleTripActionsInSaveModal"
      @create-trip="openCreateTripFromSave"
    />

    <CreateTripModal
      :open="showCreateTripModalFromSave"
      @close="closeCreateTripModalFromSave"
      @submit="submitCreateTripFromSave"
    />

    <Teleport to="body">
      <div
        v-if="showTripLimitModal"
        class="explore-reset-confirm-backdrop"
        @click="closeTripLimitModal"
      >
        <section
          class="explore-reset-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Trip limit reached"
          @click.stop
        >
          <div class="explore-reset-confirm-title">Trip limit reached</div>
          <div class="explore-reset-confirm-body">
            {{ tripLimitMessage }}
          </div>
          <div class="explore-reset-confirm-actions">
            <button type="button" class="explore-reset-confirm-btn danger" @click="closeTripLimitModal">
              OK
            </button>
          </div>
        </section>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="showResetExploreConfirm"
        class="explore-reset-confirm-backdrop"
        @click="cancelResetExploreConfirm"
      >
        <section
          class="explore-reset-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm reset explore"
          @click.stop
        >
          <div class="explore-reset-confirm-title">Reset explore?</div>
          <div class="explore-reset-confirm-body">
            This will clear your current search, place results, and map area state.
          </div>
          <div class="explore-reset-confirm-actions">
            <button type="button" class="explore-reset-confirm-btn secondary" @click="cancelResetExploreConfirm">
              Cancel
            </button>
            <button type="button" class="explore-reset-confirm-btn danger" @click="confirmResetExplore">
              Reset all
            </button>
          </div>
        </section>
      </div>
    </Teleport>

    <div v-if="toastMessage" class="explore-toast" role="status" aria-live="polite">
      {{ toastMessage }}
    </div>
  </RoutePlannerShellLayout>
</template>

<style scoped>
.map-shell {
  --map-width: 100vw;
  --map-height: 100vh;
  --mobile-nav-height: 84px;
  --dock-expanded-width: 256px;
  --dock-collapsed-width: 72px;
  --dock-width: var(--dock-expanded-width);
  --content-width: clamp(450px, 40vw, 760px);
  --content-min-width: 420px;
  --map-min-width: 380px;
  --overlay-content-width: min(360px, calc(100% - var(--dock-width)));
  --explore-map-toggle-top: 12px;
  --explore-map-toggle-left: calc(var(--dock-width) + var(--content-width) + 12px);
  width: var(--map-width);
  height: var(--map-height);
  display: grid;
  grid-template-columns:
    var(--dock-width)
    minmax(var(--content-min-width), var(--content-width))
    minmax(var(--map-min-width), 1fr);
  background: #f5f7fb;
  overflow: hidden;
  position: relative;
  font-family: 'Google Sans', Roboto, 'Noto Sans', sans-serif;
  transition: grid-template-columns 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.map-shell.dock-collapsed {
  --dock-width: var(--dock-collapsed-width);
}

.map-shell.sidebar-collapsed {
  --content-min-width: 0px;
  --content-width: 0px;
}

.dock-column {
  min-width: 0;
  height: 100%;
  background: #ffffff;
  border-right: 1px solid #e5e7eb;
  overflow: hidden;
}

.content-column {
  min-width: 0;
  height: 100%;
  background: #f6f7f9;
  border-right: 1px solid #e5e7eb;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  opacity: 1;
  transition: opacity 0.2s ease;
}

.content-column.is-hidden {
  opacity: 0;
  pointer-events: none;
}

.mobile-nav-layer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 14;
  transition: transform 180ms ease, opacity 180ms ease;
}

.mobile-nav-layer.is-hidden {
  opacity: 0;
  pointer-events: none;
  transform: translateY(calc(100% + env(safe-area-inset-bottom, 0px)));
}

.map-column {
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #f5f7fb;
}

.explore-map-toggle-btn {
  position: absolute;
  top: var(--explore-map-toggle-top);
  left: var(--explore-map-toggle-left);
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.96);
  color: #111827;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 10;
}

.explore-map-toggle-btn:hover {
  background: #ffffff;
}

.explore-map-toggle-btn:active {
  transform: scale(0.96);
}

.explore-map-toggle-btn:focus-visible {
  outline: 2px solid #111827;
  outline-offset: 2px;
}

.explore-map-toggle-glyph {
  width: 20px;
  height: 20px;
  display: block;
}

.explore-area-btn {
  position: absolute;
  left: 50%;
  bottom: 62px;
  transform: translateX(-50%);
  z-index: 6;
  border: 0;
  border-radius: 999px;
  background: rgba(17, 24, 39, 0.96);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px 18px;
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.3);
}

.explore-area-btn:hover {
  background: #111827;
}

.explore-area-btn:active {
  transform: translateX(-50%) scale(0.98);
}

.explore-area-btn:focus-visible {
  outline: 2px solid #111827;
  outline-offset: 2px;
}

.explore-area-btn svg {
  width: 18px;
  height: 18px;
  display: block;
}

.explore-area-btn.is-mobile {
  z-index: 10;
}

.explore-toast {
  position: absolute;
  left: 50%;
  bottom: 20px;
  transform: translateX(-50%);
  z-index: 20;
  background: rgba(17, 24, 39, 0.94);
  color: #ffffff;
  border-radius: 999px;
  padding: 9px 14px;
  font-size: 13px;
  line-height: 1;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.24);
  pointer-events: none;
}

.explore-reset-confirm-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.46);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  z-index: 2200;
}

.explore-reset-confirm-modal {
  width: min(380px, 100%);
  border-radius: 16px;
  border: 1px solid #e5e7eb;
  background: #ffffff;
  box-shadow: 0 20px 46px rgba(0, 0, 0, 0.24);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.explore-reset-confirm-title {
  font-size: 18px;
  font-weight: 700;
  color: #111827;
}

.explore-reset-confirm-body {
  font-size: 14px;
  line-height: 1.45;
  color: #4b5563;
}

.explore-reset-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.explore-reset-confirm-btn {
  height: 34px;
  border-radius: 999px;
  padding: 0 13px;
  font-size: 12px;
  font-weight: 700;
  border: 1px solid #d1d5db;
  background: #ffffff;
  color: #111827;
  cursor: pointer;
}

.explore-reset-confirm-btn.secondary:hover {
  background: #f3f4f6;
}

.explore-reset-confirm-btn.danger {
  border-color: #ef4444;
  background: #ef4444;
  color: #ffffff;
}

.explore-reset-confirm-btn.danger:hover {
  background: #dc2626;
  border-color: #dc2626;
}

:global(.explore-place-marker) {
  position: relative;
  width: 18px;
  height: 18px;
  cursor: pointer;
  transform: translateZ(0) scale(1);
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

:global(.explore-place-marker-dot) {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ffffff;
  border: 2px solid #111827;
  box-shadow: 0 0 0 4px rgba(17, 24, 39, 0.14);
  color: #111827;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  position: absolute;
  left: 0;
  top: 0;
  transition:
    background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

:global(.explore-place-marker-anchor) {
  position: absolute;
  left: 9px;
  top: 9px;
  width: 2px;
  height: 2px;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

:global(.explore-place-marker-label) {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px);
  transform: translateX(-50%);
  max-width: 180px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.96);
  color: #111827;
  border: 1px solid rgba(17, 24, 39, 0.45);
  box-shadow: 0 4px 12px rgba(17, 24, 39, 0.18);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: auto;
  transition:
    background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

:global(.explore-place-marker.is-hovered),
:global(.explore-place-marker.is-open) {
  transform: translateZ(0) scale(1.04);
}

:global(.explore-place-marker.is-added .explore-place-marker-dot),
:global(.explore-place-marker.is-hovered .explore-place-marker-dot),
:global(.explore-place-marker.is-open .explore-place-marker-dot) {
  background: #111827;
  color: #ffffff;
  border-color: #ffffff;
  box-shadow: 0 0 0 4px rgba(17, 24, 39, 0.3);
  transform: scale(1.03);
}

:global(.explore-place-marker.is-added .explore-place-marker-label),
:global(.explore-place-marker.is-hovered .explore-place-marker-label),
:global(.explore-place-marker.is-open .explore-place-marker-label) {
  background: rgba(17, 24, 39, 0.96);
  color: #ffffff;
  border-color: rgba(255, 255, 255, 0.62);
  box-shadow: 0 6px 14px rgba(0, 0, 0, 0.3);
  transform: translateX(-50%) translateY(-1px);
}

:global(.explore-place-marker.is-added.is-hovered .explore-place-marker-dot) {
  background: #ffffff;
  color: #111827;
  border-color: #111827;
  box-shadow: 0 0 0 4px rgba(17, 24, 39, 0.16);
  transform: scale(1.03);
}

:global(.explore-place-marker.is-added.is-hovered .explore-place-marker-label) {
  background: rgba(255, 255, 255, 0.96);
  color: #111827;
  border-color: rgba(17, 24, 39, 0.45);
  box-shadow: 0 4px 12px rgba(17, 24, 39, 0.18);
  transform: translateX(-50%) translateY(-1px);
}

:global(.explore-current-location-marker) {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #1a73e8;
  border: 2px solid #ffffff;
  box-shadow: 0 0 0 6px rgba(26, 115, 232, 0.2);
  position: relative;
  opacity: 1;
}

:global(.explore-current-location-marker)::after {
  content: '';
  position: absolute;
  inset: -10px;
  border-radius: 50%;
  border: 2px solid rgba(26, 115, 232, 0.35);
  opacity: 0;
  transform: scale(0.7);
}

:global(.explore-current-location-marker.is-pulsing)::after {
  animation: current-location-pulse 0.9s ease-out 1;
}

@keyframes current-location-pulse {
  0% {
    transform: scale(0.7);
    opacity: 0.7;
  }
  60% {
    transform: scale(1);
    opacity: 0.4;
  }
  100% {
    transform: scale(1.2);
    opacity: 0.1;
  }
}

@media (max-width: 1200px) {
  .map-shell {
    --dock-expanded-width: 232px;
    --dock-collapsed-width: 64px;
    --content-width: clamp(380px, 39vw, 620px);
    --content-min-width: 360px;
    --map-min-width: 320px;
  }
}

@media (max-width: 980px) {
  .map-shell {
    --dock-expanded-width: 204px;
    --dock-collapsed-width: 58px;
    --explore-map-toggle-left: calc(var(--dock-width) + var(--overlay-content-width) + 12px);
    grid-template-columns: var(--dock-width) minmax(0, 1fr);
    position: relative;
  }

  .content-column {
    position: absolute;
    left: var(--dock-width);
    top: 0;
    bottom: 0;
    width: min(360px, calc(100% - var(--dock-width)));
    z-index: 8;
    box-shadow: 8px 0 20px rgba(0, 0, 0, 0.18);
  }

  .map-shell.sidebar-collapsed .content-column {
    transform: translateX(-100%);
    opacity: 0;
    pointer-events: none;
  }

  .map-shell.sidebar-collapsed {
    --explore-map-toggle-left: calc(var(--dock-width) + 12px);
  }

  .map-column {
    grid-column: 2;
  }
}

@media (max-width: 768px) {
  .map-shell {
    height: 100dvh;
    min-height: 100dvh;
    display: block;
    position: relative;
    background: #eef2f7;
  }

  .content-column {
    position: absolute;
    inset: 0;
    left: 0;
    right: 0;
    top: 0;
    bottom: 0;
    width: 100%;
    max-width: none;
    min-width: 0;
    z-index: 9;
    background: transparent;
    border-right: 0;
    pointer-events: none;
    box-shadow: none;
    opacity: 1;
    transform: none;
  }

  .content-column > * {
    pointer-events: auto;
  }

  .content-column.is-hidden {
    opacity: 1;
  }

  .map-column {
    width: 100%;
    height: 100%;
  }

  .explore-area-btn.is-mobile {
    left: 50%;
    bottom: auto;
    transform: translateX(-50%);
    padding: 10px 16px;
    font-size: 12px;
  }

  .explore-area-btn.is-mobile:active {
    transform: translateX(-50%) scale(0.98);
  }

  .explore-toast {
    bottom: calc(var(--mobile-nav-height) + env(safe-area-inset-bottom, 0px) + 14px);
  }

  .map-shell.is-mobile :deep(.map-custom-controls) {
    top: calc(env(safe-area-inset-top, 0px) + 104px);
    right: 12px;
    bottom: auto;
    align-items: flex-end;
    gap: 8px;
  }
}

@media (max-width: 640px) {
  .map-shell {
    --dock-expanded-width: 180px;
    --dock-collapsed-width: 54px;
  }

  .explore-map-toggle-btn {
    top: 8px;
    left: 8px;
  }

  .explore-toast {
    bottom: 14px;
    font-size: 12px;
    padding: 8px 12px;
  }

  .explore-area-btn {
    bottom: 56px;
    padding: 11px 16px;
    font-size: 12px;
  }

  .map-shell.is-mobile :deep(.map-custom-controls) {
    top: calc(env(safe-area-inset-top, 0px) + 96px);
    right: 8px;
  }
}
</style>
