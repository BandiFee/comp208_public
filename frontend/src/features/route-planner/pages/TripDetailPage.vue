<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import LeftDock from '../components/LeftDock.vue'
import MultiStopRoutePlanner from '../components/MultiStopRoutePlanner.vue'
import ExploreMobileNav from '../components/ExploreMobileNav.vue'
import TripDetailTopBar from '../components/TripDetailTopBar.vue'
import TripDeleteConfirmModal from '../components/TripDeleteConfirmModal.vue'
import ChatPickerOverlay from '../components/chat/ChatPickerOverlay.vue'
import RoutePlannerShellLayout from '../components/shared/RoutePlannerShellLayout.vue'
import { useMobileBottomNavInset } from '../composables/useMobileBottomNavInset'
import { useMobileViewportState } from '../composables/useMobileViewportState'
import { useRoutePlannerUiState } from '../composables/useRoutePlannerUiState'
import { resolveZoomFromViewport } from '../services/mapViewportMath'
import { fetchPlaceDetails } from '../services/mapsProxyApi'
import { normalizePlaceId } from '../services/placeCoreUtils'
import {
  buildTripPlannerKey,
  buildTripViewportKey,
  clearLegacyPlannerStorage,
  clearTripPlannerState,
  clearTripViewportState,
  findTripById,
  rememberTripDetailPage,
  rememberTripsMainPage,
  readTripPlannerState,
  readViewportStateByKey,
  resolveTripsEntryPath,
  removeTripById
} from '../services/tripsStorageService'

const props = defineProps({
  mapWidth: { type: [Number, String], default: '100%' },
  mapHeight: { type: [Number, String], default: '100dvh' }
})

const route = useRoute()
const router = useRouter()
const { dockExpanded, setDockExpanded, toggleDock } = useRoutePlannerUiState()
const DEFAULT_PLANNER_CENTER = Object.freeze({ lat: 53.405876, lng: -2.965778 })
const DEFAULT_PLANNER_ZOOM = 11
const DESTINATION_ZOOM_MIN = 4
const DESTINATION_ZOOM_MAX = 14
const DESTINATION_ZOOM_FALLBACK = 12

const trip = ref(null)
const showDeleteConfirm = ref(false)
const chatPickerOpen = ref(false)
const chatPickerPrevDockExpanded = ref(null)
const plannerReady = ref(false)
const plannerEl = ref(null)
const plannerInitialCenter = ref(null)
const plannerInitialZoom = ref(null)
const mobileSheetTop = ref(null)
const {
  isMobileViewport,
  viewportHeight: mobileViewportHeight,
  start: startMobileViewport,
  stop: stopMobileViewport
} = useMobileViewportState()
const {
  elementRef: mobileNavLayerEl,
  height: mobileNavHeight,
  inset: mobileBottomInset,
  start: startMobileNavInset,
  stop: stopMobileNavInset
} = useMobileBottomNavInset({
  enabled: isMobileViewport
})

const isMobileNavVisible = computed(() => {
  if (!isMobileViewport.value) return false
  if (!Number.isFinite(mobileSheetTop.value) || !Number.isFinite(mobileViewportHeight.value) || mobileViewportHeight.value <= 0) {
    return true
  }
  return mobileSheetTop.value <= mobileViewportHeight.value - 180
})
const effectiveMobileBottomInset = computed(() => (isMobileNavVisible.value ? mobileBottomInset.value : 0))
const mapSizeStyle = computed(() => ({
  '--layout-width': typeof props.mapWidth === 'number' ? `${props.mapWidth}px` : props.mapWidth,
  '--layout-height': typeof props.mapHeight === 'number' ? `${props.mapHeight}px` : props.mapHeight,
  '--mobile-nav-height': `${isMobileNavVisible.value ? mobileNavHeight.value : 0}px`
}))
const shellClass = computed(() => [
  'trip-detail-layout',
  {
    'dock-collapsed': !isMobileViewport.value && !dockExpanded.value,
    'is-mobile': isMobileViewport.value
  }
])
const detailMainStyle = computed(() => ({
  '--mobile-bottom-inset': `${effectiveMobileBottomInset.value}px`
}))

const tripId = computed(() => String(route.params.tripId || '').trim())
const plannerStorageKey = computed(() => buildTripPlannerKey(tripId.value))
const tripViewportKey = computed(() => buildTripViewportKey(tripId.value))
const plannerCenter = computed(() => plannerInitialCenter.value || DEFAULT_PLANNER_CENTER)
const plannerZoom = computed(() => plannerInitialZoom.value ?? DEFAULT_PLANNER_ZOOM)
const plannerRenderKey = computed(() => {
  const activeTripId = trip.value?.id || tripId.value || 'trip-detail'
  const center = plannerInitialCenter.value
  const centerPart = center ? `${center.lat.toFixed(5)}:${center.lng.toFixed(5)}` : 'shared'
  const zoomPart = Number.isFinite(Number(plannerInitialZoom.value))
    ? String(Math.trunc(Number(plannerInitialZoom.value)))
    : 'default'
  return `${activeTripId}:${centerPart}:${zoomPart}`
})

const refreshTrip = () => {
  trip.value = findTripById(tripId.value)
}

const normalizeCenter = (value) => {
  const lat = Number(value?.lat)
  const lng = Number(value?.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

const hasPlannerPlaces = (currentTripId) => {
  const plannerState = readTripPlannerState(currentTripId)
  return Array.isArray(plannerState?.places) && plannerState.places.length > 0
}

const resolvePlannerInitialViewport = async () => {
  plannerReady.value = false
  plannerInitialCenter.value = null
  plannerInitialZoom.value = null

  refreshTrip()
  const activeTripId = tripId.value

  if (!activeTripId || !trip.value) {
    plannerReady.value = true
    return
  }

  const persistedViewport = readViewportStateByKey(tripViewportKey.value)
  if (persistedViewport.center) {
    plannerInitialCenter.value = persistedViewport.center
    if (persistedViewport.zoom !== null) {
      plannerInitialZoom.value = persistedViewport.zoom
    }
    plannerReady.value = true
    return
  }

  if (hasPlannerPlaces(activeTripId)) {
    plannerReady.value = true
    return
  }

  const destinationPlaceId = normalizePlaceId(trip.value.destinationPlaceId)
  if (!destinationPlaceId) {
    plannerReady.value = true
    return
  }

  try {
    const placeDetails = await fetchPlaceDetails({
      placeId: destinationPlaceId,
      fields: ['geometry']
    })
    if (activeTripId !== tripId.value) return

    const destinationGeometry = placeDetails?.place?.geometry
    const destinationCenter = normalizeCenter(destinationGeometry?.location)
    if (destinationCenter) {
      plannerInitialCenter.value = destinationCenter
      plannerInitialZoom.value = resolveZoomFromViewport(destinationGeometry?.viewport, {
        minZoom: DESTINATION_ZOOM_MIN,
        maxZoom: DESTINATION_ZOOM_MAX,
        fallbackZoom: DESTINATION_ZOOM_FALLBACK
      })
    }
  } catch (error) {
    console.warn('Failed to resolve trip destination center', error)
  } finally {
    if (activeTripId === tripId.value) {
      plannerReady.value = true
    }
  }
}

watch(
  tripId,
  (currentTripId) => {
    if (currentTripId) {
      rememberTripDetailPage(currentTripId)
    } else {
      rememberTripsMainPage()
    }
    void resolvePlannerInitialViewport()
  },
  { immediate: true }
)

clearLegacyPlannerStorage()

const goBackToTrips = () => {
  router.push('/trips')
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

const openTripsPage = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  if (isMobileViewport.value && typeof plannerEl.value?.toggleMobileSheetFromNav === 'function') {
    plannerEl.value.toggleMobileSheetFromNav()
    return
  }
  router.push(resolveTripsEntryPath())
}

const openExplorePage = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  router.push('/explore')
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

const requestDeleteTrip = () => {
  if (!trip.value) return
  showDeleteConfirm.value = true
}

const handleMobileSheetTopChange = (value) => {
  const parsed = Number(value)
  mobileSheetTop.value = Number.isFinite(parsed) ? parsed : null
}

const cancelDeleteTrip = () => {
  showDeleteConfirm.value = false
}

const confirmDeleteTrip = () => {
  if (!tripId.value) return

  const { removedTrip } = removeTripById(tripId.value)
  if (!removedTrip) {
    showDeleteConfirm.value = false
    return
  }
  clearTripPlannerState(tripId.value)
  clearTripViewportState(tripId.value)
  showDeleteConfirm.value = false
  router.replace('/trips')
}

onMounted(() => {
  startMobileViewport()
  startMobileNavInset()
})

onBeforeUnmount(() => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  stopMobileNavInset()
  stopMobileViewport()
})
</script>

<template>
  <RoutePlannerShellLayout
    :shell-class="shellClass"
    :shell-style="mapSizeStyle"
  >
    <aside v-if="!isMobileViewport" class="dock-column">
      <LeftDock
        :dock-expanded="dockExpanded"
        :active-item-override="chatPickerOpen ? 'chat' : ''"
        @toggle-dock="handleDockToggle"
        @open-chat="openChatPage"
        @new-chat="openNewChatPage"
        @open-trips="openTripsPage"
        @open-explore="openExplorePage"
      />
    </aside>

    <section class="detail-main" :style="detailMainStyle">
      <TripDetailTopBar
        v-if="!isMobileViewport"
        :trip-name="trip?.name || 'Trip details'"
        @back="goBackToTrips"
        @request-delete="requestDeleteTrip"
      />

      <div v-if="trip && plannerReady" class="planner-wrap">
        <MultiStopRoutePlanner
          ref="plannerEl"
          :key="plannerRenderKey"
          :center="plannerCenter"
          :zoom="plannerZoom"
          :trip-name="trip?.name || ''"
          :map-width="'100%'"
          :map-height="'100%'"
          :show-dock="false"
          :mobile="isMobileViewport"
          :mobile-bottom-inset="effectiveMobileBottomInset"
          :state-storage-key="plannerStorageKey"
          :viewport-storage-key="tripViewportKey"
          @back="goBackToTrips"
          @mobile-sheet-top-change="handleMobileSheetTopChange"
          @request-delete="requestDeleteTrip"
        />
      </div>

      <div v-else-if="trip" class="planner-loading-wrap">Loading trip map...</div>

      <div v-else class="trip-missing-wrap">
        <h2>Trip not found</h2>
        <p>This trip may have been removed.</p>
        <button type="button" class="back-btn" @click="goBackToTrips">Back to trips</button>
      </div>
    </section>

    <div
      v-if="isMobileViewport"
      ref="mobileNavLayerEl"
      class="mobile-nav-layer"
      :class="{ 'is-hidden': !isMobileNavVisible }"
    >
      <ExploreMobileNav
        active-item="trips"
        @open-chat="openChatPage"
        @open-trips="openTripsPage"
        @open-explore="openExplorePage"
      />
    </div>

    <TripDeleteConfirmModal
      :open="showDeleteConfirm"
      :trip-name="trip?.name || ''"
      @confirm="confirmDeleteTrip"
      @cancel="cancelDeleteTrip"
    />

    <ChatPickerOverlay
      :open="chatPickerOpen"
      @close="closeChatPicker"
      @enter-chat="enterChatFromPicker"
    />
  </RoutePlannerShellLayout>
</template>

<style scoped>
.trip-detail-layout {
  --layout-width: 100vw;
  --layout-height: 100vh;
  --dock-expanded-width: 256px;
  --dock-collapsed-width: 72px;
  --dock-width: var(--dock-expanded-width);

  width: var(--layout-width);
  height: var(--layout-height);
  display: grid;
  grid-template-columns: var(--dock-width) minmax(0, 1fr);
  background: #f5f7fb;
  overflow: hidden;
  position: relative;
  transition: grid-template-columns 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.trip-detail-layout.dock-collapsed {
  --dock-width: var(--dock-collapsed-width);
}

.trip-detail-layout.is-mobile {
  grid-template-columns: minmax(0, 1fr);
}

.dock-column {
  min-width: 0;
  height: 100%;
  background: #ffffff;
  border-right: 1px solid #e5e7eb;
  overflow: hidden;
}

.detail-main {
  --mobile-bottom-inset: 0px;
  --mobile-safe-bottom-inset: max(var(--mobile-bottom-inset), env(safe-area-inset-bottom, 0px));
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #ffffff;
}

.planner-wrap {
  flex: 1;
  min-height: 0;
}

.planner-loading-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #6b7280;
  font-size: 14px;
  padding: 20px;
  padding-bottom: calc(20px + var(--mobile-safe-bottom-inset));
}

.trip-missing-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
  padding: 20px;
  padding-bottom: calc(20px + var(--mobile-safe-bottom-inset));
}

.trip-missing-wrap h2 {
  margin: 0;
  font-size: 28px;
  color: #111827;
}

.trip-missing-wrap p {
  margin: 0;
  color: #4b5563;
}

.back-btn {
  margin-top: 10px;
  height: 40px;
  border: 0;
  border-radius: 999px;
  background: #111827;
  color: #ffffff;
  padding: 0 16px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.mobile-nav-layer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 24;
  transition: transform 180ms ease, opacity 180ms ease;
}

.mobile-nav-layer.is-hidden {
  opacity: 0;
  pointer-events: none;
  transform: translateY(calc(100% + env(safe-area-inset-bottom, 0px)));
}

@media (max-width: 1200px) {
  .trip-detail-layout {
    --dock-expanded-width: 232px;
    --dock-collapsed-width: 64px;
  }
}

@media (max-width: 640px) {
  .trip-detail-layout {
    --dock-expanded-width: 180px;
    --dock-collapsed-width: 54px;
  }
}
</style>
