<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import PlannerPanel from './PlannerPanel.vue'
import LeftDock from './LeftDock.vue'
import ChatPickerOverlay from './chat/ChatPickerOverlay.vue'
import MapViewport from './MapViewport.vue'
import TopSearchBar from './TopSearchBar.vue'
import PlacesSidebar from './PlacesSidebar.vue'
import RouteSummary from './RouteSummary.vue'
import RouteDetailsModal from './RouteDetailsModal.vue'
import TripDetailTopBar from './TripDetailTopBar.vue'
import {
  dedupeSuggestions,
  mapPlaceDetailsFields,
  mapPredictions,
  normalizePlaceId,
  toLatLngLiteral
} from '../services/placesShared.js'
import {
  configureGoogleMapsApiLoader,
  loadGoogleMapsExtendedApiLoader
} from '../services/googleMapsLoader.js'
import {
  createPlacesSessionToken,
  fetchPlacesAutocomplete
} from '../services/placesAutocompleteApi.js'
import { buildPhotoProxyUrl, fetchPlaceDetails as fetchMapsPlaceDetails } from '../services/mapsProxyApi.js'
import { prefetchPhotoUrls } from '../services/photoCacheService.js'
import { createRequestGate } from '../services/requestGate'
import { readJsonStorage, writeJsonStorage } from '../services/storage/jsonStorage'
import { MAX_TRIP_PLACES } from '../services/tripsStorageService.js'
import { getModeStrokeColor } from '../services/travelModeColors.js'
import { useMobileBottomSheet } from '../composables/useMobileBottomSheet'
import { useCurrentLocationMapBridge } from '../composables/useCurrentLocationMapBridge'
import { useRoutePlannerUiState } from '../composables/useRoutePlannerUiState'
import { useRoutePlannerMapViewportState } from '../composables/useRoutePlannerMapViewportState'
import { useRoutePlannerMapViewportBridge } from '../composables/useRoutePlannerMapViewportBridge'

const DEFAULT_GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
const router = useRouter()
const { dockExpanded, setDockExpanded, toggleDock } = useRoutePlannerUiState()

const props = defineProps({
  apiKey: { type: String, default: '' },
  mapId: { type: String, default: '' },
  center: {
    type: Object,
    default: () => ({ lat: 53.405876, lng: -2.965778 })
  },
  zoom: { type: Number, default: 11 },
  mapWidth: { type: [Number, String], default: 900 },
  mapHeight: { type: [Number, String], default: 600 },
  stateStorageKey: { type: String, default: 'mlm-route-state-v1' },
  viewportStorageKey: { type: String, default: '' },
  showDock: { type: Boolean, default: true },
  tripName: { type: String, default: '' },
  mobile: { type: Boolean, default: false },
  mobileBottomInset: { type: Number, default: 0 }
})
const emit = defineEmits(['back', 'request-delete', 'mobile-sheet-top-change'])

const {
  mapCenter: sharedMapCenter,
  mapZoom: sharedMapZoom,
  setMapViewport
} = useRoutePlannerMapViewportState({
  defaultCenter: props.center,
  defaultZoom: props.zoom,
  storageKey: props.viewportStorageKey
})

const savedPlaces = ref([])
const normalizedPropCenter = toLatLngLiteral(props.center)
const resolvedCenter = ref(
  toLatLngLiteral(sharedMapCenter.value) || normalizedPropCenter || props.center
)
const selectedStartId = ref(null)
const selectedEndId = ref(null)
const isStartLocked = ref(false)
const isEndLocked = ref(false)
const apiLoaderEl = ref(null)
const mapViewportEl = ref(null)
const routeSummary = ref(null)
const routeSegments = ref([])
const showRouteDetailsModal = ref(false)
const showTripLimitModal = ref(false)
const tripLimitMessage = ref('')
const isOptimizingRoute = ref(false)
const optimizeError = ref('')
const hoveredTripPlaceId = ref('')
const currentLocation = ref(null)
const currentLocationMarkerEl = ref(null)
const locateError = ref('')
const isLiveLocationPending = ref(false)
const panelCollapsed = ref(props.showDock ? true : false)
const chatPickerOpen = ref(false)
const chatPickerPrevDockExpanded = ref(null)
const travelMode = ref('DRIVING')
const plannerPanelEl = ref(null)
const mobilePlacesSidebarEl = ref(null)
const mobileSheetBodyEl = ref(null)
const tripDetailsCollapsed = ref(false)
const lastExpandedMobileSheetSnap = ref('mid')
const preservedMobileSheetBodyScrollTop = ref(0)
const shouldRestorePreservedMobileSheetBodyScroll = ref(false)
let directionsService = null
let directionsRenderer = null
let extraDirectionsRenderers = []
let extraPolylines = []
const segmentModeByKey = reactive({})
const segmentDurationMinutesByKey = reactive({})
let routeUpdateRequestId = 0
let routeUpdateDebounceTimer = null
let pendingRouteUpdatePromise = null
let resolvePendingRouteUpdate = null
const routeRequestCache = new Map()
const prefetchedTripPlaceImageUrls = new Set()
const plannerSearchQuery = ref('')
const plannerGlobalSuggestions = ref([])

const STRAIGHT_LINE_MODES = new Set(['FLIGHT', 'TRAIN'])
const DEFAULT_MARKER_Z_INDEX = 2
const HOVERED_MARKER_Z_INDEX = 12
const ROUTE_UPDATE_DEBOUNCE_MS = 350
const EXACT_OPTIMIZATION_CANDIDATE_LIMIT = 56
const HEURISTIC_CANDIDATE_EVALUATION_FLOOR = 12
const HEURISTIC_CANDIDATE_EVALUATION_CEILING = 24
const HEURISTIC_CANDIDATE_EVALUATION_RATIO = 0.2
const TWO_OPT_MAX_PASSES = 6
const ROUTE_REQUEST_CACHE_MAX_ENTRIES = 180
const OPTIMIZATION_ROUTE_REQUEST_CONCURRENCY = 4
const SEGMENT_ROUTE_REQUEST_CONCURRENCY = 4
const MAX_OPTIMIZATION_PLACES = MAX_TRIP_PLACES
const PLANNER_SEARCH_REFRESH_DELAY_MS = 260
const PLANNER_SUGGESTION_RADIUS_METERS = 8000
const PLANNER_MIN_SEARCH_QUERY_LENGTH = 2
const TRIP_PLACE_IMAGE_MAX_WIDTH = 320
const TRIP_PLACE_IMAGE_MAX_HEIGHT = 240
const DUPLICATE_PLACE_ROUTE_BLOCK_MESSAGE =
  'Duplicate places found. Remove duplicates to calculate the recommended shortest route.'
const getSegmentKey = (fromPlace, toPlace) => `${fromPlace?.id || ''}__${toPlace?.id || ''}`

let plannerAutocompleteSessionToken = null
let plannerSuggestTimer = null
let missingTripPlaceImageHydrationRequestId = 0
const plannerSuggestionRequestGate = createRequestGate()

const MOBILE_SHEET_PEEK_VISIBLE_PX = 64
const MOBILE_SHEET_MID_VISIBLE_RATIO = 0.54
const MOBILE_SHEET_FULL_TOP_GAP_PX = 16

function normalizeExpandedMobileSheetSnap(value) {
  return value === 'full' ? 'full' : 'mid'
}

function getStoredExpandedMobileSheetSnap() {
  return normalizeExpandedMobileSheetSnap(lastExpandedMobileSheetSnap.value)
}

function getMobileSheetBodyScrollTop() {
  const bodyEl = mobileSheetBodyEl.value
  if (!bodyEl) return 0

  const scrollTop = Number(bodyEl.scrollTop)
  if (!Number.isFinite(scrollTop) || scrollTop <= 0) return 0
  return Math.max(0, Math.trunc(scrollTop))
}

function preserveMobileSheetContext({ snap = mobileSheetSnap.value } = {}) {
  if (!props.mobile) return
  if (snap === 'mid' || snap === 'full') {
    lastExpandedMobileSheetSnap.value = snap
  }
  preservedMobileSheetBodyScrollTop.value = getMobileSheetBodyScrollTop()
}

function restoreMobileSheetBodyScrollTop(value) {
  const bodyEl = mobileSheetBodyEl.value
  if (!bodyEl) return

  const parsed = Number(value)
  const normalized = Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0
  const maxScrollTop = Math.max(0, (Number(bodyEl.scrollHeight) || 0) - (Number(bodyEl.clientHeight) || 0))
  const nextScrollTop = Math.min(normalized, maxScrollTop)

  bodyEl.scrollTop = nextScrollTop
  preservedMobileSheetBodyScrollTop.value = nextScrollTop
}

function schedulePreservedMobileSheetBodyScrollRestore() {
  if (!props.mobile || isMobilePeekState.value) {
    shouldRestorePreservedMobileSheetBodyScroll.value = false
    return
  }

  const nextScrollTop = preservedMobileSheetBodyScrollTop.value
  if (nextScrollTop <= 0) {
    shouldRestorePreservedMobileSheetBodyScroll.value = false
    return
  }

  nextTick(() => {
    if (!props.mobile || isMobilePeekState.value) return

    const currentScrollTop = getMobileSheetBodyScrollTop()
    if (Math.abs(currentScrollTop - nextScrollTop) <= 2) {
      shouldRestorePreservedMobileSheetBodyScroll.value = false
      return
    }

    restoreMobileSheetBodyScrollTop(nextScrollTop)
    shouldRestorePreservedMobileSheetBodyScroll.value = false
  })
}

function handleMobileSheetBodyScroll() {
  if (!props.mobile || isMobilePeekState.value) return
  preservedMobileSheetBodyScrollTop.value = getMobileSheetBodyScrollTop()
}

const {
  sheetTop: mobileSheetTop,
  sheetSnap: mobileSheetSnap,
  sheetDragState: mobileSheetDragState,
  sheetTransitionEnabled: mobileSheetTransitionEnabled,
  snapTo: snapMobileSheetTo,
  handlePointerDown: handleMobileSheetPointerDown,
  consumePendingClick: consumePendingSheetTapClick,
  start: startMobileBottomSheet,
  stop: stopMobileBottomSheet
} = useMobileBottomSheet({
  enabled: () => props.mobile,
  defaultSnap: () => 'mid',
  fullTop: () => MOBILE_SHEET_FULL_TOP_GAP_PX,
  peekVisible: () => MOBILE_SHEET_PEEK_VISIBLE_PX,
  midVisibleRatio: () => MOBILE_SHEET_MID_VISIBLE_RATIO,
  onTopChange: (top) => {
    emit('mobile-sheet-top-change', top)
  },
  onTap: () => {
    if (!props.mobile) return null
    if (mobileSheetSnap.value === 'peek') return getStoredExpandedMobileSheetSnap()
    if (mobileSheetSnap.value === 'mid') return 'full'
    if (mobileSheetSnap.value === 'full') return 'mid'
    return null
  }
})

const buildPolylineOptions = (mode) => ({
  strokeColor: getModeStrokeColor(mode),
  strokeOpacity: 0.9,
  strokeWeight: 4
})

const normalizeTripPlaceId = (value) => String(value ?? '').trim()

const getTripPlaceDuplicateIdentity = (place) =>
  normalizePlaceId(place?.sourcePlaceId || place?.id)

const hasDuplicateTripPlaces = computed(() => {
  const seen = new Set()
  for (const place of savedPlaces.value) {
    const identity = getTripPlaceDuplicateIdentity(place)
    if (!identity) continue
    if (seen.has(identity)) return true
    seen.add(identity)
  }
  return false
})

const mobileShellStyle = computed(() =>
  props.mobile
    ? {
        '--mobile-bottom-inset': `${Math.max(0, Number(props.mobileBottomInset) || 0)}px`
      }
    : null
)

const mobileSheetStyle = computed(() => {
  if (!props.mobile) return null
  return {
    top: `${mobileSheetTop.value}px`,
    transition: mobileSheetTransitionEnabled.value ? undefined : 'none'
  }
})

const isMobilePeekState = computed(() => props.mobile && mobileSheetSnap.value === 'peek')
const isMobileContentScrollEnabled = computed(() => !props.mobile || mobileSheetSnap.value !== 'peek')
const showMobileSearchSlot = computed(() => props.mobile && mobileSheetSnap.value !== 'full')
const expandMobileSheet = () => {
  if (!props.mobile || !isMobilePeekState.value) return
  snapMobileSheetTo(getStoredExpandedMobileSheetSnap(), { animate: true })
}
const handleSheetClickCapture = (event) => {
  consumePendingSheetTapClick(event)
}
const mobileMapControlsStyle = computed(() => {
  if (!props.mobile || !Number.isFinite(mobileSheetTop.value)) return null

  const top = Math.max(24, Math.trunc(Number(mobileSheetTop.value) - 140))
  return {
    top: `${top}px`,
    right: '12px',
    bottom: 'auto',
    alignItems: 'flex-end',
    gap: '8px'
  }
})

const formatTripMarkerLabel = (label) => {
  const normalized = String(label || '').trim()
  if (!normalized) return 'Location'
  if (normalized.length <= 24) return normalized
  return `${normalized.slice(0, 23)}…`
}

const buildTripPlaceMarkerLabelText = (label) =>
  formatTripMarkerLabel(label)

const buildTripPlaceMarkerTitle = (label) => {
  const normalized = String(label || '').trim() || 'Location'
  return normalized
}

const buildTripPlaceMarkerContent = (index, label) => {
  const markerContent = document.createElement('div')
  markerContent.className = 'trip-place-marker'

  const text = document.createElement('span')
  text.className = 'trip-place-marker-label'
  text.textContent = buildTripPlaceMarkerLabelText(label)

  const dot = document.createElement('span')
  dot.className = 'trip-place-marker-dot'
  dot.textContent = String(index + 1)

  markerContent.appendChild(text)
  markerContent.appendChild(dot)
  return markerContent
}

const applyTripMarkerVisualState = (markerEl, isHovered) => {
  if (!markerEl) return
  const markerContent = markerEl.querySelector('.trip-place-marker')
  if (!markerContent) return
  markerContent.classList.toggle('is-hovered', Boolean(isHovered))
  const nextZIndex = isHovered ? HOVERED_MARKER_Z_INDEX : DEFAULT_MARKER_Z_INDEX
  markerEl.style.zIndex = String(nextZIndex)
  markerEl.setAttribute('z-index', String(nextZIndex))
  if ('zIndex' in markerEl) {
    markerEl.zIndex = nextZIndex
  }
}

const findPlaceById = (placeId) => {
  const normalizedId = normalizeTripPlaceId(placeId)
  if (!normalizedId) return null
  return savedPlaces.value.find((place) => normalizeTripPlaceId(place?.id) === normalizedId) || null
}

const setHoveredTripPlaceId = (nextId) => {
  const normalizedNextId = normalizeTripPlaceId(nextId)
  const normalizedCurrentId = normalizeTripPlaceId(hoveredTripPlaceId.value)
  if (normalizedCurrentId === normalizedNextId) return

  if (normalizedCurrentId) {
    const previousMarker = findPlaceById(normalizedCurrentId)?.markerEl
    applyTripMarkerVisualState(previousMarker, false)
  }

  hoveredTripPlaceId.value = normalizedNextId || ''

  if (normalizedNextId) {
    const nextMarker = findPlaceById(normalizedNextId)?.markerEl
    applyTripMarkerVisualState(nextMarker, true)
  }
}

const attachTripMarkerInteractions = ({ markerEl, markerContent, placeId }) => {
  if (!markerEl || !markerContent) return
  const normalizedId = normalizeTripPlaceId(placeId)
  if (!normalizedId) return

  markerEl.setAttribute('gmp-clickable', '')

  markerContent.addEventListener('mouseenter', () => {
    setHoveredTripPlaceId(normalizedId)
  })

  markerContent.addEventListener('mouseleave', () => {
    if (normalizeTripPlaceId(hoveredTripPlaceId.value) === normalizedId) {
      setHoveredTripPlaceId('')
    }
  })

  markerContent.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    void focusPlaceCardFromMarker(normalizedId)
  })
}

const focusPlaceCardFromMarker = async (placeId) => {
  const normalizedId = normalizeTripPlaceId(placeId)
  if (!normalizedId) return
  setHoveredTripPlaceId(normalizedId)
  if (panelCollapsed.value) {
    panelCollapsed.value = false
    await nextTick()
  }
  plannerPanelEl.value?.scrollToPlace?.(normalizedId)
}

const updatePlaceMarkerNumbers = () => {
  for (let index = 0; index < savedPlaces.value.length; index += 1) {
    const place = savedPlaces.value[index]
    if (!place?.markerEl) continue

    let markerContent = place.markerEl.querySelector('.trip-place-marker')
    if (!markerContent) {
      markerContent = buildTripPlaceMarkerContent(index, place.label)
      attachTripMarkerInteractions({
        markerEl: place.markerEl,
        markerContent,
        placeId: place.id
      })
      place.markerEl.replaceChildren(markerContent)
    } else {
      const labelEl = markerContent.querySelector('.trip-place-marker-label')
      if (labelEl) {
        labelEl.textContent = buildTripPlaceMarkerLabelText(place.label)
      }
      const dotEl = markerContent.querySelector('.trip-place-marker-dot')
      if (dotEl) {
        dotEl.textContent = String(index + 1)
      }
    }

    place.markerEl.title = buildTripPlaceMarkerTitle(place.label)
    applyTripMarkerVisualState(
      place.markerEl,
      normalizeTripPlaceId(place.id) === normalizeTripPlaceId(hoveredTripPlaceId.value)
    )
  }

  const hasHoveredPlace =
    hoveredTripPlaceId.value &&
    savedPlaces.value.some(
      (place) => normalizeTripPlaceId(place?.id) === normalizeTripPlaceId(hoveredTripPlaceId.value)
    )
  if (!hasHoveredPlace && hoveredTripPlaceId.value) {
    setHoveredTripPlaceId('')
  }
}

const resolvePlaceIdFromInput = (placeId) => {
  const found = findPlaceById(placeId)
  return found?.id ?? null
}

const resetPlannerAutocompleteSession = () => {
  plannerAutocompleteSessionToken = null
}

const clearPlannerSuggestTimer = () => {
  if (!plannerSuggestTimer) return
  clearTimeout(plannerSuggestTimer)
  plannerSuggestTimer = null
}

const invalidatePlannerSuggestionSearch = () => {
  clearPlannerSuggestTimer()
  plannerSuggestionRequestGate.invalidate()
}

const ensurePlannerAutocompleteSessionToken = async () => {
  if (plannerAutocompleteSessionToken) {
    return plannerAutocompleteSessionToken
  }
  plannerAutocompleteSessionToken = await createPlacesSessionToken()
  return plannerAutocompleteSessionToken
}

const getPlannerSearchOrigin = () => {
  const origin = getAutocompleteOrigin()
  if (!origin) return null
  const lat = Number(origin.lat)
  const lng = Number(origin.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

const createTripMarkerElement = (place, index) => {
  if (!mapEl.value) return null
  const markerEl = document.createElement('gmp-advanced-marker')
  markerEl.position = place.position
  markerEl.title = place.label
  markerEl.setAttribute('anchor-left', '-50%')
  markerEl.setAttribute('anchor-top', '-50%')
  const markerContent = buildTripPlaceMarkerContent(index, place.label)
  attachTripMarkerInteractions({
    markerEl,
    markerContent,
    placeId: place.id
  })
  markerEl.appendChild(markerContent)
  mapEl.value.appendChild(markerEl)
  return markerEl
}

const focusTripPlaceById = async (placeId) => {
  const normalizedId = normalizeTripPlaceId(placeId)
  if (!normalizedId) return
  if (props.mobile) {
    snapMobileSheetTo('full', { animate: true })
    await nextTick()
    mobilePlacesSidebarEl.value?.scrollToPlace?.(normalizedId)
    return
  }
  if (panelCollapsed.value) {
    panelCollapsed.value = false
    await nextTick()
  }
  plannerPanelEl.value?.scrollToPlace?.(normalizedId)
}

const openTripLimitModal = () => {
  tripLimitMessage.value = `This trip already has ${MAX_TRIP_PLACES} places. Remove one before adding another.`
  showTripLimitModal.value = true
}

const closeTripLimitModal = () => {
  showTripLimitModal.value = false
  tripLimitMessage.value = ''
}

const resolveTripPlaceImage = (placeDetails, { fallbackImage = '' } = {}) => {
  const normalizedFallbackImage = String(fallbackImage || '').trim()
  const photoRef = String(placeDetails?.photos?.[0]?.photo_reference || '').trim()

  const resolvedImage = buildPhotoProxyUrl(
    photoRef,
    {
      maxWidth: TRIP_PLACE_IMAGE_MAX_WIDTH,
      maxHeight: TRIP_PLACE_IMAGE_MAX_HEIGHT
    }
  )

  return String(resolvedImage || normalizedFallbackImage).trim()
}

const addTripPlaceFromDetails = async (
  placeDetails,
  { fallbackLabel = '', fallbackAddress = '', fallbackImage = '' } = {}
) => {
  if (savedPlaces.value.length >= MAX_TRIP_PLACES) {
    openTripLimitModal()
    return null
  }

  const sourcePlaceId = normalizePlaceId(placeDetails?.place_id || placeDetails?.id)
  const location = toLatLngLiteral(placeDetails?.geometry?.location)
  if (!location) return null

  const placeLabel = String(placeDetails?.name || fallbackLabel || 'Location').trim() || 'Location'
  const placeAddress = String(placeDetails?.formatted_address || fallbackAddress || '').trim()
  const placeImage = resolveTripPlaceImage(placeDetails, {
    fallbackLabel: placeLabel,
    fallbackAddress: placeAddress,
    fallbackImage
  })
  const nextId = `trip-place-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  const nextPlace = {
    id: nextId,
    sourcePlaceId,
    label: placeLabel,
    address: placeAddress,
    image: placeImage,
    position: location,
    markerEl: null
  }

  nextPlace.markerEl = createTripMarkerElement(nextPlace, savedPlaces.value.length)
  savedPlaces.value = [...savedPlaces.value, nextPlace]
  optimizeError.value = ''
  updatePlaceMarkerNumbers()

  if (mapEl.value) {
    mapEl.value.center = location
    const zoom = Math.max(getCurrentMapZoom(), 14)
    mapEl.value.zoom = zoom
    setMapViewport({ center: location, zoom })
  }
  resolvedCenter.value = location

  persistState()
  void updateRoute()
  await focusTripPlaceById(nextPlace.id)
  return nextPlace
}

const fetchPlannerSuggestions = async (query) => {
  const requestId = plannerSuggestionRequestGate.issue()
  const origin = getPlannerSearchOrigin()
  const locationBias = origin
    ? {
        center: origin,
        radius: PLANNER_SUGGESTION_RADIUS_METERS
      }
    : null

  try {
    const sessionToken = await ensurePlannerAutocompleteSessionToken()
    const autocompleteData = await fetchPlacesAutocomplete({
      input: query,
      ...(locationBias ? { locationBias } : {}),
      ...(sessionToken ? { sessionToken } : {})
    })
    if (!plannerSuggestionRequestGate.isActive(requestId)) return
    const predictions = Array.isArray(autocompleteData?.predictions) ? autocompleteData.predictions : []
    plannerGlobalSuggestions.value = dedupeSuggestions(mapPredictions(predictions))
  } catch (error) {
    if (!plannerSuggestionRequestGate.isActive(requestId)) return
    plannerGlobalSuggestions.value = []
    console.error('Planner suggestions error:', error)
  }
}

const handlePlannerSearchInput = () => {
  const query = String(plannerSearchQuery.value || '').trim()
  if (query.length < PLANNER_MIN_SEARCH_QUERY_LENGTH) {
    invalidatePlannerSuggestionSearch()
    plannerGlobalSuggestions.value = []
    return
  }

  clearPlannerSuggestTimer()
  plannerSuggestionRequestGate.invalidate()
  plannerSuggestTimer = setTimeout(() => {
    plannerSuggestTimer = null
    void fetchPlannerSuggestions(query)
  }, PLANNER_SEARCH_REFRESH_DELAY_MS)
}

const handlePlannerSearchFocus = () => {
  const query = String(plannerSearchQuery.value || '').trim()
  if (!query || plannerGlobalSuggestions.value.length) return
  void fetchPlannerSuggestions(query)
}

const handlePlannerSearchBlur = () => {
  setTimeout(() => {
    plannerGlobalSuggestions.value = []
  }, 120)
}

const clearPlannerSearch = () => {
  plannerSearchQuery.value = ''
  plannerGlobalSuggestions.value = []
  invalidatePlannerSuggestionSearch()
  resetPlannerAutocompleteSession()
}

const selectPlannerSuggestion = async (suggestion) => {
  const placeId = normalizePlaceId(suggestion?.id)
  if (!placeId) return

  try {
    const response = await fetchMapsPlaceDetails({
      placeId,
      fields: mapPlaceDetailsFields(['place_id', 'name', 'formatted_address', 'geometry', 'photos'])
    })
    const placeDetails = response?.place
    if (!placeDetails) return

    plannerSearchQuery.value = String(placeDetails?.name || suggestion?.primary || '').trim()
    plannerGlobalSuggestions.value = []
    resetPlannerAutocompleteSession()

    await addTripPlaceFromDetails(placeDetails, {
      fallbackLabel: suggestion?.primary || '',
      fallbackAddress: suggestion?.secondary || suggestion?.description || '',
      fallbackImage: suggestion?.image || ''
    })
  } catch (error) {
    console.error('Select planner suggestion error:', error)
  }
}
const {
  mapEl,
  previewMarkerEl,
  mapLocatePulseEl,
  locationControlTitle,
  mapSizeStyle,
  getInitialMapZoom,
  syncMapViewportRefs,
  syncSharedMapViewport,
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
  clearCurrentLocationMarker: clearCurrentLocationMarkerBridge,
  fetchCurrentLocation,
  playLocationClickEffect
} = useCurrentLocationMapBridge({
  currentLocationRef: currentLocation,
  currentLocationMarkerRef: currentLocationMarkerEl,
  isLiveLocationPendingRef: isLiveLocationPending,
  mapEl,
  mapLocatePulseEl,
  setMapViewport,
  defaultZoom: () => props.zoom,
  markerClassName: 'current-location-marker',
  onBeforeSetLocation: () => {
    locateError.value = ''
  },
  onAfterSetLocation: (coords) => {
    resolvedCenter.value = coords
  },
  onGeolocationUnsupported: (error) => {
    locateError.value = error?.message || 'Geolocation is not supported'
  },
  onGeolocationError: () => {
    locateError.value = 'Location failed. Check browser permissions.'
  }
})

const handleMapIdle = () => {
  syncSharedMapViewport()
}

const fitMapToMarkers = (mapOptions) => {
  if (!mapEl.value?.innerMap) {
    return
  }

  if (!savedPlaces.value.length) {
    if (previewMarkerEl.value?.position) {
      mapEl.value.center = previewMarkerEl.value.position
      const zoom = Math.max(mapOptions.zoom || 11, 14)
      mapEl.value.zoom = zoom
      setMapViewport({
        center: toLatLngLiteral(previewMarkerEl.value.position),
        zoom
      })
    } else {
      mapEl.value.center = mapOptions.center
      const zoom = mapOptions.zoom || 11
      mapEl.value.zoom = zoom
      setMapViewport({
        center: toLatLngLiteral(mapOptions.center),
        zoom
      })
    }
    return
  }

  if (savedPlaces.value.length === 1) {
    mapEl.value.center = savedPlaces.value[0].position
    const zoom = Math.max(mapOptions.zoom || 11, 14)
    mapEl.value.zoom = zoom
    setMapViewport({
      center: toLatLngLiteral(savedPlaces.value[0].position),
      zoom
    })
    return
  }

  if (!window.google?.maps?.LatLngBounds) {
    return
  }

  const bounds = new window.google.maps.LatLngBounds()
  for (const place of savedPlaces.value) {
    bounds.extend(place.position)
  }
  mapEl.value.innerMap.fitBounds(bounds, 80)
}

const formatDuration = (seconds) => {
  if (!Number.isFinite(seconds)) return ''
  const totalMinutes = Math.round(seconds / 60)
  if (totalMinutes < 60) return `${totalMinutes} min`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`
}

const formatDistance = (meters) => {
  if (!Number.isFinite(meters) || meters < 0) return ''
  if (meters < 1000) return `${Math.round(meters)} m`

  const kilometers = meters / 1000
  const rounded = kilometers >= 10 ? Math.round(kilometers) : Math.round(kilometers * 10) / 10
  return `${rounded} km`
}

const stripHtml = (html) => {
  if (!html) return ''
  const wrapper = document.createElement('div')
  wrapper.innerHTML = html
  return (wrapper.textContent || '').trim()
}

const getAutocompleteOrigin = () => {
  if (currentLocation.value) return currentLocation.value
  if (resolvedCenter.value) return resolvedCenter.value
  if (mapEl.value?.innerMap?.getCenter) {
    const center = mapEl.value.innerMap.getCenter()
    if (center) {
      return { lat: center.lat(), lng: center.lng() }
    }
  }
  return null
}

const clearRouteSummary = () => {
  routeSummary.value = null
  showRouteDetailsModal.value = false
  routeSegments.value = []
}

const resetSegmentModes = () => {
  for (const key of Object.keys(segmentModeByKey)) {
    delete segmentModeByKey[key]
  }
  for (const key of Object.keys(segmentDurationMinutesByKey)) {
    delete segmentDurationMinutesByKey[key]
  }
}

const collectValidSegmentKeys = (places = []) => {
  const keys = new Set()
  for (let index = 0; index < places.length - 1; index += 1) {
    keys.add(getSegmentKey(places[index], places[index + 1]))
  }
  return keys
}

const pruneSegmentMetadata = (places = savedPlaces.value) => {
  const validKeys = collectValidSegmentKeys(places)
  for (const key of Object.keys(segmentModeByKey)) {
    if (!validKeys.has(key)) {
      delete segmentModeByKey[key]
    }
  }
  for (const key of Object.keys(segmentDurationMinutesByKey)) {
    if (!validKeys.has(key)) {
      delete segmentDurationMinutesByKey[key]
    }
  }
}

const openTripsPanel = () => {
  panelCollapsed.value = false
}

const toggleMobileSheetFromNav = () => {
  if (!props.mobile) return

  if (mobileSheetSnap.value === 'full') {
    snapMobileSheetTo('mid', { animate: true })
    return
  }

  if (mobileSheetSnap.value === 'mid') {
    snapMobileSheetTo('full', { animate: true })
    return
  }

  snapMobileSheetTo(getStoredExpandedMobileSheetSnap(), { animate: true })
}

watch(
  mobileSheetSnap,
  (nextSnap, prevSnap) => {
    if (!props.mobile) return

    if (nextSnap === 'peek') {
      preserveMobileSheetContext({ snap: prevSnap })
      shouldRestorePreservedMobileSheetBodyScroll.value = preservedMobileSheetBodyScrollTop.value > 0
      return
    }

    if (nextSnap === 'mid' || nextSnap === 'full') {
      lastExpandedMobileSheetSnap.value = nextSnap
      if (prevSnap === 'peek' && shouldRestorePreservedMobileSheetBodyScroll.value) {
        schedulePreservedMobileSheetBodyScrollRestore()
        return
      }
    }

    shouldRestorePreservedMobileSheetBodyScroll.value = false
  }
)

watch(
  () => props.mobile,
  (isMobile) => {
    if (isMobile) return
    lastExpandedMobileSheetSnap.value = 'mid'
    preservedMobileSheetBodyScrollTop.value = 0
    shouldRestorePreservedMobileSheetBodyScroll.value = false
  },
  { immediate: true }
)

const openExplorePage = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  router.push('/explore')
}

const handleDockToggle = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
    setDockExpanded(true)
    return
  }
  toggleDock()
}

const openChatsPage = () => {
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

const clearCurrentLocationMarker = () => {
  clearCurrentLocationMarkerBridge()
}

const locateCurrentLocation = async () => {
  playLocationClickEffect()
  if (isLiveLocationPending.value) return

  isLiveLocationPending.value = true
  try {
    await fetchCurrentLocation({ center: true })
  } catch (error) {
    console.warn('Locate current location failed', error)
  } finally {
    isLiveLocationPending.value = false
  }
}

const getPlannerStorageKey = () => {
  const normalized = String(props.stateStorageKey || '').trim()
  return normalized || 'mlm-route-state-v1'
}

const normalizePlaceImageUrl = (value) => String(value || '').trim()

const prefetchTripPlaceImages = (places = savedPlaces.value) => {
  const nextUrls = (Array.isArray(places) ? places : [])
    .map((place) => normalizePlaceImageUrl(place?.image))
    .filter((url) => Boolean(url) && !prefetchedTripPlaceImageUrls.has(url))

  if (!nextUrls.length) return

  for (const url of nextUrls) {
    prefetchedTripPlaceImageUrls.add(url)
  }

  void prefetchPhotoUrls(nextUrls)
}

const persistState = () => {
  pruneSegmentMetadata()
  const places = savedPlaces.value
      .map((place) => ({
        id: place.id,
        sourcePlaceId: place.sourcePlaceId || '',
        label: place.label,
        address: place.address,
        image: normalizePlaceImageUrl(place.image),
        position: toLatLngLiteral(place.position)
      }))
      .filter((place) => place.position)

  prefetchTripPlaceImages(places)

  const payload = {
    places,
    selectedStartId: selectedStartId.value,
    selectedEndId: selectedEndId.value,
    isStartLocked: isStartLocked.value,
    isEndLocked: isEndLocked.value,
    segmentModeByKey: Object.fromEntries(
      Object.entries(segmentModeByKey).filter(([, value]) => typeof value === 'string' && value)
    ),
    segmentDurationMinutesByKey: Object.fromEntries(
      Object.entries(segmentDurationMinutesByKey).filter(([, value]) =>
        (typeof value === 'number' && Number.isFinite(value) && value >= 0) ||
        (typeof value === 'string' && value.trim() !== '')
      )
    )
  }

  writeJsonStorage(getPlannerStorageKey(), payload, {
    errorLabel: 'Trip planner places'
  })
}

const hydrateMissingTripPlaceImages = async (places = savedPlaces.value) => {
  const queue = (Array.isArray(places) ? places : []).filter((place) => {
    if (normalizePlaceImageUrl(place?.image)) return false
    return Boolean(normalizePlaceId(place?.sourcePlaceId || ''))
  })

  if (!queue.length) return

  const requestId = ++missingTripPlaceImageHydrationRequestId
  let changed = false

  for (const snapshotPlace of queue) {
    if (requestId !== missingTripPlaceImageHydrationRequestId) return

    const sourcePlaceId = normalizePlaceId(snapshotPlace?.sourcePlaceId || '')
    if (!sourcePlaceId) continue

    try {
      const response = await fetchMapsPlaceDetails({
        placeId: sourcePlaceId,
        fields: mapPlaceDetailsFields(['place_id', 'name', 'formatted_address', 'photos'])
      })
      if (requestId !== missingTripPlaceImageHydrationRequestId) return

      const placeDetails = response?.place
      if (!placeDetails) continue

      const image = resolveTripPlaceImage(placeDetails, {
        fallbackLabel: snapshotPlace?.label || '',
        fallbackAddress: snapshotPlace?.address || ''
      })
      if (!image) continue

      const targetIndex = savedPlaces.value.findIndex((place) => String(place?.id || '') === String(snapshotPlace?.id || ''))
      if (targetIndex < 0) continue
      if (normalizePlaceImageUrl(savedPlaces.value[targetIndex]?.image)) continue

      savedPlaces.value[targetIndex] = {
        ...savedPlaces.value[targetIndex],
        image
      }
      changed = true
    } catch (error) {
      console.warn('Trip place image hydration failed', error)
    }
  }

  if (!changed) return

  savedPlaces.value = [...savedPlaces.value]
  persistState()
}

const hydratePlaces = (places) => {
  if (!mapEl.value || !Array.isArray(places)) return
  savedPlaces.value = places
      .map((place, index) => ({
        id: place.id || `saved-${index}`,
        sourcePlaceId: place.sourcePlaceId || '',
        label: place.label || 'Location',
        address: place.address || '',
        image: normalizePlaceImageUrl(place.image),
        position: place.position,
        markerEl: null
      }))
      .filter((place) => place.position)

  prefetchTripPlaceImages(savedPlaces.value)

  for (const [index, place] of savedPlaces.value.entries()) {
    place.markerEl = createTripMarkerElement(place, index)
  }

  updatePlaceMarkerNumbers()
  void hydrateMissingTripPlaceImages(savedPlaces.value)
}

const restoreState = () => {
  const parsed = readJsonStorage(getPlannerStorageKey(), null, {
    errorLabel: 'Trip planner places'
  })
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return

  hydratePlaces(parsed?.places)
  selectedStartId.value = resolvePlaceIdFromInput(parsed?.selectedStartId)
  selectedEndId.value = resolvePlaceIdFromInput(parsed?.selectedEndId)
  isStartLocked.value = Boolean(selectedStartId.value)
  isEndLocked.value = Boolean(selectedEndId.value)

  if (parsed?.segmentModeByKey && typeof parsed.segmentModeByKey === 'object') {
    for (const [key, value] of Object.entries(parsed.segmentModeByKey)) {
      if (typeof value === 'string' && value) {
        segmentModeByKey[key] = value
      }
    }
  }

  if (parsed?.segmentDurationMinutesByKey && typeof parsed.segmentDurationMinutesByKey === 'object') {
    for (const [key, value] of Object.entries(parsed.segmentDurationMinutesByKey)) {
      const parsedValue = typeof value === 'string' ? Number(value) : Number(value)
      if (Number.isFinite(parsedValue) && parsedValue >= 0) {
        segmentDurationMinutesByKey[key] = Math.trunc(parsedValue)
      }
    }
  }
}

const handleSelectStart = (idOrNull) => {
  selectedStartId.value = resolvePlaceIdFromInput(idOrNull)
  isStartLocked.value = Boolean(selectedStartId.value)
  optimizeError.value = ''
  persistState()
}

const handleSelectEnd = (idOrNull) => {
  selectedEndId.value = resolvePlaceIdFromInput(idOrNull)
  isEndLocked.value = Boolean(selectedEndId.value)
  optimizeError.value = ''
  persistState()
}

const openRouteDetailsModal = () => {
  if (!routeSummary.value) return
  showRouteDetailsModal.value = true
}

const closeRouteDetailsModal = () => {
  showRouteDetailsModal.value = false
}

const toggleTripDetailsCollapsed = () => {
  tripDetailsCollapsed.value = !tripDetailsCollapsed.value
}

const buildOptimizationCandidates = (places, fixedOrigin, fixedDestination) => {
  if (fixedOrigin && fixedDestination) {
    return [{ origin: fixedOrigin, destination: fixedDestination }]
  }

  if (fixedOrigin) {
    return places
      .filter((place) => place.id !== fixedOrigin.id)
      .map((destination) => ({ origin: fixedOrigin, destination }))
  }

  if (fixedDestination) {
    return places
      .filter((place) => place.id !== fixedDestination.id)
      .map((origin) => ({ origin, destination: fixedDestination }))
  }

  const candidates = []
  for (const origin of places) {
    for (const destination of places) {
      if (origin.id === destination.id) continue
      candidates.push({ origin, destination })
    }
  }
  return candidates
}

const getCandidateWaypointPlaces = (places, origin, destination) =>
  places.filter((place) => place.id !== origin?.id && place.id !== destination?.id)

const getApproxDistanceBetweenPlaces = (fromPlace, toPlace) => {
  const from = toLatLngLiteral(fromPlace?.position)
  const to = toLatLngLiteral(toPlace?.position)
  if (!from || !to) return Number.POSITIVE_INFINITY

  const latDelta = to.lat - from.lat
  const lngDelta = to.lng - from.lng
  const avgLatRadians = ((from.lat + to.lat) / 2) * (Math.PI / 180)
  const adjustedLngDelta = lngDelta * Math.max(0.1, Math.cos(avgLatRadians))

  return Math.sqrt((latDelta ** 2) + (adjustedLngDelta ** 2))
}

const getStraightLineDistanceMeters = (fromPlace, toPlace) => {
  const from = toLatLngLiteral(fromPlace?.position)
  const to = toLatLngLiteral(toPlace?.position)
  if (!from || !to) return null

  const earthRadiusMeters = 6371000
  const lat1 = from.lat * (Math.PI / 180)
  const lat2 = to.lat * (Math.PI / 180)
  const latDelta = (to.lat - from.lat) * (Math.PI / 180)
  const lngDelta = (to.lng - from.lng) * (Math.PI / 180)

  const a =
    (Math.sin(latDelta / 2) ** 2) +
    Math.cos(lat1) * Math.cos(lat2) * (Math.sin(lngDelta / 2) ** 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return earthRadiusMeters * c
}

const estimateWaypointPathDistance = (origin, destination, waypointOrder = []) => {
  const ordered = Array.isArray(waypointOrder) ? waypointOrder : []
  let total = 0
  let previous = origin

  for (const waypoint of ordered) {
    total += getApproxDistanceBetweenPlaces(previous, waypoint)
    previous = waypoint
  }

  total += getApproxDistanceBetweenPlaces(previous, destination)
  return total
}

const buildNearestNeighborWaypointOrder = (origin, waypointPlaces = []) => {
  const remaining = [...(Array.isArray(waypointPlaces) ? waypointPlaces : [])]
  const ordered = []
  let current = origin

  while (remaining.length) {
    let bestIndex = 0
    let bestDistance = Number.POSITIVE_INFINITY

    for (let index = 0; index < remaining.length; index += 1) {
      const candidate = remaining[index]
      const distance = getApproxDistanceBetweenPlaces(current, candidate)
      if (distance < bestDistance) {
        bestDistance = distance
        bestIndex = index
      }
    }

    const [next] = remaining.splice(bestIndex, 1)
    if (!next) break
    ordered.push(next)
    current = next
  }

  return ordered
}

const improveWaypointOrderWithTwoOpt = (origin, destination, waypointOrder = []) => {
  const optimized = [...(Array.isArray(waypointOrder) ? waypointOrder : [])]
  if (optimized.length < 3) return optimized

  let baseline = estimateWaypointPathDistance(origin, destination, optimized)
  let passCount = 0
  let improved = true

  while (improved && passCount < TWO_OPT_MAX_PASSES) {
    improved = false
    passCount += 1

    for (let start = 0; start < optimized.length - 1; start += 1) {
      for (let end = start + 1; end < optimized.length; end += 1) {
        const candidate = [
          ...optimized.slice(0, start),
          ...optimized.slice(start, end + 1).reverse(),
          ...optimized.slice(end + 1)
        ]
        const distance = estimateWaypointPathDistance(origin, destination, candidate)
        if (distance + 1e-9 < baseline) {
          optimized.splice(0, optimized.length, ...candidate)
          baseline = distance
          improved = true
        }
      }
    }
  }

  return optimized
}

const estimateCandidateDistance = (places, candidate) => {
  const origin = candidate?.origin
  const destination = candidate?.destination
  if (!origin || !destination) {
    return Number.POSITIVE_INFINITY
  }

  const waypointPlaces = getCandidateWaypointPlaces(places, origin, destination)
  const nearestNeighborOrder = buildNearestNeighborWaypointOrder(origin, waypointPlaces)
  const optimizedOrder = improveWaypointOrderWithTwoOpt(
    origin,
    destination,
    nearestNeighborOrder
  )

  return estimateWaypointPathDistance(origin, destination, optimizedOrder)
}

const selectOptimizationCandidates = (places, candidates = []) => {
  const normalizedPlaces = Array.isArray(places) ? places : []
  const normalizedCandidates = Array.isArray(candidates) ? candidates : []
  if (normalizedCandidates.length <= EXACT_OPTIMIZATION_CANDIDATE_LIMIT) {
    return normalizedCandidates
  }

  const rankedCandidates = normalizedCandidates
    .map((candidate) => ({
      candidate,
      estimatedDistance: estimateCandidateDistance(normalizedPlaces, candidate)
    }))
    .sort((left, right) => left.estimatedDistance - right.estimatedDistance)

  const evaluationLimit = Math.min(
    HEURISTIC_CANDIDATE_EVALUATION_CEILING,
    Math.max(
      HEURISTIC_CANDIDATE_EVALUATION_FLOOR,
      Math.ceil(normalizedCandidates.length * HEURISTIC_CANDIDATE_EVALUATION_RATIO)
    )
  )

  return rankedCandidates
    .slice(0, evaluationLimit)
    .map((item) => item.candidate)
}

const isBetterOptimizationResult = (candidate, incumbent) => {
  if (!candidate) return false
  if (!incumbent) return true
  if (candidate.totalDistance !== incumbent.totalDistance) {
    return candidate.totalDistance < incumbent.totalDistance
  }
  return candidate.totalDuration < incumbent.totalDuration
}

const calculateShortestRoute = async () => {
  optimizeError.value = ''
  if (hasDuplicateTripPlaces.value) {
    optimizeError.value = DUPLICATE_PLACE_ROUTE_BLOCK_MESSAGE
    return
  }
  if (savedPlaces.value.length < 2) {
    optimizeError.value = 'Add at least two places to calculate the recommended shortest route.'
    return
  }
  if (savedPlaces.value.length > MAX_OPTIMIZATION_PLACES) {
    optimizeError.value = `Route optimization supports up to ${MAX_OPTIMIZATION_PLACES} places. Remove a few stops and try again.`
    return
  }
  if (isOptimizingRoute.value) return

  if (!(await ensureDirections())) {
    optimizeError.value = 'Map is still loading. Please try again.'
    return
  }

  const fixedOrigin = findPlaceById(selectedStartId.value)
  const fixedDestination = findPlaceById(selectedEndId.value)

  const candidates = buildOptimizationCandidates(savedPlaces.value, fixedOrigin, fixedDestination)
  if (!candidates.length) {
    optimizeError.value = 'Pick at least two different stops to optimize the route.'
    return
  }

  const optimizationCandidates = selectOptimizationCandidates(savedPlaces.value, candidates)
  if (!optimizationCandidates.length) {
    optimizeError.value = 'Could not build optimization candidates for the selected route.'
    return
  }

  isOptimizingRoute.value = true
  try {
    const optimizationResults = await runWithConcurrencyLimit(
      optimizationCandidates,
      OPTIMIZATION_ROUTE_REQUEST_CONCURRENCY,
      async (candidate) =>
        requestRoute(candidate.origin, candidate.destination, {
          mode: 'DRIVING',
          includeWaypoints: true,
          optimizeWaypoints: true
        })
    )

    const bestRoute = optimizationResults.reduce((best, result) => {
      return isBetterOptimizationResult(result, best) ? result : best
    }, null)

    if (!bestRoute) {
      optimizeError.value = 'Could not calculate a valid route for the selected constraints.'
      return
    }

    const optimizedPlaces = [
      bestRoute.originPlace,
      ...bestRoute.orderedWaypointPlaces,
      bestRoute.destinationPlace
    ]

    const placeById = new Map(savedPlaces.value.map((place) => [String(place.id), place]))
    const orderedIds = []
    const orderedIdSet = new Set()

    for (const place of optimizedPlaces) {
      const id = String(place?.id || '')
      if (!id || orderedIdSet.has(id)) continue
      orderedIdSet.add(id)
      orderedIds.push(id)
    }

    for (const place of savedPlaces.value) {
      const id = String(place?.id || '')
      if (!id || orderedIdSet.has(id)) continue
      orderedIdSet.add(id)
      orderedIds.push(id)
    }

    savedPlaces.value = orderedIds.map((id) => placeById.get(id)).filter(Boolean)
    optimizeError.value = ''
    updatePlaceMarkerNumbers()
    persistState()
    await updateRoute()
  } catch (error) {
    console.warn('Failed to optimize route', error)
    optimizeError.value = 'Failed to calculate the recommended shortest route. Please try again.'
  } finally {
    isOptimizingRoute.value = false
  }
}

const ensureDirections = async () => {
  if (!mapEl.value?.innerMap || !window.google?.maps) {
    return false
  }

  if (window.google.maps.importLibrary) {
    try {
      await window.google.maps.importLibrary('routes')
    } catch {
      // Library might already be available via api loader.
    }
  }

  if (!directionsService) {
    directionsService = new window.google.maps.DirectionsService()
  }

  if (!directionsRenderer) {
    directionsRenderer = new window.google.maps.DirectionsRenderer({
      map: mapEl.value.innerMap,
      suppressMarkers: true,
      preserveViewport: true
    })
  } else {
    directionsRenderer.setMap(mapEl.value.innerMap)
  }

  return true
}

const clearExtraRenderers = () => {
  for (const renderer of extraDirectionsRenderers) {
    renderer.setMap(null)
  }
  extraDirectionsRenderers = []
}

const clearExtraPolylines = () => {
  for (const polyline of extraPolylines) {
    polyline.setMap(null)
  }
  extraPolylines = []
}

const resolveTravelMode = (mode) =>
    window.google.maps.TravelMode[mode] || window.google.maps.TravelMode.DRIVING

const buildSegmentModes = (orderedPlaces) => {
  if (!orderedPlaces?.length || orderedPlaces.length < 2) return []
  const segments = []
  for (let index = 0; index < orderedPlaces.length - 1; index += 1) {
    const fromPlace = orderedPlaces[index]
    const toPlace = orderedPlaces[index + 1]
    const key = getSegmentKey(fromPlace, toPlace)
    const existingMode = segmentModeByKey[key]
    const mode = existingMode || travelMode.value
    const existingDurationMinutes = segmentDurationMinutesByKey[key]
    segmentModeByKey[key] = mode
    segments.push({ key, fromPlace, toPlace, mode, durationMinutes: existingDurationMinutes ?? null })
  }
  return segments
}

const setSegmentMode = (index, mode) => {
  const segment = routeSegments.value[index]
  if (!segment || !mode) return
  segmentModeByKey[segment.key] = mode
  routeSegments.value[index] = { ...segment, mode }
  persistState()
  void updateRoute()
}

const setSegmentDurationMinutes = (index, minutes) => {
  const segment = routeSegments.value[index]
  if (!segment) return

  const raw = String(minutes ?? '').trim()
  if (!raw) {
    delete segmentDurationMinutesByKey[segment.key]
  } else {
    const value = Number(raw)
    if (Number.isFinite(value) && value >= 0) {
      segmentDurationMinutesByKey[segment.key] = Math.trunc(value)
    }
  }

  routeSegments.value[index] = {
    ...segment,
    durationMinutes: segmentDurationMinutesByKey[segment.key] ?? null
  }
  persistState()
  void updateRoute()
}

const handleSegmentModeChange = (payload = {}) => {
  const index = Number(payload?.index)
  const mode = String(payload?.mode || '').trim()
  if (!Number.isInteger(index) || !mode) return
  setSegmentMode(index, mode)
}

const handleSegmentDurationChange = (payload = {}) => {
  const index = Number(payload?.index)
  if (!Number.isInteger(index)) return
  setSegmentDurationMinutes(index, payload?.minutes ?? '')
}

const handleReorderPlaces = (payload = {}) => {
  const fromIndex = Number(payload?.fromIndex)
  const toIndex = Number(payload?.toIndex)
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) return
  optimizeError.value = ''
  reorderPlaces(fromIndex, toIndex)
}

const getOrderedPlacesForRoute = () => [...savedPlaces.value]

const reorderPlaces = (fromIndex, toIndex) => {
  const from = Number(fromIndex)
  const to = Number(toIndex)
  if (!Number.isInteger(from) || !Number.isInteger(to)) return
  if (from === to) return
  if (from < 0 || to < 0 || from >= savedPlaces.value.length || to >= savedPlaces.value.length) {
    return
  }
  const updated = [...savedPlaces.value]
  const [moved] = updated.splice(from, 1)
  updated.splice(to, 0, moved)
  savedPlaces.value = updated
  optimizeError.value = ''
  updatePlaceMarkerNumbers()
  persistState()
  void updateRoute()
}

const getOrderedWaypointPlaces = (waypointPlaces, route) => {
  if (!waypointPlaces.length) return []
  const order = route?.waypoint_order
  if (order?.length) {
    return order.map((index) => waypointPlaces[index]).filter(Boolean)
  }
  return waypointPlaces
}

const mapLegs = (route) =>
    route.legs.map((leg) => ({
      startAddress: leg.start_address || '',
      endAddress: leg.end_address || '',
      distanceText: leg.distance?.text || formatDistance(leg.distance?.value),
      durationText: leg.duration?.text || formatDuration(leg.duration?.value),
      steps: (leg.steps || []).map((step) => ({
        instruction: stripHtml(step.instructions),
        durationText: step.duration?.text || formatDuration(step.duration?.value)
      }))
    }))

const buildWaypoints = (places) =>
    places.map((place) => ({
      location: place.position,
      stopover: true
    }))

const getWaypointPlaces = (originPlace, destinationPlace) => {
  if (!originPlace || !destinationPlace) return []
  if (originPlace.id === destinationPlace.id) {
    return savedPlaces.value.filter((place) => place.id !== originPlace.id)
  }
  return savedPlaces.value.filter(
      (place) => place.id !== originPlace.id && place.id !== destinationPlace.id
  )
}

const getTotalDuration = (route) =>
    route.legs.reduce((sum, leg) => sum + (leg.duration?.value || 0), 0)

const getTotalDistance = (route) =>
    route.legs.reduce((sum, leg) => sum + (leg.distance?.value || 0), 0)

const buildRoutePlaceCacheKey = (place) => {
  const normalizedId = normalizeTripPlaceId(place?.id)
  if (normalizedId) return normalizedId

  const position = toLatLngLiteral(place?.position)
  if (!position) return 'unknown'
  return `${position.lat.toFixed(6)}:${position.lng.toFixed(6)}`
}

const setRouteRequestCacheValue = (cacheKey, value) => {
  if (!cacheKey) return
  if (routeRequestCache.has(cacheKey)) {
    routeRequestCache.delete(cacheKey)
  }
  routeRequestCache.set(cacheKey, value)
  if (routeRequestCache.size <= ROUTE_REQUEST_CACHE_MAX_ENTRIES) return
  const oldestKey = routeRequestCache.keys().next().value
  if (oldestKey) {
    routeRequestCache.delete(oldestKey)
  }
}

const buildRouteRequestCacheKey = ({
  originPlace,
  destinationPlace,
  mode,
  includeWaypoints,
  optimizeWaypoints,
  waypointPlaces
}) => {
  const waypointSignature = (Array.isArray(waypointPlaces) ? waypointPlaces : [])
    .map((place) => buildRoutePlaceCacheKey(place))
    .join('>')
  const normalizedWaypointSignature = optimizeWaypoints
    ? waypointSignature.split('>').filter(Boolean).sort((left, right) => left.localeCompare(right)).join('>')
    : waypointSignature

  return [
    buildRoutePlaceCacheKey(originPlace),
    buildRoutePlaceCacheKey(destinationPlace),
    String(mode || ''),
    includeWaypoints ? 'with-waypoints' : 'direct',
    optimizeWaypoints ? 'optimized' : 'ordered',
    normalizedWaypointSignature
  ].join('|')
}

const runWithConcurrencyLimit = async (items, limit, taskRunner) => {
  const queue = Array.isArray(items) ? items : []
  if (!queue.length) return []

  const parsedLimit = Number(limit)
  const workerCount = Math.max(
    1,
    Math.min(queue.length, Number.isFinite(parsedLimit) ? Math.trunc(parsedLimit) : 1)
  )
  const results = new Array(queue.length)
  let cursor = 0

  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < queue.length) {
      const index = cursor
      cursor += 1
      results[index] = await taskRunner(queue[index], index)
    }
  })

  await Promise.all(workers)
  return results
}

const requestRoute = async (
    originPlace,
    destinationPlace,
    { mode = travelMode.value, includeWaypoints = true, optimizeWaypoints = true } = {}
) => {
  const waypointPlaces = includeWaypoints ? getWaypointPlaces(originPlace, destinationPlace) : []
  const shouldOptimizeWaypoints = optimizeWaypoints && waypointPlaces.length > 0
  const cacheKey = buildRouteRequestCacheKey({
    originPlace,
    destinationPlace,
    mode,
    includeWaypoints,
    optimizeWaypoints: shouldOptimizeWaypoints,
    waypointPlaces
  })
  if (routeRequestCache.has(cacheKey)) {
    return routeRequestCache.get(cacheKey)
  }

  const travelModeValue = resolveTravelMode(mode)
  const waypoints = waypointPlaces.length ? buildWaypoints(waypointPlaces) : []
  try {
    const result = await directionsService.route({
      origin: originPlace.position,
      destination: destinationPlace.position,
      waypoints,
      optimizeWaypoints: shouldOptimizeWaypoints,
      travelMode: travelModeValue
    })

    const route = result.routes?.[0]
    if (!route?.legs?.length) {
      return null
    }

    const routePayload = {
      result,
      route,
      originPlace,
      destinationPlace,
      waypointPlaces,
      orderedWaypointPlaces: getOrderedWaypointPlaces(waypointPlaces, route),
      totalDuration: getTotalDuration(route),
      totalDistance: getTotalDistance(route)
    }
    setRouteRequestCacheValue(cacheKey, routePayload)
    return routePayload
  } catch (error) {
    console.warn('Failed to calculate route', error)
    return null
  }
}

const runRouteUpdate = async () => {
  const requestId = ++routeUpdateRequestId

  if (!(await ensureDirections())) {
    return
  }
  if (requestId !== routeUpdateRequestId) {
    return
  }

  clearExtraRenderers()
  clearExtraPolylines()

  if (savedPlaces.value.length < 2) {
    directionsRenderer.setDirections({ routes: [] })
    clearRouteSummary()
    return
  }

  const orderedPlaces = getOrderedPlacesForRoute()
  pruneSegmentMetadata(orderedPlaces)
  if (orderedPlaces.length < 2) {
    directionsRenderer.setDirections({ routes: [] })
    clearRouteSummary()
    return
  }

  const segmentModes = buildSegmentModes(orderedPlaces)
  routeSegments.value = segmentModes.map((segment) => ({
    key: segment.key,
    fromLabel: segment.fromPlace?.label || '',
    toLabel: segment.toPlace?.label || '',
    mode: segment.mode,
    durationMinutes: segment.durationMinutes,
    error: ''
  }))

  const segmentResults = []
  const straightLegsByIndex = {}
  const straightDurationByIndex = {}
  const straightDistanceByIndex = {}
  const failedSegments = []
  const routableSegments = []

  for (let index = 0; index < segmentModes.length; index += 1) {
    if (requestId !== routeUpdateRequestId) {
      return
    }
    const segment = segmentModes[index]

    if (STRAIGHT_LINE_MODES.has(segment.mode)) {
      const fromCoords = toLatLngLiteral(segment.fromPlace?.position)
      const toCoords = toLatLngLiteral(segment.toPlace?.position)

      const manualMinutes =
          Number.isFinite(Number(segment.durationMinutes)) && Number(segment.durationMinutes) >= 0
              ? Math.trunc(Number(segment.durationMinutes))
              : null
      straightDurationByIndex[index] = manualMinutes != null ? manualMinutes * 60 : null
      straightDistanceByIndex[index] = getStraightLineDistanceMeters(segment.fromPlace, segment.toPlace)

      if (manualMinutes == null) {
        const next = [...routeSegments.value]
        next[index] = {
          ...next[index],
          error: 'Enter duration (minutes)'
        }
        routeSegments.value = next
      }

      if (mapEl.value?.innerMap && fromCoords && toCoords && window.google?.maps?.Polyline) {
        const strokeColor = getModeStrokeColor(segment.mode)
        const polyline = new window.google.maps.Polyline({
          path: [fromCoords, toCoords],
          geodesic: true,
          strokeColor,
          strokeOpacity: 0.9,
          strokeWeight: 4,
          clickable: false
        })
        polyline.setMap(mapEl.value.innerMap)
        extraPolylines.push(polyline)
      }

      straightLegsByIndex[index] = {
        startAddress: segment.fromPlace?.address || segment.fromPlace?.label || '',
        endAddress: segment.toPlace?.address || segment.toPlace?.label || '',
        distanceText: formatDistance(straightDistanceByIndex[index]),
        durationText: manualMinutes != null ? formatDuration(manualMinutes * 60) : '',
        steps: []
      }
      continue
    }

    routableSegments.push({ segment, index })
  }

  const routableResults = await runWithConcurrencyLimit(
    routableSegments,
    SEGMENT_ROUTE_REQUEST_CONCURRENCY,
    async ({ segment, index }) => {
      if (requestId !== routeUpdateRequestId) {
        return { index, segment, result: null, stale: true }
      }
      const result = await requestRoute(segment.fromPlace, segment.toPlace, {
        mode: segment.mode,
        includeWaypoints: false,
        optimizeWaypoints: false
      })
      return {
        index,
        segment,
        result,
        stale: requestId !== routeUpdateRequestId
      }
    }
  )
  if (requestId !== routeUpdateRequestId) {
    return
  }

  const failedSegmentIndexes = []
  for (const item of routableResults) {
    if (!item || item.stale) continue
    if (!item.result) {
      failedSegmentIndexes.push(item.index)
      failedSegments.push({ index: item.index, key: item.segment.key })
      continue
    }
    segmentResults.push({
      ...item.result,
      mode: item.segment.mode,
      segmentIndex: item.index
    })
  }

  if (failedSegmentIndexes.length) {
    const next = [...routeSegments.value]
    for (const failedIndex of failedSegmentIndexes) {
      if (!next[failedIndex]) continue
      next[failedIndex] = {
        ...next[failedIndex],
        error: 'No route found'
      }
    }
    routeSegments.value = next
  }

  if (requestId !== routeUpdateRequestId) {
    return
  }

  if (segmentResults.length) {
    directionsRenderer.setOptions({ polylineOptions: buildPolylineOptions(segmentResults[0].mode) })
    directionsRenderer.setDirections(segmentResults[0].result)
    for (const segment of segmentResults.slice(1)) {
      const renderer = new window.google.maps.DirectionsRenderer({
        map: mapEl.value.innerMap,
        suppressMarkers: true,
        preserveViewport: true,
        polylineOptions: buildPolylineOptions(segment.mode)
      })
      renderer.setDirections(segment.result)
      extraDirectionsRenderers.push(renderer)
    }
  } else {
    directionsRenderer.setDirections({ routes: [] })
  }

  if (requestId !== routeUpdateRequestId) {
    return
  }

    const orderedLabels = orderedPlaces.map((place) => place.label).filter(Boolean)

    const directionsResultByIndex = Object.fromEntries(
      segmentResults.map((item) => [item.segmentIndex, item])
    )

    const legs = segmentModes
      .map((segment, index) => {
      if (STRAIGHT_LINE_MODES.has(segment.mode)) {
        const leg = straightLegsByIndex[index]
        return leg ? { ...leg, mode: segment.mode } : null
      }

      const found = directionsResultByIndex[index]
      if (!found?.route) return null
      const mappedLeg = mapLegs(found.route)?.[0]
      return mappedLeg ? { ...mappedLeg, mode: segment.mode } : null
      })
      .filter(Boolean)

    const totalDurationSeconds =
      segmentResults.reduce((sum, segment) => sum + segment.totalDuration, 0) +
      Object.values(straightDurationByIndex).reduce((sum, value) => sum + (value || 0), 0)

    const totalDistanceMeters =
      segmentResults.reduce((sum, segment) => sum + segment.totalDistance, 0) +
      Object.values(straightDistanceByIndex).reduce((sum, value) => sum + (value || 0), 0)

    const hasAnyDuration =
      segmentResults.some((segment) => Number.isFinite(segment.totalDuration) && segment.totalDuration > 0) ||
      Object.values(straightDurationByIndex).some((value) => Number.isFinite(value) && value > 0)

  const hasAnyDistance =
    segmentResults.some((segment) => Number.isFinite(segment.totalDistance) && segment.totalDistance > 0) ||
    Object.values(straightDistanceByIndex).some((value) => Number.isFinite(value) && value > 0)

  const originLabel = orderedPlaces[0]?.label || ''
  const destinationLabel = orderedPlaces[orderedPlaces.length - 1]?.label || ''

  const missingStraightDuration = segmentModes.some(
      (segment, index) => STRAIGHT_LINE_MODES.has(segment.mode) && !Number.isFinite(straightDurationByIndex[index])
  )
  const hasEstimatedStraightDistance = segmentModes.some(
      (segment, index) => STRAIGHT_LINE_MODES.has(segment.mode) && Number.isFinite(straightDistanceByIndex[index])
  )

  const noteParts = []
  if (failedSegments.length) {
    noteParts.push(
        `Some segments could not be routed (${failedSegments.length}/${segmentModes.length}). Try changing travel mode between those cards.`
    )
  }
  if (missingStraightDuration) {
    noteParts.push('Some flight/train segments are missing duration. Enter minutes between cards.')
  }
  if (hasEstimatedStraightDistance) {
    noteParts.push('Flight/train distances are estimated as straight-line distance between stops.')
  }
  const note = noteParts.join(' ')

  routeSummary.value = {
    distanceText: hasAnyDistance ? formatDistance(totalDistanceMeters) : '',
    durationText: hasAnyDuration ? formatDuration(totalDurationSeconds) : '',
    orderedLabels,
    legs,
    segments: routeSegments.value,
    originLabel,
    destinationLabel,
    originAuto: false,
    destinationAuto: false,
    note
  }
}

const updateRoute = () => {
  if (routeUpdateDebounceTimer) {
    clearTimeout(routeUpdateDebounceTimer)
    routeUpdateDebounceTimer = null
  }

  if (!pendingRouteUpdatePromise) {
    pendingRouteUpdatePromise = new Promise((resolve) => {
      resolvePendingRouteUpdate = resolve
    })
  }

  routeUpdateDebounceTimer = setTimeout(async () => {
    routeUpdateDebounceTimer = null
    try {
      await runRouteUpdate()
    } finally {
      const resolve = resolvePendingRouteUpdate
      resolvePendingRouteUpdate = null
      const promiseToResolve = pendingRouteUpdatePromise
      pendingRouteUpdatePromise = null
      if (resolve && promiseToResolve) {
        resolve()
      }
    }
  }, ROUTE_UPDATE_DEBOUNCE_MS)

  return pendingRouteUpdatePromise
}

const removePlace = (id) => {
  const index = savedPlaces.value.findIndex((place) => place.id === id)
  if (index === -1) return

  const [removed] = savedPlaces.value.splice(index, 1)
  if (normalizeTripPlaceId(removed?.id) === normalizeTripPlaceId(hoveredTripPlaceId.value)) {
    setHoveredTripPlaceId('')
  }
  if (removed.markerEl) {
    removed.markerEl.remove()
  }

  updatePlaceMarkerNumbers()
  if (removed.id === selectedStartId.value) {
    selectedStartId.value = null
    isStartLocked.value = false
  }
  if (removed.id === selectedEndId.value) {
    selectedEndId.value = null
    isEndLocked.value = false
  }
  optimizeError.value = ''

  fitMapToMarkers({ center: resolvedCenter.value, zoom: props.zoom })
  persistState()
  if (savedPlaces.value.length < 2) {
    clearRouteSummary()
  }
  void updateRoute()
}

const clearPlaces = () => {
  setHoveredTripPlaceId('')
  for (const place of savedPlaces.value) {
    if (place.markerEl) {
      place.markerEl.remove()
    }
  }
  savedPlaces.value = []
  selectedStartId.value = null
  selectedEndId.value = null
  isStartLocked.value = false
  isEndLocked.value = false
  optimizeError.value = ''
  resetSegmentModes()
  clearRouteSummary()
  fitMapToMarkers({ center: resolvedCenter.value, zoom: props.zoom })
  persistState()
  void updateRoute()
}

watch(hasDuplicateTripPlaces, (hasDuplicates) => {
  if (!hasDuplicates && optimizeError.value === DUPLICATE_PLACE_ROUTE_BLOCK_MESSAGE) {
    optimizeError.value = ''
  }
})

onMounted(async () => {
  startMobileBottomSheet()

  syncMapViewportRefs()

  const apiKey = String(props.apiKey || DEFAULT_GOOGLE_MAPS_API_KEY).trim()

  const loaderConfigured = configureGoogleMapsApiLoader(apiLoaderEl.value, {
    apiKey,
    libraries: 'places,marker,routes'
  })
  if (!loaderConfigured) {
    console.error('Cannot load Google Maps API: set VITE_GOOGLE_MAPS_API_KEY in frontend env.')
    return
  }

  const APILoader = await loadGoogleMapsExtendedApiLoader()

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
  attachMapIdleListener(handleMapIdle)
  syncSharedMapViewport()

  await APILoader.importLibrary('places')
  await APILoader.importLibrary('routes')

  restoreState()
  fitMapToMarkers({ center: resolvedCenter.value, zoom: getInitialMapZoom() })
  void updateRoute()
})

watch(
  () => props.mobile,
  (isMobile) => {
    if (isMobile) {
      panelCollapsed.value = false
      tripDetailsCollapsed.value = false
      return
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  stopMobileBottomSheet()
  isLiveLocationPending.value = false
  clearCurrentLocationMarker()
  removeMapIdleListener()
  if (routeUpdateDebounceTimer) {
    clearTimeout(routeUpdateDebounceTimer)
    routeUpdateDebounceTimer = null
  }
  if (resolvePendingRouteUpdate) {
    resolvePendingRouteUpdate()
    resolvePendingRouteUpdate = null
    pendingRouteUpdatePromise = null
  }
  invalidatePlannerSuggestionSearch()
  resetPlannerAutocompleteSession()
  routeRequestCache.clear()
  routeUpdateRequestId += 1
})

defineExpose({
  toggleMobileSheetFromNav
})
</script>

<template>
  <gmpx-api-loader ref="apiLoaderEl" solution-channel="GMP_QB_addressselection_v4_cABC">
  </gmpx-api-loader>
  <div
    class="map-shell"
    :style="props.mobile ? [mapSizeStyle, mobileShellStyle] : mapSizeStyle"
    :class="{
      'sidebar-collapsed': !props.mobile && panelCollapsed,
      'dock-collapsed': props.showDock && !dockExpanded,
      'no-dock': !props.showDock,
      'is-mobile': props.mobile
    }"
  >
    <template v-if="!props.mobile">
      <aside v-if="props.showDock" class="dock-column">
        <LeftDock
          :dock-expanded="dockExpanded"
          :active-item-override="chatPickerOpen ? 'chat' : ''"
          @toggle-dock="handleDockToggle"
          @open-chat="openChatsPage"
          @new-chat="openNewChatPage"
          @open-trips="openTripsPanel"
          @open-explore="openExplorePage"
        />
      </aside>

      <section class="content-column" :class="{ 'is-hidden': panelCollapsed }">
        <div class="planner-panel-wrap">
          <PlannerPanel
            ref="plannerPanelEl"
            v-model:collapsed="panelCollapsed"
            v-model:search-query="plannerSearchQuery"
            :saved-places="savedPlaces"
            :route-segments="routeSegments"
            :selected-start-id="selectedStartId"
            :selected-end-id="selectedEndId"
            :hovered-place-id="hoveredTripPlaceId"
            :global-suggestions="plannerGlobalSuggestions"
            @clear-places="clearPlaces"
            @segment-mode-change="handleSegmentModeChange"
            @segment-duration-change="handleSegmentDurationChange"
            @reorder-places="handleReorderPlaces"
            @remove-place="removePlace"
            @place-hover-enter="setHoveredTripPlaceId($event)"
            @place-hover-leave="setHoveredTripPlaceId('')"
            @search-input="handlePlannerSearchInput"
            @search-focus="handlePlannerSearchFocus"
            @search-blur="handlePlannerSearchBlur"
            @select-suggestion="selectPlannerSuggestion"
            @clear-search="clearPlannerSearch"
          />
        </div>
      </section>

      <section class="right-rail">
        <article class="map-card">
          <MapViewport
            ref="mapViewportEl"
            :is-live-location-tracking="false"
            :is-live-location-pending="isLiveLocationPending"
            :location-control-title="locationControlTitle"
            @toggle-live-location="locateCurrentLocation"
            @zoom-in="zoomInMap"
            @zoom-out="zoomOutMap"
          >
            <template #overlay>
              <article class="trip-details-card" :class="{ 'is-collapsed': tripDetailsCollapsed }">
                <transition name="trip-details-content">
                  <div v-if="!tripDetailsCollapsed" class="trip-details-expanded-content">
                    <header class="trip-details-header">
                      <h3 class="trip-details-title">Trip details</h3>
                      <button
                        type="button"
                        class="trip-details-toggle"
                        :aria-expanded="String(!tripDetailsCollapsed)"
                        aria-label="Collapse trip details"
                        @click="toggleTripDetailsCollapsed"
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            d="M8.47 15.53a.75.75 0 0 1 0-1.06L10.94 12 8.47 9.53a.75.75 0 1 1 1.06-1.06l3 3a.75.75 0 0 1 0 1.06l-3 3a.75.75 0 0 1-1.06 0Zm5 0a.75.75 0 0 1 0-1.06L15.94 12l-2.47-2.47a.75.75 0 1 1 1.06-1.06l3 3a.75.75 0 0 1 0 1.06l-3 3a.75.75 0 0 1-1.06 0Z"
                            fill="currentColor"
                          />
                        </svg>
                        <span>Collapse</span>
                      </button>
                    </header>
                    <div class="trip-details-body">
                      <RouteSummary
                        :saved-places="savedPlaces"
                        :route-summary="routeSummary"
                        :selected-start-id="selectedStartId"
                        :selected-end-id="selectedEndId"
                        :is-optimizing-route="isOptimizingRoute"
                        :has-duplicate-places="hasDuplicateTripPlaces"
                        :optimize-error="optimizeError"
                        @select-start="handleSelectStart"
                        @select-end="handleSelectEnd"
                        @calculate-shortest-route="calculateShortestRoute"
                        @show-route-details="openRouteDetailsModal"
                      />
                    </div>
                  </div>
                </transition>
                <transition name="trip-details-icon">
                  <button
                    v-if="tripDetailsCollapsed"
                    type="button"
                    class="trip-details-icon-toggle"
                    :aria-expanded="String(!tripDetailsCollapsed)"
                    aria-label="Expand trip details"
                    title="Expand trip details"
                    @click="toggleTripDetailsCollapsed"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        d="M4.75 6.25A1.5 1.5 0 0 1 6.25 4.75h11.5a1.5 1.5 0 0 1 1.5 1.5v11.5a1.5 1.5 0 0 1-1.5 1.5H6.25a1.5 1.5 0 0 1-1.5-1.5V6.25Zm1.5 0v2.5h11.5v-2.5H6.25Zm0 4v7.5h11.5v-7.5H6.25Zm2.25 1.5a.75.75 0 0 1 .75-.75h5.5a.75.75 0 0 1 0 1.5h-5.5a.75.75 0 0 1-.75-.75Zm0 3a.75.75 0 0 1 .75-.75h3.5a.75.75 0 0 1 0 1.5h-3.5a.75.75 0 0 1-.75-.75Z"
                        fill="currentColor"
                      />
                    </svg>
                  </button>
                </transition>
              </article>
            </template>
          </MapViewport>
        </article>
      </section>
    </template>

    <template v-else>
      <section class="mobile-map-stage">
        <div v-if="showMobileSearchSlot" class="mobile-search-slot">
          <TopSearchBar
            v-model:search-query="plannerSearchQuery"
            :global-suggestions="plannerGlobalSuggestions"
            inline
            :auto-focus="false"
            @search-input="handlePlannerSearchInput"
            @search-focus="handlePlannerSearchFocus"
            @search-blur="handlePlannerSearchBlur"
            @select-suggestion="selectPlannerSuggestion"
            @clear-search="clearPlannerSearch"
          />
        </div>

        <MapViewport
          ref="mapViewportEl"
          :is-live-location-tracking="false"
          :is-live-location-pending="isLiveLocationPending"
          :location-control-title="locationControlTitle"
          :controls-style="mobileMapControlsStyle"
          @toggle-live-location="locateCurrentLocation"
          @zoom-in="zoomInMap"
          @zoom-out="zoomOutMap"
        />

        <section
          class="mobile-planner-sheet"
          :class="{
            'is-dragging': Boolean(mobileSheetDragState),
            'is-full': mobileSheetSnap === 'full',
            'is-peek': isMobilePeekState
          }"
          :style="mobileSheetStyle"
          @click.capture="handleSheetClickCapture"
        >
          <div class="mobile-sheet-grabber-zone" @pointerdown="handleMobileSheetPointerDown">
            <span class="mobile-sheet-grabber" aria-hidden="true"></span>
          </div>

          <div class="mobile-sheet-shell">
            <button
              v-if="isMobilePeekState"
              type="button"
              class="mobile-peek-cta"
              data-sheet-handle="true"
              @pointerdown="handleMobileSheetPointerDown"
              @click="expandMobileSheet"
            >
              Back to trip details
            </button>

            <div class="mobile-sheet-content">
              <TripDetailTopBar
                class="mobile-trip-topbar"
                :trip-name="props.tripName || 'Trip details'"
                @pointerdown="handleMobileSheetPointerDown"
                @back="emit('back')"
                @request-delete="emit('request-delete')"
              />

              <div
                ref="mobileSheetBodyEl"
                class="mobile-sheet-body"
                :class="{ 'is-scroll-enabled': isMobileContentScrollEnabled }"
                @scroll="handleMobileSheetBodyScroll"
              >
                <section class="mobile-summary-panel">
                  <RouteSummary
                    :saved-places="savedPlaces"
                    :route-summary="routeSummary"
                    :selected-start-id="selectedStartId"
                    :selected-end-id="selectedEndId"
                    :is-optimizing-route="isOptimizingRoute"
                    :has-duplicate-places="hasDuplicateTripPlaces"
                    :optimize-error="optimizeError"
                    @select-start="handleSelectStart"
                    @select-end="handleSelectEnd"
                    @calculate-shortest-route="calculateShortestRoute"
                    @show-route-details="openRouteDetailsModal"
                  />
                </section>

                <section class="mobile-places-panel">
                  <PlacesSidebar
                    ref="mobilePlacesSidebarEl"
                    :saved-places="savedPlaces"
                    :selected-start-id="selectedStartId"
                    :selected-end-id="selectedEndId"
                    :hovered-place-id="hoveredTripPlaceId"
                    :route-segments="routeSegments"
                    @clear-places="clearPlaces"
                    @segment-mode-change="handleSegmentModeChange"
                    @segment-duration-change="handleSegmentDurationChange"
                    @reorder-places="handleReorderPlaces"
                    @remove-place="removePlace"
                    @place-hover-enter="setHoveredTripPlaceId($event)"
                    @place-hover-leave="setHoveredTripPlaceId('')"
                  />
                </section>
              </div>
            </div>
          </div>
        </section>
      </section>
    </template>

    <ChatPickerOverlay
      :open="chatPickerOpen"
      @close="closeChatPicker"
      @enter-chat="enterChatFromPicker"
    />
  </div>
  <RouteDetailsModal
    :open="showRouteDetailsModal"
    :route-summary="routeSummary"
    :trip-name="props.tripName"
    @close="closeRouteDetailsModal"
  />
  <transition name="trip-limit-fade">
    <div v-if="showTripLimitModal" class="trip-limit-overlay" @click.self="closeTripLimitModal">
      <section class="trip-limit-modal" role="dialog" aria-modal="true" aria-label="Trip limit reached">
        <h3>Trip limit reached</h3>
        <p class="trip-limit-copy">{{ tripLimitMessage }}</p>
        <div class="trip-limit-actions">
          <button type="button" class="trip-limit-btn" @click="closeTripLimitModal">OK</button>
        </div>
      </section>
    </div>
  </transition>
</template>

<style scoped>
.map-shell {
  --map-width: 900px;
  --map-height: 600px;
  --dock-expanded-width: 256px;
  --dock-collapsed-width: 72px;
  --dock-width: var(--dock-expanded-width);
  --planner-main-track: clamp(450px, 40vw, 760px);
  --planner-main-min-width: 420px;
  --planner-rail-track: 1fr;
  --planner-rail-min-width: 0px;
  width: var(--map-width);
  height: var(--map-height);
  display: grid;
  grid-template-columns:
    var(--dock-width)
    minmax(var(--planner-main-min-width), var(--planner-main-track))
    minmax(var(--planner-rail-min-width), var(--planner-rail-track));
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
  grid-template-columns: var(--dock-width) minmax(0, 1fr);
}

.map-shell.no-dock {
  grid-template-columns:
    minmax(var(--planner-main-min-width), var(--planner-main-track))
    minmax(var(--planner-rail-min-width), var(--planner-rail-track));
}

.map-shell.no-dock.sidebar-collapsed {
  grid-template-columns: minmax(0, 1fr);
}

.map-shell.is-mobile {
  --mobile-bottom-inset: 0px;
  --mobile-safe-bottom-inset: max(var(--mobile-bottom-inset), env(safe-area-inset-bottom, 0px));
  grid-template-columns: minmax(0, 1fr);
  background: #f5f7fb;
}

.mobile-map-stage {
  position: relative;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

.mobile-search-slot {
  position: absolute;
  left: 14px;
  right: 14px;
  top: calc(env(safe-area-inset-top, 0px) + 12px);
  z-index: 14;
  padding: 0;
}

.mobile-map-stage :deep(.map-frame) {
  height: 100%;
}

.mobile-planner-sheet {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 10;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  box-shadow: 0 -14px 34px rgba(15, 23, 42, 0.18);
  border-top: 1px solid rgba(229, 231, 235, 0.92);
  overflow: hidden;
  transition: top 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.mobile-planner-sheet.is-dragging {
  transition: none;
}

.mobile-sheet-grabber-zone {
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
  touch-action: none;
}

.mobile-sheet-grabber {
  width: 42px;
  height: 5px;
  border-radius: 999px;
  background: #d1d5db;
}

.mobile-peek-cta {
  border: 0;
  background: transparent;
  color: #111827;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.2;
  text-align: center;
  padding: 8px 16px 18px;
  cursor: pointer;
  touch-action: none;
}

.mobile-sheet-shell {
  height: calc(100% - 24px);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.mobile-sheet-content {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.mobile-trip-topbar {
  flex: 0 0 auto;
  cursor: grab;
  touch-action: none;
}

.mobile-trip-topbar:active {
  cursor: grabbing;
}

.mobile-sheet-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 8px 16px calc(16px + var(--mobile-safe-bottom-inset));
  overflow: hidden;
}

.mobile-sheet-body.is-scroll-enabled {
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
}

.mobile-planner-sheet.is-peek .mobile-sheet-content {
  flex: 0 0 auto;
  min-height: 0;
}

.mobile-planner-sheet.is-peek .mobile-trip-topbar {
  display: none;
}

.mobile-planner-sheet.is-peek .mobile-sheet-body {
  flex: 0 0 auto;
  min-height: 0;
  max-height: 0;
  gap: 0;
  padding-top: 0;
  padding-bottom: 0;
  opacity: 0;
  pointer-events: none;
}

.mobile-sheet-body:not(.is-scroll-enabled) .mobile-places-panel :deep(.places-list) {
  overflow: hidden;
}

.mobile-sheet-body.is-scroll-enabled .mobile-places-panel :deep(.places-list) {
  overflow: visible;
}

.mobile-places-panel {
  flex: 0 0 auto;
  min-height: 0;
  padding-bottom: 12px;
  border-bottom: 1px solid #eef1f4;
}

.mobile-places-panel :deep(.places-sidebar) {
  height: 100%;
}

.mobile-summary-panel {
  flex: 0 0 auto;
  padding-top: 2px;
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
  background: #ffffff;
  border-right: 1px solid #e5e7eb;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  opacity: 1;
  transition: opacity 0.2s ease;
}

@media (max-width: 640px) {
  .mobile-search-slot {
    left: 12px;
    right: 12px;
  }
}

.content-column.is-hidden {
  opacity: 0;
  pointer-events: none;
}

.planner-panel-wrap {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.right-rail {
  min-width: 0;
  height: 100%;
  position: relative;
  gap: 12px;
  padding: 12px;
  background: #f5f7fb;
  overflow: hidden;
}

.trip-details-card {
  position: absolute;
  top: 12px;
  right: 12px;
  width: min(clamp(280px, 34vw, 420px), calc(100% - 24px));
  max-width: calc(100% - 24px);
  max-height: calc(100% - 24px);
  z-index: 5;
  border-radius: 18px;
  border: 1px solid #e5e7eb;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.2);
  backdrop-filter: blur(4px);
  padding: 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  container-type: inline-size;
  container-name: trip-details;
  transform-origin: top right;
  transition:
    width 240ms cubic-bezier(0.22, 1, 0.36, 1),
    height 240ms cubic-bezier(0.22, 1, 0.36, 1),
    padding 240ms cubic-bezier(0.22, 1, 0.36, 1),
    border-radius 240ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 240ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 240ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.trip-details-card.is-collapsed {
  width: 48px;
  height: 48px;
  max-height: none;
  padding: 0;
  border-radius: 999px;
  align-items: center;
  justify-content: center;
}

.trip-details-expanded-content {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
}

.trip-details-header {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}

.trip-details-card.is-collapsed .trip-details-header {
  margin-bottom: 0;
}

.trip-details-title {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: #111827;
  min-width: 0;
}

.trip-details-toggle,
.trip-details-icon-toggle {
  border: 1px solid #d1d5db;
  background: #ffffff;
  color: #111827;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition:
    border-color 160ms ease,
    background-color 160ms ease,
    color 160ms ease,
    transform 160ms ease,
    box-shadow 160ms ease;
}

.trip-details-toggle {
  height: 30px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  padding: 0 10px;
  gap: 6px;
}

.trip-details-toggle svg,
.trip-details-icon-toggle svg {
  width: 18px;
  height: 18px;
  flex: 0 0 auto;
}

.trip-details-icon-toggle {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
}

.trip-details-content-enter-active,
.trip-details-content-leave-active {
  transition:
    opacity 180ms ease,
    transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.trip-details-content-enter-from,
.trip-details-content-leave-to {
  opacity: 0;
  transform: translateY(-10px) scale(0.98);
}

.trip-details-icon-enter-active,
.trip-details-icon-leave-active {
  transition:
    opacity 180ms ease,
    transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.trip-details-icon-enter-from,
.trip-details-icon-leave-to {
  opacity: 0;
  transform: scale(0.82);
}

.trip-details-toggle:hover,
.trip-details-toggle:focus-visible,
.trip-details-icon-toggle:hover,
.trip-details-icon-toggle:focus-visible {
  border-color: #111827;
  color: #111827;
}

.trip-details-toggle:hover,
.trip-details-icon-toggle:hover {
  transform: translateY(-1px);
}

.trip-details-toggle:focus-visible,
.trip-details-icon-toggle:focus-visible {
  outline: 2px solid rgba(26, 115, 232, 0.32);
  outline-offset: 2px;
}

.trip-details-body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  scrollbar-gutter: stable;
}

.trip-limit-overlay {
  position: fixed;
  inset: 0;
  z-index: 230;
  background: rgba(15, 23, 42, 0.4);
  display: grid;
  place-items: center;
  padding: 16px;
}

.trip-limit-modal {
  width: min(400px, calc(100vw - 28px));
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 22px 48px rgba(15, 23, 42, 0.26);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.trip-limit-modal h3 {
  margin: 0;
  font-size: 22px;
  color: #111827;
}

.trip-limit-copy {
  margin: 0;
  font-size: 14px;
  line-height: 1.45;
  color: #374151;
}

.trip-limit-actions {
  display: flex;
  justify-content: flex-end;
}

.trip-limit-btn {
  height: 38px;
  border: 0;
  border-radius: 999px;
  background: #111827;
  color: #ffffff;
  font-size: 14px;
  font-weight: 600;
  padding: 0 16px;
  cursor: pointer;
}

.trip-limit-fade-enter-active,
.trip-limit-fade-leave-active {
  transition: opacity 150ms ease;
}

.trip-limit-fade-enter-from,
.trip-limit-fade-leave-to {
  opacity: 0;
}

@container trip-details (max-width: 340px) {
  .trip-details-card:not(.is-collapsed) {
    padding: 10px;
    border-radius: 14px;
  }

  .trip-details-header {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }

  .trip-details-toggle {
    width: 100%;
    justify-content: center;
  }
}

@container trip-details (max-width: 280px) {
  .trip-details-card:not(.is-collapsed) {
    padding: 8px;
  }

  .trip-details-toggle {
    padding: 0 8px;
    gap: 4px;
    font-size: 11px;
  }
}

.map-card {
  min-height: 0;
  height: 100%;
  border-radius: 18px;
  border: 1px solid #dfe3e8;
  background: #ffffff;
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.09);
  overflow: hidden;
  display: flex;
}

.map-card :deep(.map-frame) {
  flex: 1;
  min-height: 0;
}

.map-card :deep(.map-custom-controls) {
  right: 10px;
  bottom: 12px;
}

.map-shell.is-mobile :deep(.map-custom-controls) {
  z-index: 6;
}

:global(.current-location-marker) {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #1a73e8;
  border: 2px solid #ffffff;
  box-shadow: 0 0 0 6px rgba(26, 115, 232, 0.2);
  position: relative;
  opacity: 1;
}

:global(.current-location-marker)::after {
  content: '';
  position: absolute;
  inset: -10px;
  border-radius: 50%;
  border: 2px solid rgba(26, 115, 232, 0.35);
  opacity: 0.7;
  transform: scale(0.7);
  animation: current-location-pulse 1.5s ease-out infinite;
}

:global(.trip-place-marker) {
  position: relative;
  width: 18px;
  height: 18px;
  cursor: pointer;
  transform: translateZ(0) scale(1);
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

:global(.trip-place-marker-dot) {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ffffff;
  border: 2px solid #111827;
  box-shadow: 0 0 0 4px rgba(17, 24, 39, 0.14);
  color: #111827;
  font-size: 10px;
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

:global(.trip-place-marker-label) {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px);
  transform: translateX(-50%);
  max-width: 188px;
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

:global(.trip-place-marker.is-hovered) {
  transform: translateZ(0) scale(1.04);
}

:global(.trip-place-marker.is-hovered .trip-place-marker-dot) {
  background: #111827;
  color: #ffffff;
  border-color: #ffffff;
  box-shadow: 0 0 0 4px rgba(17, 24, 39, 0.3);
  transform: scale(1.03);
}

:global(.trip-place-marker.is-hovered .trip-place-marker-label) {
  background: rgba(17, 24, 39, 0.96);
  color: #ffffff;
  border-color: rgba(255, 255, 255, 0.62);
  box-shadow: 0 6px 14px rgba(0, 0, 0, 0.3);
  transform: translateX(-50%) translateY(-1px);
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
    --planner-main-track: 1.03fr;
    --planner-main-min-width: 280px;
    --planner-rail-track: 0.97fr;
    --planner-rail-min-width: 240px;
  }

  .right-rail {
    padding: 10px;
    gap: 10px;
  }

  .trip-details-card {
    width: min(clamp(240px, 38vw, 380px), calc(100% - 20px));
    max-width: calc(100% - 20px);
  }
}

@media (max-width: 640px) {
  .map-shell {
    --dock-expanded-width: 180px;
    --dock-collapsed-width: 54px;
  }

  .right-rail {
    padding: 8px;
    gap: 8px;
  }

  .trip-details-card {
    top: 8px;
    right: 8px;
    width: min(300px, calc(100% - 16px));
    max-height: calc(100% - 16px);
    border-radius: 14px;
    padding: 10px;
  }

  .trip-details-card.is-collapsed {
    width: 44px;
    height: 44px;
  }

  .trip-details-card,
  .map-card {
    border-radius: 14px;
  }

  .trip-details-card {
    padding: 10px;
  }

  .trip-details-title {
    font-size: 13px;
  }
}
</style>
