<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LeftDock from '../components/LeftDock.vue'
import TripsMainPanel from '../components/TripsMainPanel.vue'
import ExploreMobileNav from '../components/ExploreMobileNav.vue'
import CreateTripModal from '../components/CreateTripModal.vue'
import TripDeleteConfirmModal from '../components/TripDeleteConfirmModal.vue'
import ChatPickerOverlay from '../components/chat/ChatPickerOverlay.vue'
import RoutePlannerShellLayout from '../components/shared/RoutePlannerShellLayout.vue'
import { useMobileBottomNavInset } from '../composables/useMobileBottomNavInset'
import { useMobileViewportState } from '../composables/useMobileViewportState'
import { useRoutePlannerUiState } from '../composables/useRoutePlannerUiState'
import { createTripFromDraft } from '../services/createTripWorkflowService'
import { resolveTripCover } from '../services/tripCoverService'
import {
  appendTrip,
  clearLegacyPlannerStorage,
  clearTripPlannerState,
  clearTripViewportState,
  rememberTripsMainPage,
  readTripsGallery,
  removeTripById
} from '../services/tripsStorageService'

const props = defineProps({
  mapWidth: { type: [Number, String], default: '100%' },
  mapHeight: { type: [Number, String], default: '100dvh' }
})

const router = useRouter()
const { dockExpanded, setDockExpanded, toggleDock } = useRoutePlannerUiState()
const showCreateTripModal = ref(false)
const trips = ref([])
const pendingDeleteTripId = ref('')
const createRequestInFlight = ref(false)
const chatPickerOpen = ref(false)
const chatPickerPrevDockExpanded = ref(null)
const {
  isMobileViewport,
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

const mapSizeStyle = computed(() => ({
  '--layout-width': typeof props.mapWidth === 'number' ? `${props.mapWidth}px` : props.mapWidth,
  '--layout-height': typeof props.mapHeight === 'number' ? `${props.mapHeight}px` : props.mapHeight,
  '--mobile-nav-height': `${mobileNavHeight.value}px`
}))
const shellClass = computed(() => [
  'trips-layout',
  {
    'dock-collapsed': !isMobileViewport.value && !dockExpanded.value,
    'is-mobile': isMobileViewport.value
  }
])

const pendingDeleteTrip = computed(() =>
  trips.value.find((item) => item.id === pendingDeleteTripId.value) || null
)

clearLegacyPlannerStorage()
rememberTripsMainPage()
trips.value = readTripsGallery()

const openTripsPage = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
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

const handleCreateTrip = () => {
  showCreateTripModal.value = true
}

const handleOpenTrip = (tripId) => {
  const normalized = String(tripId || '').trim()
  if (!normalized) return
  router.push(`/trip/${normalized}`)
}

const closeCreateTripModal = () => {
  showCreateTripModal.value = false
}

const submitCreateTrip = async (payload = {}) => {
  if (createRequestInFlight.value) return

  createRequestInFlight.value = true
  try {
    const nextTrip = await createTripFromDraft({
      payload,
      resolveTripCover
    })
    if (!nextTrip) return

    const nextTrips = appendTrip(nextTrip)
    trips.value = nextTrips
    if (nextTrips.some((trip) => trip.id === nextTrip.id)) {
      showCreateTripModal.value = false
    }
  } finally {
    createRequestInFlight.value = false
  }
}

const requestDeleteTrip = (tripId) => {
  const normalized = String(tripId || '').trim()
  if (!normalized) return
  pendingDeleteTripId.value = normalized
}

const cancelDeleteTrip = () => {
  pendingDeleteTripId.value = ''
}

const confirmDeleteTrip = () => {
  if (!pendingDeleteTripId.value) return
  const deletingTripId = pendingDeleteTripId.value
  const { trips: nextTrips, removedTrip } = removeTripById(deletingTripId)
  trips.value = nextTrips
  if (removedTrip) {
    clearTripPlannerState(deletingTripId)
    clearTripViewportState(deletingTripId)
  }
  pendingDeleteTripId.value = ''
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
        :defer-expanded-extras="true"
        :expanded-extras-delay-ms="220"
        :active-item-override="chatPickerOpen ? 'chat' : ''"
        @toggle-dock="handleDockToggle"
        @open-chat="openChatPage"
        @new-chat="openNewChatPage"
        @open-trips="openTripsPage"
        @open-explore="openExplorePage"
      />
    </aside>

    <TripsMainPanel
      :trips="trips"
      :mobile="isMobileViewport"
      :mobile-bottom-inset="mobileBottomInset"
      @create-trip="handleCreateTrip"
      @open-trip="handleOpenTrip"
      @delete-trip="requestDeleteTrip"
    />

    <div v-if="isMobileViewport" ref="mobileNavLayerEl" class="mobile-nav-layer">
      <ExploreMobileNav
        active-item="trips"
        @open-chat="openChatPage"
        @open-trips="openTripsPage"
        @open-explore="openExplorePage"
      />
    </div>

    <CreateTripModal
      :open="showCreateTripModal"
      @close="closeCreateTripModal"
      @submit="submitCreateTrip"
    />

    <TripDeleteConfirmModal
      :open="Boolean(pendingDeleteTrip)"
      :trip-name="pendingDeleteTrip?.name || ''"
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
.trips-layout {
  --layout-width: 100vw;
  --layout-height: 100vh;
  --dock-expanded-width: 256px;
  --dock-collapsed-width: 72px;
  --dock-width: var(--dock-expanded-width);

  width: var(--layout-width);
  height: var(--layout-height);
  display: grid;
  grid-template-columns: var(--dock-width) minmax(0, 1fr);
  background: #fbfbfc;
  overflow: hidden;
  position: relative;
  transition: grid-template-columns 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.trips-layout.dock-collapsed {
  --dock-width: var(--dock-collapsed-width);
}

.trips-layout.is-mobile {
  grid-template-columns: minmax(0, 1fr);
}

.dock-column {
  min-width: 0;
  height: 100%;
  background: #ffffff;
  border-right: 1px solid #e5e7eb;
  overflow: hidden;
}

.mobile-nav-layer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 14;
}

@media (max-width: 1200px) {
  .trips-layout {
    --dock-expanded-width: 232px;
    --dock-collapsed-width: 64px;
  }
}

@media (max-width: 980px) {
  .trips-layout {
    --dock-expanded-width: 204px;
    --dock-collapsed-width: 58px;
  }
}

@media (max-width: 640px) {
  .trips-layout {
    --dock-expanded-width: 180px;
    --dock-collapsed-width: 54px;
  }
}
</style>
