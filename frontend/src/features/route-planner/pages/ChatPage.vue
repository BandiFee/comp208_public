<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import LeftDock from '../components/LeftDock.vue'
import ExploreMobileNav from '../components/ExploreMobileNav.vue'
import MapViewport from '../components/MapViewport.vue'
import CreateTripModal from '../components/CreateTripModal.vue'
import SaveToTripModal from '../components/SaveToTripModal.vue'
import ChatConversationPanel from '../components/chat/ChatConversationPanel.vue'
import ChatInlinePlacePreview from '../components/chat/ChatInlinePlacePreview.vue'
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
import { useTripSaveFlow } from '../composables/useTripSaveFlow'
import {
  configureGoogleMapsApiLoader,
  loadGoogleMapsExtendedApiLoader
} from '../services/googleMapsLoader.js'
import { resolveTripCover } from '../services/tripCoverService'
import { buildInlineRecommendationLines } from '../services/chatInlineRecommendationService'
import { fetchChatAiProviders, streamChatAssistantTurn } from '../services/chatRecommendationService'
import { readChatWorkspace, writeChatWorkspace } from '../services/chatStateStorage'
import {
  appendMessageToChat,
  buildAggregatedRecommendationsFromMessages,
  buildApiHistoryMessages,
  buildChatMessage,
  createChatSession,
  deleteChatSession,
  getActiveChat,
  renameChatSession,
  selectChatSession,
  setSearchQuery,
  updateChatAiSettings,
  updateChatPanelScroll,
  updateChatRecommendations
} from '../services/chatSessionService'
import { normalizePlaceId, toLatLngLiteral } from '../services/placesShared'
import {
  CHAT_VIEWPORT_STORAGE_KEY,
  clearLegacyPlannerStorage,
  isPlaceInTripPlanner,
  MAX_TRIP_PLACES,
  resolveTripsEntryPath,
} from '../services/tripsStorageService'
import { focusMapOnPlacePosition, isPlaceInsideMapBounds } from '../services/mapPlaceFocus'

const DEFAULT_GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
const TOAST_DURATION_MS = 2200
const CHAT_STATE_PERSIST_DEBOUNCE_MS = 160
const MAX_RECOMMENDATIONS = 20
const PLACE_FOCUS_MIN_ZOOM = 14
const MAP_FIT_PADDING_PX = 88
const CHAT_INPUT_MIN_HEIGHT_PX = 30
const CHAT_INPUT_MAX_HEIGHT_PX = 156
const MOBILE_NAV_TOP_THRESHOLD_PX = 24
const MOBILE_NAV_BOTTOM_GAP_PX = 0
const RECOMMENDATION_PLACE_ATTR = 'data-recommendation-place-id'
const INLINE_PREVIEW_CLOSE_DELAY_MS = 110
const CHAT_WAITING_MESSAGE_BASE = 'Just a moment'
const CHAT_SEARCHING_MESSAGE_BASE = 'Searching the web'
const CHAT_WAITING_MESSAGE_STEP_MS = 500

const createEmptyStreamingAssistantDraft = () => ({
  chatId: '',
  text: '',
  rawText: '',
  hasFirstChunk: false,
  streamPhase: '',
  rawRecommendations: [],
  resolvedPlaces: []
})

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

const route = useRoute()
const router = useRouter()
const {
  dockExpanded,
  setDockExpanded,
  toggleDock,
  chatMapPanelCollapsed,
  setChatMapPanelCollapsed
} = useRoutePlannerUiState()
const workspace = ref(readChatWorkspace())

const chatInput = ref('')
const isChatInputMultiline = ref(false)
const isSubmitting = ref(false)
const submittingChatId = ref('')
const streamingAssistantDraft = ref(createEmptyStreamingAssistantDraft())
const recommendationErrorMessage = ref('')
const showTripLimitModal = ref(false)
const toastMessage = ref('')
const tripLimitMessage = ref('')
const chatPickerOpen = ref(false)
const chatPickerPrevDockExpanded = ref(null)
const inlinePreviewPlaceId = ref('')
const inlinePreviewMode = ref('')
const inlinePreviewAnchorEl = ref(null)
const mapPopupPlaceId = ref('')
const mapPopupAnchorEl = ref(null)
const mapPopupSource = ref('')
const mapPopupRepositionKey = ref(0)

const titleMenuOpen = ref(false)
const renameModalOpen = ref(false)
const renameTargetChatId = ref('')
const renameValue = ref('')
const deleteConfirmOpen = ref(false)
const deleteTargetChatId = ref('')
const aiProviders = ref([])
const aiDefaultProvider = ref('')
const aiDefaultModel = ref('')
const aiProvidersLoading = ref(false)
const aiProvidersLoaded = ref(false)
const aiProvidersError = ref('')
const composerMenuOpen = ref(false)
const composerMenuView = ref('root')
const aiFallbackToastChatIds = ref(new Set())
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
  stop: stopMobileNavInset,
  syncHeight: syncMobileNavHeight
} = useMobileBottomNavInset({
  enabled: isMobileViewport
})

const panelCollapsed = computed({
  get: () => chatMapPanelCollapsed.value,
  set: (value) => {
    setChatMapPanelCollapsed(value)
  }
})
const mobileSheetTop = ref(null)
const mobileChatView = ref('chat')
const chatPanelScrollTop = ref(0)
const shellClass = computed(() => [
  'chat-workspace',
  {
    'dock-collapsed': !isMobileViewport.value && !dockExpanded.value,
    'is-mobile': isMobileViewport.value
  }
])
const mobileNavActiveItem = computed(() => 'chat')
const isMobileNavVisible = computed(
  () =>
    isMobileViewport.value &&
    mobileChatView.value === 'chat' &&
    chatPanelScrollTop.value <= MOBILE_NAV_TOP_THRESHOLD_PX
)
const mobileBottomInset = computed(() =>
  isMobileNavVisible.value ? mobileNavHeight.value + MOBILE_NAV_BOTTOM_GAP_PX : 0
)
const shouldCenterMobilePlacePopup = computed(() => isMobileViewport.value)
const mobileMapControlsStyle = computed(() => {
  if (!isMobileViewport.value || mobileChatView.value !== 'map') return null
  if (!Number.isFinite(mobileSheetTop.value) || !Number.isFinite(mobileViewportHeight.value)) return null

  const top = Math.max(28, Math.trunc(Number(mobileSheetTop.value) - 140))
  return {
    top: `${top}px`,
    right: '12px',
    bottom: 'auto',
    alignItems: 'flex-end',
    gap: '8px'
  }
})

const apiLoaderEl = ref(null)
const mapViewportEl = ref(null)
const conversationPanelEl = ref(null)

const isLiveLocationPending = ref(false)
const mapReady = ref(false)
const resolvedCenter = ref(props.center)
let recommendationMarkersById = new Map()
let toastTimer = null
let chatStatePersistTimer = null
let chatWaitingMessageTimer = null
let fitMapAfterMarkerSync = false
let pendingScrollTop = 0
let isRestoringPanelScroll = false
let restoreScrollRafId = null
let restoreScrollNestedRafId = null
let routeSyncInFlight = false
let chatStreamAbortController = null
let chatStreamFlushFrameId = null
let inlinePreviewCloseTimer = null
let mapPopupAnchorSyncRafId = null
let mapPopupAnchorSyncNestedRafId = null

clearLegacyPlannerStorage()

const { mapCenter: sharedMapCenter, mapZoom: sharedMapZoom, setMapViewport } = useRoutePlannerMapViewportState({
  defaultCenter: props.center,
  defaultZoom: props.zoom,
  storageKey: CHAT_VIEWPORT_STORAGE_KEY
})

if (sharedMapCenter.value) {
  resolvedCenter.value = sharedMapCenter.value
}

const {
  mapEl,
  mapLocatePulseEl,
  locationControlTitle,
  mapSizeStyle,
  getInitialMapZoom,
  syncMapViewportRefs,
  syncSharedMapViewport,
  removeMapIdleListener,
  attachMapIdleListener,
  getCurrentMapZoom,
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
const shellStyle = computed(() => [
  mapSizeStyle.value,
  {
    '--mobile-nav-height': `${isMobileNavVisible.value ? mobileNavHeight.value : 0}px`
  }
])

const {
  clearCurrentLocationMarker: clearCurrentLocationMarkerBridge,
  fetchCurrentLocation,
  playLocationClickEffect
} = useCurrentLocationMapBridge({
  isLiveLocationPendingRef: isLiveLocationPending,
  mapEl,
  mapLocatePulseEl,
  setMapViewport,
  defaultZoom: () => props.zoom,
  markerClassName: 'current-location-marker chat-current-location-marker',
  onAfterSetLocation: (coords) => {
    resolvedCenter.value = coords
  }
})
const {
  hoverCameraSessionActive,
  enterHoverPreview,
  leaveHoverPreview,
  clearHoverPreview,
  consumeProgrammaticMoveFlag,
  attachManualCancelListeners,
  removeManualCancelListeners
} = useHoverMapCameraSession({
  mapEl,
  getCurrentZoom: getCurrentMapZoom,
  getInitialMapZoom,
  setMapViewport,
  previewMinZoom: PLACE_FOCUS_MIN_ZOOM
})

const activeChat = computed(() => getActiveChat(workspace.value))
const activeChatId = computed(() => String(activeChat.value?.id || '').trim())
const activeChatTitle = computed(() => String(activeChat.value?.title || 'Untitled').trim() || 'Untitled')
const messages = computed(() => (Array.isArray(activeChat.value?.messages) ? activeChat.value.messages : []))
const waitingMessageDots = ref(0)
const waitingMessage = computed(() => `${CHAT_WAITING_MESSAGE_BASE}${'.'.repeat(waitingMessageDots.value)}`)
const searchingMessage = computed(() => `${CHAT_SEARCHING_MESSAGE_BASE}${'.'.repeat(waitingMessageDots.value)}`)
const normalizeStreamingPhase = (phase) => (
  phase === 'searching' || phase === 'answering' ? phase : ''
)
const activeStreamingPhase = computed(() => {
  if (!activeChatId.value) return ''
  const draft = streamingAssistantDraft.value
  if (String(draft?.chatId || '').trim() !== activeChatId.value) return ''
  return normalizeStreamingPhase(draft?.streamPhase)
})
const activeStreamingAssistantDraft = computed(() => {
  if (!activeChatId.value) return null
  const draft = streamingAssistantDraft.value
  if (String(draft?.chatId || '').trim() !== activeChatId.value) return null
  const waitingLabel = draft?.streamPhase === 'searching' ? searchingMessage.value : waitingMessage.value

  const draftText =
    draft?.hasFirstChunk && String(draft?.text || '').length
      ? String(draft?.text || '')
      : waitingLabel

  return {
    id: `streaming-draft-${activeChatId.value}`,
    role: 'assistant',
    text: draftText,
    plainText: draftText,
    renderMode: 'plain',
    isStreamingDraft: true,
    streamPhase: normalizeStreamingPhase(draft?.streamPhase),
    recommendationPlaces: []
  }
})
const renderedMessageDerivationCache = new Map()

const buildRenderedMessageCacheSignature = (message = {}) => {
  const normalizedText = String(message?.text || '')
  const recommendationSignature = (Array.isArray(message?.recommendationPlaces) ? message.recommendationPlaces : [])
    .map((place) => {
      const placeId = normalizePlaceId(place?.placeId || place?.id || '')
      const placeTitle = String(place?.title || place?.name || '').trim()
      return `${placeId}:${placeTitle}`
    })
    .join('|')
  const citationSignature = (Array.isArray(message?.citations) ? message.citations : [])
    .map((citation) => {
      const startIndex = Math.max(0, Math.trunc(Number(citation?.startIndex) || 0))
      const endIndex = Math.max(0, Math.trunc(Number(citation?.endIndex) || 0))
      const url = String(citation?.url || '').trim()
      return `${startIndex}:${endIndex}:${url}`
    })
    .join('|')

  return [
    String(message?.role || ''),
    normalizedText,
    recommendationSignature,
    citationSignature
  ].join('::')
}

const deriveRenderedMessageState = (message = {}) => {
  const inlineLines =
    message?.role === 'assistant'
      ? buildInlineRecommendationLines(
        String(message?.text || ''),
        Array.isArray(message?.recommendationPlaces) ? message.recommendationPlaces : [],
        Array.isArray(message?.citations) ? message.citations : []
      )
      : buildInlineRecommendationLines(String(message?.text || ''), [])

  return {
    inlineLines,
    hasInlineRecommendationAnchors: inlineLines.some((line) =>
      Array.isArray(line) && line.some((segment) => segment?.place)
    )
  }
}

const getRenderedMessageState = (message = {}, { cache = true } = {}) => {
  const messageId = String(message?.id || '').trim()
  const signature = buildRenderedMessageCacheSignature(message)

  if (cache && messageId) {
    const cached = renderedMessageDerivationCache.get(messageId)
    if (cached?.signature === signature) {
      return cached.value
    }
  }

  const value = deriveRenderedMessageState(message)
  if (cache && messageId) {
    renderedMessageDerivationCache.set(messageId, {
      signature,
      value
    })
  }

  return value
}

const historicalRenderedMessages = computed(() =>
  messages.value.map((message) => ({
    ...message,
    renderMode: 'structured',
    ...getRenderedMessageState(message)
  }))
)

const renderedMessages = computed(() => {
  const historicalMessages = historicalRenderedMessages.value
  const draft = activeStreamingAssistantDraft.value
  if (!draft) return historicalMessages

  return [
    ...historicalMessages,
    draft
  ]
})
const recommendedPlaces = computed(() =>
  Array.isArray(activeChat.value?.recommendedPlaces) ? activeChat.value.recommendedPlaces : []
)
const displayRecommendedPlaces = computed(() => {
  const merged = new Map()

  for (const place of recommendedPlaces.value) {
    const placeId = normalizePlaceId(place?.placeId || place?.id || '')
    if (!placeId) continue
    merged.set(placeId, place)
  }

  return Array.from(merged.values())
})
const activePlaceId = computed(() => normalizePlaceId(activeChat.value?.activePlaceId || ''))
const inlinePreviewPlace = computed(() => {
  const previewPlaceId = normalizePlaceId(inlinePreviewPlaceId.value)
  if (!previewPlaceId) return null
  return (
    displayRecommendedPlaces.value.find(
      (place) => normalizePlaceId(place?.placeId || place?.id || '') === previewPlaceId
    ) || null
  )
})
const mapPopupPlace = computed(() => {
  const popupPlaceId = normalizePlaceId(mapPopupPlaceId.value)
  if (!popupPlaceId) return null
  return (
    displayRecommendedPlaces.value.find(
      (place) => normalizePlaceId(place?.placeId || place?.id || '') === popupPlaceId
    ) || null
  )
})
const chats = computed(() => (Array.isArray(workspace.value?.chats) ? workspace.value.chats : []))
const canSendMessage = computed(
  () =>
    Boolean(String(chatInput.value || '').trim()) &&
    !isSubmitting.value &&
    Boolean(activeChatId.value)
)

const normalizeRouteChatId = () => String(route.params?.chatId || '').trim()

const findChatByIdInWorkspace = (workspaceState, chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return null
  const allChats = Array.isArray(workspaceState?.chats) ? workspaceState.chats : []
  return allChats.find((chat) => chat.id === normalizedChatId) || null
}

const buildChatRoutePath = (chatId) => `/chat/${encodeURIComponent(String(chatId || '').trim())}`

const normalizeInputText = (value, maxLength = 2200) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, Math.max(1, Math.trunc(Number(maxLength) || 2200)))

const getProviderById = (providerId = '') => {
  const normalizedProviderId = String(providerId || '').trim()
  if (!normalizedProviderId) return null
  return aiProviders.value.find((provider) => provider.id === normalizedProviderId) || null
}

const isProviderModelWebSearchSupported = (provider, modelId = '') => {
  if (!provider || typeof provider !== 'object') return false
  const normalizedModelId = String(modelId || '').trim()
  if (!normalizedModelId) return false

  const supportByModel =
    provider.webSearchSupportByModel && typeof provider.webSearchSupportByModel === 'object'
      ? provider.webSearchSupportByModel
      : null
  if (
    supportByModel &&
    Object.prototype.hasOwnProperty.call(supportByModel, normalizedModelId)
  ) {
    return Boolean(supportByModel[normalizedModelId])
  }

  const modelOptions = Array.isArray(provider.modelOptions) ? provider.modelOptions : []
  const modelOption = modelOptions.find((option) => String(option?.id || '').trim() === normalizedModelId)
  if (modelOption) {
    return Boolean(modelOption.webSearchSupported)
  }

  return false
}

const resolveChatAiSettings = (chat = null) => {
  const sourceChat =
    chat && typeof chat === 'object' && !Array.isArray(chat)
      ? chat
      : {}
  const currentProvider = String(sourceChat.aiProvider || '').trim()
  const currentModel = String(sourceChat.aiModel || '').trim()
  const currentWebSearchEnabled = Boolean(sourceChat.webSearchEnabled)
  const providers = Array.isArray(aiProviders.value) ? aiProviders.value : []
  const fallbackProvider =
    providers.find((provider) => provider.id === String(aiDefaultProvider.value || '').trim()) ||
    providers[0] ||
    null

  if (!providers.length || !fallbackProvider) {
    return {
      provider: currentProvider,
      model: currentModel,
      webSearchEnabled: currentWebSearchEnabled,
      modelWebSearchSupported: false,
      needsPersist: false,
      hadInvalidSelection: false
    }
  }

  let provider = currentProvider
  let model = currentModel
  let hadInvalidSelection = false

  const providerExists = providers.some((candidate) => candidate.id === provider)
  if (!providerExists) {
    if (provider) hadInvalidSelection = true
    const providerFromModel =
      model
        ? providers.find(
          (candidate) => Array.isArray(candidate.models) && candidate.models.includes(model)
        )
        : null
    provider = String(providerFromModel?.id || fallbackProvider.id || '').trim()
  }

  const selectedProvider = providers.find((candidate) => candidate.id === provider) || fallbackProvider
  const providerModels = Array.isArray(selectedProvider?.models) ? selectedProvider.models : []
  if (!providerModels.includes(model)) {
    if (model) hadInvalidSelection = true
    model = String(selectedProvider?.defaultModel || providerModels[0] || '').trim()
  }
  if (!model) {
    model = String(selectedProvider?.defaultModel || providerModels[0] || '').trim()
  }

  if (!provider) {
    provider = String(selectedProvider?.id || '').trim()
  }

  const modelWebSearchSupported = isProviderModelWebSearchSupported(selectedProvider, model)
  const webSearchEnabled = currentWebSearchEnabled && modelWebSearchSupported
  const needsPersist =
    provider !== currentProvider ||
    model !== currentModel ||
    webSearchEnabled !== currentWebSearchEnabled

  return {
    provider,
    model,
    webSearchEnabled,
    modelWebSearchSupported,
    needsPersist,
    hadInvalidSelection
  }
}

const hasAiProviderCatalog = computed(() => Array.isArray(aiProviders.value) && aiProviders.value.length > 0)
const activeChatResolvedAiSettings = computed(() => resolveChatAiSettings(activeChat.value))
const activeModelWebSearchSupported = computed(
  () => Boolean(activeChatResolvedAiSettings.value.modelWebSearchSupported)
)
const activeChatWebSearchEnabled = computed(() => Boolean(activeChatResolvedAiSettings.value.webSearchEnabled))
const activeChatProviderLabel = computed(() => {
  const provider = getProviderById(activeChatResolvedAiSettings.value.provider)
  return String(provider?.name || activeChatResolvedAiSettings.value.provider || 'Model').trim() || 'Model'
})
const activeChatModelLabel = computed(
  () => String(activeChatResolvedAiSettings.value.model || '').trim() || 'Select model'
)
const activeChatWebSearchStatusLabel = computed(
  () => {
    if (activeStreamingPhase.value === 'searching') {
      return 'Searching the web'
    }

    return activeChatWebSearchEnabled.value ? 'Web search on' : 'Web search off'
  }
)
const activeChatWebSearchDisabledTitle = 'Web search is not supported by this model'
const activeChatModelTooltipLabel = computed(
  () => `Current model: ${activeChatProviderLabel.value} / ${activeChatModelLabel.value}`
)
const activeChatWebSearchTooltipLabel = computed(
  () =>
    activeModelWebSearchSupported.value
      ? activeChatWebSearchStatusLabel.value
      : activeChatWebSearchDisabledTitle
)

const clearToastTimer = () => {
  if (!toastTimer) return
  clearTimeout(toastTimer)
  toastTimer = null
}

const showToast = (message) => {
  const normalized = String(message || '').trim()
  if (!normalized) return
  toastMessage.value = normalized
  clearToastTimer()
  toastTimer = setTimeout(() => {
    toastMessage.value = ''
    toastTimer = null
  }, TOAST_DURATION_MS)
}

const clearChatStatePersistTimer = () => {
  if (!chatStatePersistTimer) return
  clearTimeout(chatStatePersistTimer)
  chatStatePersistTimer = null
}

const clearChatWaitingMessageTimer = () => {
  if (!chatWaitingMessageTimer) return
  clearInterval(chatWaitingMessageTimer)
  chatWaitingMessageTimer = null
}

const startChatWaitingMessageTimer = () => {
  if (chatWaitingMessageTimer) return
  chatWaitingMessageTimer = setInterval(() => {
    waitingMessageDots.value = (waitingMessageDots.value + 1) % 4
  }, CHAT_WAITING_MESSAGE_STEP_MS)
}

const persistChatWorkspaceNow = () => {
  writeChatWorkspace(workspace.value)
}

const schedulePersistChatWorkspace = () => {
  clearChatStatePersistTimer()
  chatStatePersistTimer = setTimeout(() => {
    chatStatePersistTimer = null
    persistChatWorkspaceNow()
  }, CHAT_STATE_PERSIST_DEBOUNCE_MS)
}

const clearRestoreScrollFrames = () => {
  if (restoreScrollRafId) {
    cancelAnimationFrame(restoreScrollRafId)
    restoreScrollRafId = null
  }
  if (restoreScrollNestedRafId) {
    cancelAnimationFrame(restoreScrollNestedRafId)
    restoreScrollNestedRafId = null
  }
}

const clearInlinePreviewCloseTimer = () => {
  if (!inlinePreviewCloseTimer) return
  clearTimeout(inlinePreviewCloseTimer)
  inlinePreviewCloseTimer = null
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

const closeChatMapPlacePopup = () => {
  clearMapPopupAnchorSyncFrames()
  mapPopupPlaceId.value = ''
  mapPopupAnchorEl.value = null
  mapPopupSource.value = ''
}

const isInlinePreviewPinned = () => inlinePreviewMode.value === 'pinned'

const getChatPanelScrollTop = () => {
  const panel = conversationPanelEl.value?.getScrollElement?.()
  if (!panel) return 0
  const scrollTop = Number(panel.scrollTop)
  if (!Number.isFinite(scrollTop) || scrollTop <= 0) return 0
  return Math.max(0, Math.trunc(scrollTop))
}

const setChatPanelScrollTop = (value) => {
  const normalizedValue = Math.max(0, Math.trunc(Number(value) || 0))
  pendingScrollTop = normalizedValue
  chatPanelScrollTop.value = normalizedValue
}

const persistActiveChatScroll = (chatId = activeChatId.value) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return
  workspace.value = updateChatPanelScroll(workspace.value, normalizedChatId, pendingScrollTop)
}

const restoreChatPanelScroll = () => {
  const panel = conversationPanelEl.value?.getScrollElement?.()
  const chat = activeChat.value
  if (!panel || !chat) return

  const targetScrollTop = Math.max(0, Math.trunc(Number(chat.panelScrollTop) || 0))
  const maxScrollTop = Math.max(0, (Number(panel.scrollHeight) || 0) - (Number(panel.clientHeight) || 0))
  setChatPanelScrollTop(Math.min(targetScrollTop, maxScrollTop))

  isRestoringPanelScroll = true
  panel.scrollTop = pendingScrollTop
  clearRestoreScrollFrames()
  restoreScrollRafId = requestAnimationFrame(() => {
    restoreScrollRafId = null
    restoreScrollNestedRafId = requestAnimationFrame(() => {
      restoreScrollNestedRafId = null
      isRestoringPanelScroll = false
    })
  })
}

const onChatPanelScroll = () => {
  if (isRestoringPanelScroll) return
  setChatPanelScrollTop(getChatPanelScrollTop())
}

const scrollChatPanelToBottom = () => {
  nextTick(() => {
    if (typeof conversationPanelEl.value?.scrollToBottom === 'function') {
      conversationPanelEl.value.scrollToBottom()
    } else {
      const panel = conversationPanelEl.value?.getScrollElement?.()
      if (!panel) return
      panel.scrollTop = panel.scrollHeight
    }
    setChatPanelScrollTop(getChatPanelScrollTop())
  })
}

const clearChatStreamAbortController = () => {
  clearChatStreamFlushTimer()
  if (!chatStreamAbortController) return
  chatStreamAbortController.abort()
  chatStreamAbortController = null
}

const clearChatStreamFlushTimer = () => {
  if (!chatStreamFlushFrameId) return
  cancelAnimationFrame(chatStreamFlushFrameId)
  chatStreamFlushFrameId = null
}

const getPendingStreamingReplyText = (draft = {}) => {
  const rawText = String(draft?.rawText || '')
  const displayedText = String(draft?.text || '')
  if (!rawText) return ''
  if (displayedText && rawText.startsWith(displayedText)) {
    return rawText.slice(displayedText.length)
  }
  return rawText
}

const flushStreamingReplyText = (chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return false

  const draft = streamingAssistantDraft.value
  if (String(draft?.chatId || '').trim() !== normalizedChatId) return false

  const pendingText = getPendingStreamingReplyText(draft)
  if (!pendingText) {
    clearChatStreamFlushTimer()
    return false
  }

  streamingAssistantDraft.value = {
    ...draft,
    text: `${String(draft?.text || '')}${pendingText}`,
    streamPhase: 'answering'
  }

  if (!getPendingStreamingReplyText(streamingAssistantDraft.value)) {
    clearChatStreamFlushTimer()
  }

  return true
}

const scheduleStreamingReplyFlush = (chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId || chatStreamFlushFrameId) return

  chatStreamFlushFrameId = requestAnimationFrame(() => {
    chatStreamFlushFrameId = null
    const didFlush = flushStreamingReplyText(normalizedChatId)
    if (didFlush && normalizedChatId === activeChatId.value) {
      scrollChatPanelToBottom()
    }
  })
}

const appendStreamingReplyDelta = (chatId, chunk) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId || !chunk) return

  const draft = streamingAssistantDraft.value
  if (String(draft?.chatId || '').trim() !== normalizedChatId) return
  const shouldFlushImmediately = !String(draft?.text || '')

  streamingAssistantDraft.value = {
    ...draft,
    chatId: normalizedChatId,
    rawText: `${String(draft?.rawText || '')}${chunk}`,
    hasFirstChunk: true,
    streamPhase: 'answering'
  }

  if (shouldFlushImmediately) {
    const didFlush = flushStreamingReplyText(normalizedChatId)
    if (didFlush && normalizedChatId === activeChatId.value) {
      scrollChatPanelToBottom()
    }
    return
  }

  scheduleStreamingReplyFlush(normalizedChatId)
}

const setStreamingPhase = (chatId, phase) => {
  const normalizedChatId = String(chatId || '').trim()
  const normalizedPhase = normalizeStreamingPhase(phase)
  if (!normalizedChatId || !normalizedPhase) return

  const draft = streamingAssistantDraft.value
  if (String(draft?.chatId || '').trim() !== normalizedChatId) return
  if (normalizeStreamingPhase(draft?.streamPhase) === normalizedPhase) return

  streamingAssistantDraft.value = {
    ...draft,
    streamPhase: normalizedPhase
  }
}

const resetStreamingAssistantState = () => {
  clearChatStreamFlushTimer()
  streamingAssistantDraft.value = createEmptyStreamingAssistantDraft()
}

watch(
  () => {
    const draft = streamingAssistantDraft.value
    return Boolean(String(draft?.chatId || '').trim()) && !draft?.hasFirstChunk
  },
  (isWaiting) => {
    if (isWaiting) {
      waitingMessageDots.value = 0
      startChatWaitingMessageTimer()
      return
    }

    clearChatWaitingMessageTimer()
    waitingMessageDots.value = 0
  },
  { immediate: true }
)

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
  persistChatWorkspaceNow()
  chatPickerPrevDockExpanded.value = Boolean(dockExpanded.value)
  if (dockExpanded.value) {
    setDockExpanded(false)
  }
  chatPickerOpen.value = true
}

const closeChatPicker = () => {
  chatPickerOpen.value = false
  workspace.value = readChatWorkspace()
  if (chatPickerPrevDockExpanded.value !== null) {
    setDockExpanded(chatPickerPrevDockExpanded.value)
    chatPickerPrevDockExpanded.value = null
  }
}

const openMobileMapView = () => {
  if (!isMobileViewport.value) return
  mobileChatView.value = 'map'
  closeTitleMenu()
  closeComposerMenu()
}

const returnToMobileChatView = () => {
  if (!isMobileViewport.value) return
  mobileChatView.value = 'chat'
  nextTick(() => {
    focusChatInput()
  })
}

const handleMobileSheetTopChange = (top) => {
  const numeric = Number(top)
  mobileSheetTop.value = Number.isFinite(numeric) ? numeric : null
}

const focusChatInput = () => {
  if (isMobileViewport.value) return
  conversationPanelEl.value?.focusInput?.()
}

const resizeChatInput = () => {
  const inputEl = conversationPanelEl.value?.getInputElement?.()
  if (!(inputEl instanceof HTMLTextAreaElement)) return

  inputEl.style.height = 'auto'
  const contentHeight = Number(inputEl.scrollHeight) || CHAT_INPUT_MIN_HEIGHT_PX
  const nextHeight = Math.max(CHAT_INPUT_MIN_HEIGHT_PX, Math.min(CHAT_INPUT_MAX_HEIGHT_PX, contentHeight))
  inputEl.style.height = `${nextHeight}px`
  inputEl.style.overflowY = contentHeight > CHAT_INPUT_MAX_HEIGHT_PX ? 'auto' : 'hidden'
  isChatInputMultiline.value = nextHeight > CHAT_INPUT_MIN_HEIGHT_PX + 2
}

const handleChatInput = () => {
  resizeChatInput()
}

const persistChatAiSettings = (chatId, nextSettings = {}) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return
  workspace.value = updateChatAiSettings(workspace.value, normalizedChatId, nextSettings)
}

const ensureAiProviderCatalogLoaded = async ({ force = false } = {}) => {
  if (aiProvidersLoading.value) return
  if (aiProvidersLoaded.value && !force) return

  aiProvidersLoading.value = true
  aiProvidersError.value = ''

  try {
    const payload = await fetchChatAiProviders()
    const providers = Array.isArray(payload?.providers) ? payload.providers : []
    aiProviders.value = providers

    const defaultProvider =
      providers.find((provider) => provider.id === String(payload?.defaultProvider || '').trim()) ||
      providers[0] ||
      null
    const fallbackModel = String(defaultProvider?.defaultModel || defaultProvider?.models?.[0] || '').trim()

    aiDefaultProvider.value = String(defaultProvider?.id || '').trim()
    aiDefaultModel.value = String(payload?.defaultModel || fallbackModel).trim() || fallbackModel
    aiProvidersLoaded.value = true
  } catch (error) {
    aiProvidersError.value = String(error?.message || 'Unable to load available models')
    aiProviders.value = []
    aiDefaultProvider.value = ''
    aiDefaultModel.value = ''
    aiProvidersLoaded.value = false
  } finally {
    aiProvidersLoading.value = false
  }
}

const ensureChatAiSettingsForChat = (chatId, { notifyFallback = false } = {}) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return null

  const chat = findChatByIdInWorkspace(workspace.value, normalizedChatId)
  if (!chat) return null

  const resolved = resolveChatAiSettings(chat)
  if (resolved.needsPersist) {
    persistChatAiSettings(normalizedChatId, {
      aiProvider: resolved.provider,
      aiModel: resolved.model,
      webSearchEnabled: resolved.webSearchEnabled
    })
  }

  if (
    notifyFallback &&
    resolved.hadInvalidSelection &&
    !aiFallbackToastChatIds.value.has(normalizedChatId)
  ) {
    aiFallbackToastChatIds.value.add(normalizedChatId)
    showToast('The previous model is unavailable. Switched to the default model.')
  }

  return resolved
}

const closeComposerMenu = () => {
  composerMenuOpen.value = false
  composerMenuView.value = 'root'
}

const openComposerRootMenu = async () => {
  await ensureAiProviderCatalogLoaded()
  composerMenuView.value = 'root'
  composerMenuOpen.value = true
}

const openComposerModelMenu = async () => {
  await ensureAiProviderCatalogLoaded()
  composerMenuView.value = 'model'
  composerMenuOpen.value = true
  if (!hasAiProviderCatalog.value && aiProvidersError.value) {
    showToast('Model list is unavailable right now.')
  }
}

const toggleComposerMenu = async () => {
  if (composerMenuOpen.value) {
    closeComposerMenu()
    return
  }
  await openComposerRootMenu()
}

const isModelSelected = (providerId, modelId) => {
  const normalizedProviderId = String(providerId || '').trim()
  const normalizedModelId = String(modelId || '').trim()
  if (!normalizedProviderId || !normalizedModelId) return false
  return (
    normalizedProviderId === activeChatResolvedAiSettings.value.provider &&
    normalizedModelId === activeChatResolvedAiSettings.value.model
  )
}

const selectModelForActiveChat = (providerId, modelId) => {
  const chatId = activeChatId.value
  if (!chatId) return

  const provider = getProviderById(providerId)
  if (!provider) return

  const normalizedModelId = String(modelId || '').trim()
  if (!normalizedModelId || !provider.models.includes(normalizedModelId)) return
  const modelWebSearchSupported = isProviderModelWebSearchSupported(provider, normalizedModelId)
  const currentResolved = ensureChatAiSettingsForChat(chatId) || activeChatResolvedAiSettings.value

  persistChatAiSettings(chatId, {
    aiProvider: provider.id,
    aiModel: normalizedModelId,
    webSearchEnabled: modelWebSearchSupported && Boolean(currentResolved?.webSearchEnabled)
  })
  closeComposerMenu()
}

const toggleActiveChatWebSearch = () => {
  const chatId = activeChatId.value
  if (!chatId) return
  if (!activeModelWebSearchSupported.value) return

  const resolved = ensureChatAiSettingsForChat(chatId) || activeChatResolvedAiSettings.value
  persistChatAiSettings(chatId, {
    aiProvider: resolved.provider,
    aiModel: resolved.model,
    webSearchEnabled: !Boolean(resolved.webSearchEnabled)
  })
}

const openModelMenuFromStatus = async () => {
  await openComposerModelMenu()
}

const closeTitleMenu = () => {
  titleMenuOpen.value = false
}

const toggleTitleMenu = () => {
  titleMenuOpen.value = !titleMenuOpen.value
}

const closeRenameModal = () => {
  renameModalOpen.value = false
  renameTargetChatId.value = ''
  renameValue.value = ''
}

const openRenameModal = (chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return
  const chat = chats.value.find((item) => item.id === normalizedChatId)
  if (!chat) return

  renameTargetChatId.value = normalizedChatId
  renameValue.value = String(chat.title || 'Untitled')
  renameModalOpen.value = true
  closeTitleMenu()
  nextTick(() => {
    const input = document.querySelector('.rename-modal-input')
    input?.focus?.()
    input?.select?.()
  })
}

const submitRenameChat = () => {
  const chatId = String(renameTargetChatId.value || '').trim()
  const nextTitle = normalizeInputText(renameValue.value, 120)
  if (!chatId || !nextTitle) return

  workspace.value = renameChatSession(workspace.value, chatId, nextTitle)
  closeRenameModal()
}

const closeDeleteConfirm = () => {
  deleteConfirmOpen.value = false
  deleteTargetChatId.value = ''
}

const openDeleteConfirm = (chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return
  deleteTargetChatId.value = normalizedChatId
  deleteConfirmOpen.value = true
  closeTitleMenu()
}

const navigateToChatRoute = async (chatId, { replace = false } = {}) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return
  const currentRouteChatId = normalizeRouteChatId()
  const hasNewChatQuery = Boolean(String(route.query.new || '').trim())
  if (currentRouteChatId === normalizedChatId && !hasNewChatQuery) return

  const targetPath = buildChatRoutePath(normalizedChatId)
  if (replace) {
    await router.replace(targetPath)
    return
  }
  await router.push(targetPath)
}

const applyChatSelection = (chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId || normalizedChatId === activeChatId.value) return false
  persistActiveChatScroll()
  workspace.value = selectChatSession(workspace.value, normalizedChatId)
  closeTitleMenu()
  closeComposerMenu()
  recommendationErrorMessage.value = ''
  chatInput.value = ''
  scrollChatPanelToBottom()
  nextTick(() => {
    focusChatInput()
  })
  return true
}

const confirmDeleteChat = async () => {
  if (!deleteTargetChatId.value) return
  const deletingChatId = String(deleteTargetChatId.value || '').trim()
  const routeChatId = normalizeRouteChatId()
  const deletingCurrentRouteChat = Boolean(deletingChatId) && deletingChatId === routeChatId

  persistActiveChatScroll()
  workspace.value = deleteChatSession(workspace.value, deletingChatId)
  deleteConfirmOpen.value = false
  deleteTargetChatId.value = ''
  closeComposerMenu()
  chatInput.value = ''
  recommendationErrorMessage.value = ''

  if (deletingCurrentRouteChat) {
    const created = createNewChatSession()
    const replacementChatId = String(created?.id || '').trim()
    if (replacementChatId) {
      await navigateToChatRoute(replacementChatId, { replace: true })
      return
    }
  }

  nextTick(() => {
    restoreChatPanelScroll()
    focusChatInput()
  })
}

const createNewChatSession = ({ closeHistorySearch = false } = {}) => {
  persistActiveChatScroll()
  const created = createChatSession(workspace.value, {
    title: 'Untitled',
    activate: true
  })
  workspace.value = created.workspace
  if (closeHistorySearch) {
    workspace.value = setSearchQuery(workspace.value, '')
  }
  chatInput.value = ''
  recommendationErrorMessage.value = ''
  closeTitleMenu()
  closeComposerMenu()
  nextTick(() => {
    restoreChatPanelScroll()
    focusChatInput()
  })
  return created.chat || null
}

const normalizeMarkerLabel = (value) => {
  const normalized = String(value || '').trim()
  if (!normalized) return 'Location'
  if (normalized.length <= 24) return normalized
  return `${normalized.slice(0, 23)}…`
}

const buildRecommendationMarkerContent = (place = {}) => {
  const markerContent = document.createElement('div')
  markerContent.className = 'chat-place-marker'

  const anchor = document.createElement('span')
  anchor.className = 'chat-place-marker-anchor'
  anchor.setAttribute('aria-hidden', 'true')

  const label = document.createElement('span')
  label.className = 'chat-place-marker-label'
  label.textContent = normalizeMarkerLabel(place.title)

  const dot = document.createElement('span')
  dot.className = 'chat-place-marker-dot'
  dot.textContent = '+'

  markerContent.appendChild(dot)
  markerContent.appendChild(anchor)
  markerContent.appendChild(label)
  return markerContent
}

const applyRecommendationMarkerState = (markerEl, { active = false } = {}) => {
  if (!markerEl) return
  const content = markerEl.querySelector('.chat-place-marker')
  if (!content) return

  content.classList.toggle('is-active', Boolean(active))
  const zIndex = active ? 999 : 1
  markerEl.style.zIndex = String(zIndex)
  markerEl.setAttribute('z-index', String(zIndex))
  if ('zIndex' in markerEl) {
    markerEl.zIndex = zIndex
  }
}

const applyAllMarkerStates = () => {
  for (const [placeId, markerEl] of recommendationMarkersById.entries()) {
    applyRecommendationMarkerState(markerEl, {
      active: placeId === activePlaceId.value
    })
  }
}

const setActivePlaceId = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId || '')
  const currentPlaces = recommendedPlaces.value
  workspace.value = updateChatRecommendations(workspace.value, activeChatId.value, {
    recommendedPlaces: currentPlaces,
    activePlaceId: normalizedPlaceId
  })
}

const panMapToPlace = (placeId, { onlyIfOutsideBounds = false } = {}) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  const place = displayRecommendedPlaces.value.find(
    (item) => normalizePlaceId(item?.placeId || item?.id || '') === normalizedPlaceId
  )
  const position = toLatLngLiteral(place?.position)
  if (!place || !position || !mapEl.value) return
  if (onlyIfOutsideBounds && isPlaceInsideMapBounds({ mapEl, position })) return

  const currentZoom = Number(getCurrentMapZoom())
  const preservedZoom = Number.isFinite(currentZoom) ? currentZoom : getInitialMapZoom()

  focusMapOnPlacePosition({
    mapEl,
    position,
    getCurrentZoom: getCurrentMapZoom,
    getInitialMapZoom,
    minZoom: preservedZoom,
    setMapViewport
  })
}

const resolveRecommendationMarkerAnchorEl = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return null
  const markerEl = recommendationMarkersById.get(normalizedPlaceId)
  if (!(markerEl instanceof HTMLElement)) return null
  return markerEl.querySelector('.chat-place-marker-anchor') || markerEl
}

const syncChatMapPopupAnchor = (placeId = mapPopupPlaceId.value) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) {
    mapPopupAnchorEl.value = null
    return
  }

  mapPopupAnchorEl.value = resolveRecommendationMarkerAnchorEl(normalizedPlaceId)
  mapPopupRepositionKey.value += 1
}

const queueChatMapPopupAnchorSync = (placeId = mapPopupPlaceId.value) => {
  clearMapPopupAnchorSyncFrames()
  mapPopupAnchorSyncRafId = requestAnimationFrame(() => {
    mapPopupAnchorSyncRafId = null
    mapPopupAnchorSyncNestedRafId = requestAnimationFrame(() => {
      mapPopupAnchorSyncNestedRafId = null
      syncChatMapPopupAnchor(placeId)
    })
  })
}

const openChatMapPlacePopup = (place, { source = '' } = {}) => {
  const normalizedPlaceId = normalizePlaceId(place?.placeId || place?.id || '')
  if (!normalizedPlaceId) return

  mapPopupPlaceId.value = normalizedPlaceId
  mapPopupSource.value = String(source || '').trim()
  syncChatMapPopupAnchor(normalizedPlaceId)
  queueChatMapPopupAnchorSync(normalizedPlaceId)
}

const clearRecommendationMarkers = () => {
  for (const markerEl of recommendationMarkersById.values()) {
    markerEl.remove()
  }
  recommendationMarkersById = new Map()
  closeChatMapPlacePopup()
}

const syncRecommendationMarkers = () => {
  if (!mapReady.value || !mapEl.value) return

  const nextById = new Map()
  for (const place of displayRecommendedPlaces.value) {
    const placeId = normalizePlaceId(place?.placeId || place?.id || '')
    const position = toLatLngLiteral(place?.position)
    if (!placeId || !position) continue
    nextById.set(placeId, {
      placeId,
      place,
      position
    })
  }

  for (const [placeId, markerEl] of recommendationMarkersById.entries()) {
    if (nextById.has(placeId)) continue
    markerEl.remove()
    recommendationMarkersById.delete(placeId)
  }

  for (const entry of nextById.values()) {
    const existing = recommendationMarkersById.get(entry.placeId)
    if (existing) {
      existing.position = entry.position
      existing.title = String(entry.place?.title || '')
      const labelEl = existing.querySelector('.chat-place-marker-label')
      if (labelEl) {
        labelEl.textContent = normalizeMarkerLabel(entry.place?.title)
      }
      continue
    }

    const markerEl = document.createElement('gmp-advanced-marker')
    markerEl.position = entry.position
    markerEl.title = String(entry.place?.title || '')
    markerEl.setAttribute('anchor-left', '-50%')
    markerEl.setAttribute('anchor-top', '-50%')
    markerEl.setAttribute('gmp-clickable', '')

    const markerContent = buildRecommendationMarkerContent(entry.place)
    markerContent.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      dismissInlinePlacePreviewUi()
      clearHoverPreview({ restore: false })
      setActivePlaceId(entry.placeId)
      panMapToPlace(entry.placeId, { onlyIfOutsideBounds: true })
      scrollToRecommendationCard(entry.placeId)
      openChatMapPlacePopup(entry.place, {
        source: 'chat-marker'
      })
    })
    markerContent.addEventListener('mouseenter', () => {
      setActivePlaceId(entry.placeId)
    })

    markerEl.appendChild(markerContent)
    mapEl.value.appendChild(markerEl)
    recommendationMarkersById.set(entry.placeId, markerEl)
  }

  if (activePlaceId.value && !nextById.has(activePlaceId.value)) {
    setActivePlaceId('')
  } else if (!activePlaceId.value && nextById.size) {
    setActivePlaceId(nextById.keys().next().value || '')
  }

  applyAllMarkerStates()

  if (mapPopupPlaceId.value) {
    syncChatMapPopupAnchor()
  }
}

const fitMapToRecommendedPlaces = () => {
  if (!mapReady.value || !mapEl.value) return

  const positions = displayRecommendedPlaces.value
    .map((item) => toLatLngLiteral(item?.position))
    .filter(Boolean)
  if (!positions.length) return

  if (positions.length === 1) {
    panMapToPlace(displayRecommendedPlaces.value[0]?.placeId || '')
    return
  }

  if (!window.google?.maps?.LatLngBounds) return
  const bounds = new window.google.maps.LatLngBounds()
  for (const position of positions) {
    bounds.extend(position)
  }
  mapEl.value.innerMap?.fitBounds?.(bounds, MAP_FIT_PADDING_PX)
}

const findLatestRecommendationCardElement = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return null
  const panel = conversationPanelEl.value?.getScrollElement?.()
  if (!(panel instanceof HTMLElement)) return null

  const nodes = panel.querySelectorAll(`[${RECOMMENDATION_PLACE_ATTR}]`)
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index]
    if (!(node instanceof HTMLElement)) continue
    const nodePlaceId = normalizePlaceId(node.getAttribute(RECOMMENDATION_PLACE_ATTR) || '')
    if (!nodePlaceId || nodePlaceId !== normalizedPlaceId) continue
    return node
  }

  return null
}

const findLatestRecommendationPlaceGridCardElement = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return null
  const panel = conversationPanelEl.value?.getScrollElement?.()
  if (!(panel instanceof HTMLElement)) return null

  const nodes = panel.querySelectorAll('.message-place-grid [data-place-id]')
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index]
    if (!(node instanceof HTMLElement)) continue
    const nodePlaceId = normalizePlaceId(node.getAttribute('data-place-id') || '')
    if (!nodePlaceId || nodePlaceId !== normalizedPlaceId) continue
    return node
  }

  return null
}

const scrollToRecommendationCard = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return

  const scrollAction = () => {
    const target =
      findLatestRecommendationCardElement(normalizedPlaceId) ||
      findLatestRecommendationPlaceGridCardElement(normalizedPlaceId)
    if (!target) return
    target.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
      inline: 'nearest'
    })
  }

  if (panelCollapsed.value) {
    panelCollapsed.value = false
    nextTick(() => {
      scrollAction()
    })
    return
  }

  scrollAction()
}

const dismissInlinePlacePreviewUi = () => {
  clearInlinePreviewCloseTimer()

  const previewPlaceId = normalizePlaceId(inlinePreviewPlaceId.value)
  const previewMode = inlinePreviewMode.value

  inlinePreviewPlaceId.value = ''
  inlinePreviewMode.value = ''
  inlinePreviewAnchorEl.value = null

  return {
    previewPlaceId,
    previewMode
  }
}

const closeInlinePlacePreview = ({ restoreMap = true } = {}) => {
  const { previewPlaceId, previewMode } = dismissInlinePlacePreviewUi()

  if (previewMode !== 'hover') return
  if (previewPlaceId && previewPlaceId === activePlaceId.value) {
    setActivePlaceId('')
  }
  leaveHoverPreview({ restore: restoreMap })
}

const scheduleInlinePlacePreviewClose = ({ restoreMap = true } = {}) => {
  if (isInlinePreviewPinned()) return
  clearInlinePreviewCloseTimer()
  inlinePreviewCloseTimer = setTimeout(() => {
    inlinePreviewCloseTimer = null
    closeInlinePlacePreview({ restoreMap })
  }, INLINE_PREVIEW_CLOSE_DELAY_MS)
}

const openInlineHoverPreview = (place, anchorEl) => {
  if (isInlinePreviewPinned()) return
  const normalizedPlaceId = normalizePlaceId(place?.placeId || place?.id || '')
  if (!normalizedPlaceId || !(anchorEl instanceof HTMLElement)) return

  clearInlinePreviewCloseTimer()
  inlinePreviewPlaceId.value = normalizedPlaceId
  inlinePreviewMode.value = 'hover'
  inlinePreviewAnchorEl.value = anchorEl
  setActivePlaceId(normalizedPlaceId)
  enterHoverPreview(place?.position)
}

const pinInlinePlacePreview = (place, anchorEl) => {
  const normalizedPlaceId = normalizePlaceId(place?.placeId || place?.id || '')
  if (!normalizedPlaceId || !(anchorEl instanceof HTMLElement)) return

  clearInlinePreviewCloseTimer()
  inlinePreviewPlaceId.value = normalizedPlaceId
  inlinePreviewMode.value = 'pinned'
  inlinePreviewAnchorEl.value = anchorEl
  setActivePlaceId(normalizedPlaceId)
  clearHoverPreview({ restore: false })
  panMapToPlace(normalizedPlaceId, { onlyIfOutsideBounds: true })
}

const handleInlinePlaceAnchorMouseenter = (place, event) => {
  const anchorEl = event?.currentTarget
  if (!(anchorEl instanceof HTMLElement)) return
  if (!isMobileViewport.value) {
    handleMessagePlaceCardHoverEnter(place)
    return
  }
  openInlineHoverPreview(place, anchorEl)
}

const handleInlinePlaceAnchorMouseleave = (place) => {
  if (!isMobileViewport.value) {
    handleMessagePlaceCardHoverLeave(place)
    return
  }
  scheduleInlinePlacePreviewClose({ restoreMap: true })
}

const handleInlinePlaceAnchorFocus = (place, event) => {
  const anchorEl = event?.currentTarget
  if (!(anchorEl instanceof HTMLElement)) return
  if (!isMobileViewport.value) {
    handleMessagePlaceCardHoverEnter(place)
    return
  }
  openInlineHoverPreview(place, anchorEl)
}

const handleInlinePlaceAnchorBlur = (event) => {
  if (!isMobileViewport.value) {
    const relatedTarget = event?.relatedTarget
    if (relatedTarget instanceof Element && relatedTarget.closest('.chat-inline-preview-shell')) {
      return
    }
    leaveHoverPreview({ restore: true })
    return
  }
  const relatedTarget = event?.relatedTarget
  if (relatedTarget instanceof Element && relatedTarget.closest('.chat-inline-preview-shell')) {
    return
  }
  scheduleInlinePlacePreviewClose({ restoreMap: true })
}

const handleInlinePlaceAnchorClick = (place, event) => {
  const placeId = getRecommendationPlaceId(place)
  if (!placeId) return
  dismissInlinePlacePreviewUi()
  clearHoverPreview({ restore: false })
  setActivePlaceId(placeId)
  panMapToPlace(placeId, { onlyIfOutsideBounds: true })
  openChatMapPlacePopup(place, {
    source: 'chat-inline'
  })
}

const handleInlinePreviewEnter = () => {
  clearInlinePreviewCloseTimer()
}

const handleInlinePreviewLeave = () => {
  scheduleInlinePlacePreviewClose({ restoreMap: true })
}

const handleMapIdle = () => {
  consumeProgrammaticMoveFlag()
  if (hoverCameraSessionActive.value) return
  const { center } = syncSharedMapViewport()
  if (center) {
    resolvedCenter.value = center
  }
  if (mapPopupPlaceId.value) {
    queueChatMapPopupAnchorSync()
  }
}

const initializeMap = async () => {
  syncMapViewportRefs()

  const apiKey = String(props.apiKey || DEFAULT_GOOGLE_MAPS_API_KEY).trim()
  const loaderConfigured = configureGoogleMapsApiLoader(apiLoaderEl.value, {
    apiKey,
    libraries: 'places,marker'
  })
  if (!loaderConfigured) {
    console.error('Cannot load Google Maps API: set VITE_GOOGLE_MAPS_API_KEY in frontend env.')
    return
  }

  const APILoader = await loadGoogleMapsExtendedApiLoader()
  await customElements.whenDefined('gmp-map')
  if (!mapEl.value?.innerMap) return

  mapEl.value.innerMap.setOptions({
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
  })

  attachMapIdleListener(handleMapIdle)
  attachManualCancelListeners()
  syncSharedMapViewport()

  await APILoader.importLibrary('places')
  await APILoader.importLibrary('marker')

  mapReady.value = true
  syncRecommendationMarkers()
}

const locateCurrentLocation = async () => {
  playLocationClickEffect()
  if (isLiveLocationPending.value) return

  isLiveLocationPending.value = true
  try {
    await fetchCurrentLocation({ center: true })
  } catch (error) {
    console.warn('Locate current location failed', error)
    showToast('Could not access your current location.')
  } finally {
    isLiveLocationPending.value = false
  }
}

const toggleMapPanel = () => {
  panelCollapsed.value = !panelCollapsed.value
  if (!panelCollapsed.value) {
    nextTick(() => {
      focusChatInput()
    })
  }
}

const openTripsPage = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  router.push(resolveTripsEntryPath())
}

const openExplorePage = () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  router.push('/explore')
}

const openNewChatPage = async () => {
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  const created = createNewChatSession({ closeHistorySearch: true })
  const createdChatId = String(created?.id || '').trim()
  if (!createdChatId) return
  await navigateToChatRoute(createdChatId)
}

const enterChatFromPicker = async (chatId) => {
  closeChatPicker()
  workspace.value = readChatWorkspace()
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) {
    await router.push('/chat')
    return
  }
  await navigateToChatRoute(normalizedChatId)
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

const {
  showSaveToTripModal,
  showCreateTripModal,
  createTripRequestInFlight,
  activeTripIdInSaveModal,
  galleryTrips,
  addedTripIdsForPendingCard,
  syncTripsGallery,
  closeSaveToTripModal,
  openSaveToTripModalForPlace,
  openCreateTripFromSave,
  openCreateTripModal,
  closeCreateTripModal,
  toggleTripActionsInSaveModal,
  savePendingPlaceToTrip,
  removePlaceFromTripInSaveModal,
  submitCreateTrip
} = useTripSaveFlow({
  resolveTripCover,
  showToast,
  onTripLimit: ({ tripId }) => {
    openTripLimitModalForTrip(tripId)
  }
})

const getRecommendationPlaceId = (place) => normalizePlaceId(place?.placeId || place?.id || '')

const isRecommendationSaved = (place) => {
  const placeId = getRecommendationPlaceId(place)
  if (!placeId) return false
  const trips = Array.isArray(galleryTrips.value) ? galleryTrips.value : []
  return trips.some((trip) => isPlaceInTripPlanner(trip.id, placeId))
}

const cachePlaceCardImage = (imageUrl) => {
  const normalizedImageUrl = String(imageUrl || '').trim()
  if (!normalizedImageUrl || typeof Image !== 'function') return
  const image = new Image()
  image.decoding = 'async'
  image.src = normalizedImageUrl
}

const shouldShowMessageRecommendationList = (message) => (
  message?.role === 'assistant' &&
  !message?.isStreamingDraft &&
  Array.isArray(message?.recommendationPlaces) &&
  message.recommendationPlaces.length > 0 &&
  !message?.hasInlineRecommendationAnchors
)

const getAddedPlaceIdsForMessage = (message) =>
  (Array.isArray(message?.recommendationPlaces) ? message.recommendationPlaces : [])
    .filter((place) => isRecommendationSaved(place))
    .map((place) => getRecommendationPlaceId(place))
    .filter(Boolean)

const shouldShowMessagePlaceGrid = (message) => {
  return (
    message?.role === 'assistant' &&
    !message?.isStreamingDraft &&
    Array.isArray(message?.recommendationPlaces) &&
    message.recommendationPlaces.length > 0
  )
}

const handleMessagePlaceCardHoverEnter = (place) => {
  const placeId = getRecommendationPlaceId(place)
  const position = toLatLngLiteral(place?.position)
  if (!placeId || !position) return
  dismissInlinePlacePreviewUi()
  setActivePlaceId(placeId)
  enterHoverPreview(position)
}

const handleMessagePlaceCardHoverLeave = (place) => {
  const placeId = getRecommendationPlaceId(place)
  if (!placeId) return
  if (placeId === normalizePlaceId(mapPopupPlaceId.value)) return
  leaveHoverPreview({ restore: true })
}

const handleMessagePlaceCardSelect = (place) => {
  const placeId = getRecommendationPlaceId(place)
  if (!placeId) return
  dismissInlinePlacePreviewUi()
  clearHoverPreview({ restore: false })
  setActivePlaceId(placeId)
  panMapToPlace(placeId, { onlyIfOutsideBounds: true })
  openChatMapPlacePopup(place, {
    source: 'chat-card'
  })
}

const viewTripFromSaveModal = (tripId) => {
  const normalizedTripId = String(tripId || '').trim()
  if (!normalizedTripId) return
  closeSaveToTripModal({ clearPending: true })
  router.push(`/trip/${normalizedTripId}`)
}

const recomputeChatRecommendations = (chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return []

  const chat = findChatByIdInWorkspace(workspace.value, normalizedChatId)
  if (!chat) return []

  const hasInlineRecommendations =
    Array.isArray(chat.messages) &&
    chat.messages.some(
      (item) => item?.role === 'assistant' && Array.isArray(item?.recommendationPlaces) && item.recommendationPlaces.length
    )
  const nextPlaces = hasInlineRecommendations
    ? buildAggregatedRecommendationsFromMessages(chat.messages, { limit: 24 })
    : (Array.isArray(chat.recommendedPlaces) ? chat.recommendedPlaces : [])
  const previousActivePlaceId = normalizePlaceId(chat.activePlaceId || '')
  const hasPreviousActivePlace = nextPlaces.some(
    (item) => normalizePlaceId(item?.placeId || item?.id || '') === previousActivePlaceId
  )
  const nextActivePlaceId = hasPreviousActivePlace
    ? previousActivePlaceId
    : normalizePlaceId(nextPlaces[0]?.placeId || nextPlaces[0]?.id || '')

  workspace.value = updateChatRecommendations(workspace.value, normalizedChatId, {
    recommendedPlaces: nextPlaces,
    activePlaceId: nextActivePlaceId
  })

  return nextPlaces
}

const submitChat = async () => {
  const normalizedInput = normalizeInputText(chatInput.value, 1600)
  if (!normalizedInput || !activeChatId.value || isSubmitting.value) return

  const targetChatId = activeChatId.value
  const targetChatBefore = activeChat.value
  const resolvedAiSettings =
    ensureChatAiSettingsForChat(targetChatId, { notifyFallback: true }) ||
    resolveChatAiSettings(targetChatBefore)
  const requestProvider = String(resolvedAiSettings?.provider || '').trim()
  const requestModel = String(resolvedAiSettings?.model || '').trim()
  const requestWebSearch = Boolean(resolvedAiSettings?.webSearchEnabled)
  const history = buildApiHistoryMessages(targetChatBefore, { limit: 16 })
  const userMessage = buildChatMessage({
    role: 'user',
    text: normalizedInput
  })
  if (!userMessage) return

  workspace.value = appendMessageToChat(workspace.value, targetChatId, userMessage, {
    autoTitle: true
  })
  chatInput.value = ''
  recommendationErrorMessage.value = ''
  isSubmitting.value = true
  submittingChatId.value = targetChatId
  clearChatStreamFlushTimer()
  streamingAssistantDraft.value = {
    ...createEmptyStreamingAssistantDraft(),
    chatId: targetChatId
  }
  clearChatStreamAbortController()
  chatStreamAbortController = new AbortController()
  scrollChatPanelToBottom()

  try {
    const aiResult = await streamChatAssistantTurn({
      message: normalizedInput,
      history,
      limit: MAX_RECOMMENDATIONS,
      provider: requestProvider,
      model: requestModel,
      webSearch: requestWebSearch,
      signal: chatStreamAbortController.signal,
      onStatus: (payload) => {
        const nextPhase =
          typeof payload === 'string'
            ? payload
            : payload?.phase
        setStreamingPhase(targetChatId, nextPhase || '')
      },
      onReplyDelta: (chunk) => {
        appendStreamingReplyDelta(targetChatId, chunk)
      },
      onReplyComplete: () => {
        const didFlush = flushStreamingReplyText(targetChatId)
        if (didFlush && targetChatId === activeChatId.value) {
          scrollChatPanelToBottom()
        }
      },
      onRecommendationItem: (recommendation) => {
        if (String(streamingAssistantDraft.value.chatId || '').trim() !== targetChatId) return

        const normalizedKey = String(recommendation?.query || recommendation?.name || '').trim().toLowerCase()
        const currentItems = Array.isArray(streamingAssistantDraft.value.rawRecommendations)
          ? streamingAssistantDraft.value.rawRecommendations
          : []
        if (!normalizedKey) return
        if (
          currentItems.some(
            (item) => String(item?.query || item?.name || '').trim().toLowerCase() === normalizedKey
          )
        ) {
          return
        }

        streamingAssistantDraft.value = {
          ...streamingAssistantDraft.value,
          rawRecommendations: [...currentItems, recommendation]
        }
      },
      onRecommendationResolved: (resolvedPlace) => {
        if (String(streamingAssistantDraft.value.chatId || '').trim() !== targetChatId) return

        const placeId = normalizePlaceId(resolvedPlace?.placeId || resolvedPlace?.id || '')
        if (!placeId) return

        const currentPlaces = Array.isArray(streamingAssistantDraft.value.resolvedPlaces)
          ? streamingAssistantDraft.value.resolvedPlaces
          : []
        if (
          currentPlaces.some(
            (place) => normalizePlaceId(place?.placeId || place?.id || '') === placeId
          )
        ) {
          return
        }

        streamingAssistantDraft.value = {
          ...streamingAssistantDraft.value,
          resolvedPlaces: [...currentPlaces, resolvedPlace]
        }

        if (targetChatId === activeChatId.value) {
          scrollChatPanelToBottom()
        }
      }
    })
    const isTravelIntent = aiResult.intent === 'travel'
    const nextPlaces = isTravelIntent && Array.isArray(aiResult.places) ? aiResult.places : []

    const nextProvider = String(aiResult?.provider || requestProvider || '').trim()
    const nextModel = String(aiResult?.model || requestModel || '').trim()
    if (nextProvider || nextModel) {
      const nextProviderConfig = getProviderById(nextProvider) || getProviderById(requestProvider)
      const webSearchStillSupported = isProviderModelWebSearchSupported(
        nextProviderConfig,
        nextModel || requestModel
      )
      persistChatAiSettings(targetChatId, {
        aiProvider: nextProvider,
        aiModel: nextModel,
        webSearchEnabled: requestWebSearch && webSearchStillSupported
      })
    }

    const assistantMessage = buildChatMessage({
      role: 'assistant',
      text: aiResult.reply || streamingAssistantDraft.value.rawText || streamingAssistantDraft.value.text,
      recommendationPlaces: nextPlaces,
      citations: aiResult.citations,
      sources: aiResult.sources
    })
    if (assistantMessage) {
      workspace.value = appendMessageToChat(workspace.value, targetChatId, assistantMessage, {
        autoTitle: false
      })
    }

    const aggregatedPlaces = recomputeChatRecommendations(targetChatId)
    resetStreamingAssistantState()
    if (targetChatId === activeChatId.value) {
      fitMapAfterMarkerSync = isTravelIntent && nextPlaces.length > 0 && aggregatedPlaces.length > 0
    }

    if (targetChatId === activeChatId.value) {
      scrollChatPanelToBottom()
    }
  } catch (error) {
    if (error?.name === 'AbortError') {
      resetStreamingAssistantState()
      return
    }

    resetStreamingAssistantState()
    recommendationErrorMessage.value = String(error?.message || 'Assistant request failed')
    recomputeChatRecommendations(targetChatId)
  } finally {
    chatStreamAbortController = null
    isSubmitting.value = false
    submittingChatId.value = ''
  }
}

const onChatInputKeydown = (event) => {
  if (event.key !== 'Enter' || event.shiftKey) return
  event.preventDefault()
  void submitChat()
}

const handlePointerDown = (event) => {
  if (!(event.target instanceof Element)) return
  if (
    titleMenuOpen.value &&
    !event.target.closest('.chat-title-wrap') &&
    !event.target.closest('.mobile-chat-title-wrap')
  ) {
    closeTitleMenu()
  }
  if (composerMenuOpen.value && !event.target.closest('.composer-menu-anchor')) {
    closeComposerMenu()
  }
  if (
    inlinePreviewPlaceId.value &&
    !event.target.closest('.inline-place-anchor') &&
    !event.target.closest('.chat-inline-preview-shell')
  ) {
    closeInlinePlacePreview({ restoreMap: true })
  }
}

const handleWindowKeydown = (event) => {
  if (event.key !== 'Escape') return
  if (titleMenuOpen.value) {
    closeTitleMenu()
  }
  if (composerMenuOpen.value) {
    closeComposerMenu()
  }
  if (inlinePreviewPlaceId.value) {
    closeInlinePlacePreview({ restoreMap: true })
  }
}

const ensureCanonicalChatRoute = async () => {
  if (routeSyncInFlight) return
  routeSyncInFlight = true
  try {
    const hasNewChatQuery = Boolean(String(route.query.new || '').trim())
    if (hasNewChatQuery) {
      const created = createNewChatSession({ closeHistorySearch: true })
      const createdChatId = String(created?.id || activeChatId.value || '').trim()
      if (createdChatId) {
        await navigateToChatRoute(createdChatId, { replace: true })
      } else {
        await router.replace('/chat')
      }
      return
    }

    const routeChatId = normalizeRouteChatId()
    const routeChat = findChatByIdInWorkspace(workspace.value, routeChatId)
    if (routeChat) {
      applyChatSelection(routeChat.id)
      await navigateToChatRoute(routeChat.id, { replace: true })
      return
    }

    const fallbackChatId = String(activeChatId.value || chats.value[0]?.id || '').trim()
    if (fallbackChatId) {
      applyChatSelection(fallbackChatId)
      await navigateToChatRoute(fallbackChatId, { replace: true })
      return
    }

    const created = createNewChatSession({ closeHistorySearch: true })
    const createdChatId = String(created?.id || '').trim()
    if (!createdChatId) return
    await navigateToChatRoute(createdChatId, { replace: true })
  } finally {
    routeSyncInFlight = false
  }
}

watch(
  () => [route.params.chatId, route.query.new],
  () => {
    void ensureCanonicalChatRoute()
  },
  { immediate: true }
)

watch(workspace, () => {
  schedulePersistChatWorkspace()
}, { deep: true })

watch(
  () => [activeChatId.value, aiProvidersLoaded.value, aiDefaultProvider.value, aiDefaultModel.value],
  ([chatId, providersLoaded]) => {
    if (!chatId || !providersLoaded) return
    ensureChatAiSettingsForChat(chatId, { notifyFallback: true })
  },
  { immediate: true }
)

watch(chatInput, () => {
  nextTick(() => {
    resizeChatInput()
  })
})

watch(isMobileViewport, (isMobile) => {
  if (!isMobile) {
    mobileChatView.value = 'chat'
    mobileSheetTop.value = null
    return
  }

  mobileChatView.value = 'chat'
  nextTick(() => {
    syncMobileNavHeight()
  })
})

watch(
  () => [isMobileNavVisible.value, mobileChatView.value],
  () => {
    nextTick(() => {
      syncMobileNavHeight()
    })
  }
)

watch(
  activeChatId,
  (nextId, previousId) => {
    closeInlinePlacePreview({ restoreMap: false })
    if (previousId) {
      persistActiveChatScroll(previousId)
    }

    recommendationErrorMessage.value = ''
    closeTitleMenu()
    closeComposerMenu()
    if (nextId) {
      recomputeChatRecommendations(nextId)
      if (aiProvidersLoaded.value) {
        ensureChatAiSettingsForChat(nextId, { notifyFallback: true })
      }
    }

    nextTick(() => {
      scrollChatPanelToBottom()
      syncRecommendationMarkers()
      if (fitMapAfterMarkerSync && nextId) {
        fitMapToRecommendedPlaces()
        fitMapAfterMarkerSync = false
      }
    })
  },
  { immediate: true }
)

watch(displayRecommendedPlaces, (nextPlaces) => {
  const liveIds = new Set(
    (Array.isArray(nextPlaces) ? nextPlaces : [])
      .map((item) => normalizePlaceId(item?.placeId || item?.id || ''))
      .filter(Boolean)
  )

  if (inlinePreviewPlaceId.value && !liveIds.has(normalizePlaceId(inlinePreviewPlaceId.value))) {
    closeInlinePlacePreview({ restoreMap: false })
  }

  if (mapPopupPlaceId.value && !liveIds.has(normalizePlaceId(mapPopupPlaceId.value))) {
    closeChatMapPlacePopup()
  }

  syncRecommendationMarkers()
  if (fitMapAfterMarkerSync && mapReady.value && liveIds.size) {
    fitMapToRecommendedPlaces()
    fitMapAfterMarkerSync = false
  }
}, { deep: true })

watch(activePlaceId, () => {
  applyAllMarkerStates()
})

onMounted(() => {
  startMobileViewport()
  startMobileNavInset()
  syncTripsGallery()
  window.addEventListener('pointerdown', handlePointerDown)
  window.addEventListener('keydown', handleWindowKeydown)
  nextTick(() => {
    syncMobileNavHeight()
    scrollChatPanelToBottom()
    focusChatInput()
    resizeChatInput()
  })
  void ensureAiProviderCatalogLoaded()
  void initializeMap()
})

onBeforeUnmount(() => {
  clearChatStreamAbortController()
  clearInlinePreviewCloseTimer()
  clearMapPopupAnchorSyncFrames()
  if (chatPickerOpen.value) {
    closeChatPicker()
  }
  window.removeEventListener('pointerdown', handlePointerDown)
  window.removeEventListener('keydown', handleWindowKeydown)
  stopMobileNavInset()
  stopMobileViewport()
  clearToastTimer()
  clearChatStatePersistTimer()
  clearChatWaitingMessageTimer()
  clearRestoreScrollFrames()
  persistActiveChatScroll()
  persistChatWorkspaceNow()
  removeMapIdleListener()
  removeManualCancelListeners()
  closeInlinePlacePreview({ restoreMap: false })
  closeChatMapPlacePopup()
  clearHoverPreview({ restore: false })
  clearCurrentLocationMarkerBridge()
  clearRecommendationMarkers()
  mapReady.value = false
  fitMapAfterMarkerSync = false
})
</script>

<template>
  <gmpx-api-loader ref="apiLoaderEl" solution-channel="GMP_QB_addressselection_v4_cABC">
  </gmpx-api-loader>

  <RoutePlannerShellLayout
    :shell-class="shellClass"
    :shell-style="shellStyle"
  >
    <template v-if="!isMobileViewport">
      <aside class="rail-column">
        <LeftDock
          :dock-expanded="dockExpanded"
          :defer-expanded-extras="true"
          :expanded-extras-delay-ms="220"
          @toggle-dock="handleDockToggle"
          @open-chat="openChatPage"
          @new-chat="openNewChatPage"
          @open-trips="openTripsPage"
          @open-explore="openExplorePage"
        />
      </aside>

      <section class="main-column">
        <div class="main-body">
          <div class="content-row" :class="{ 'panel-collapsed': panelCollapsed }">
            <section class="chat-panel-host">
              <ChatConversationPanel
                ref="conversationPanelEl"
                v-model:chat-input="chatInput"
                :title="activeChatTitle"
                :rendered-messages="renderedMessages"
                :is-submitting="isSubmitting"
                :submitting-chat-id="submittingChatId"
                :active-chat-id="activeChatId"
                :recommendation-error-message="recommendationErrorMessage"
                :active-place-id="activePlaceId"
                :is-chat-input-multiline="isChatInputMultiline"
                :can-send-message="canSendMessage"
                :title-menu-open="titleMenuOpen"
                :composer-menu-open="composerMenuOpen"
                :composer-menu-view="composerMenuView"
                :active-chat-model-label="activeChatModelLabel"
                :active-chat-model-tooltip-label="activeChatModelTooltipLabel"
                :active-chat-web-search-tooltip-label="activeChatWebSearchTooltipLabel"
                :active-chat-web-search-enabled="activeChatWebSearchEnabled"
                :active-model-web-search-supported="activeModelWebSearchSupported"
                :active-chat-web-search-status-label="activeChatWebSearchStatusLabel"
                :active-streaming-phase="activeStreamingPhase"
                :active-chat-web-search-disabled-title="activeChatWebSearchDisabledTitle"
                :ai-providers-loading="aiProvidersLoading"
                :has-ai-provider-catalog="hasAiProviderCatalog"
                :ai-providers-error="aiProvidersError"
                :ai-providers="aiProviders"
                :should-show-message-recommendation-list="shouldShowMessageRecommendationList"
                :should-show-message-place-grid="shouldShowMessagePlaceGrid"
                :get-recommendation-place-id="getRecommendationPlaceId"
                :get-added-place-ids-for-message="getAddedPlaceIdsForMessage"
                :is-model-selected="isModelSelected"
                @open-chat-picker="openChatPage"
                @toggle-title-menu="toggleTitleMenu"
                @open-rename="openRenameModal(activeChatId)"
                @open-delete="openDeleteConfirm(activeChatId)"
                @open-create-trip="openCreateTripModal"
                @new-chat="openNewChatPage"
                @submit-chat="submitChat"
                @chat-input="handleChatInput"
                @chat-input-keydown="onChatInputKeydown"
                @chat-panel-scroll="onChatPanelScroll"
                @toggle-composer-menu="toggleComposerMenu"
                @show-composer-root-menu="openComposerRootMenu"
                @open-composer-model-menu="openComposerModelMenu"
                @toggle-web-search="toggleActiveChatWebSearch"
                @select-model="selectModelForActiveChat"
                @inline-place-mouseenter="handleInlinePlaceAnchorMouseenter"
                @inline-place-mouseleave="handleInlinePlaceAnchorMouseleave"
                @inline-place-focus="handleInlinePlaceAnchorFocus"
                @inline-place-blur="handleInlinePlaceAnchorBlur"
                @inline-place-click="handleInlinePlaceAnchorClick"
                @message-place-card-select="handleMessagePlaceCardSelect"
                @message-place-card-hover-enter="handleMessagePlaceCardHoverEnter"
                @message-place-card-hover-leave="handleMessagePlaceCardHoverLeave"
                @message-place-card-add="openSaveToTripModalForPlace"
                @cache-place-image="cachePlaceCardImage"
              />
            </section>

            <ChatInlinePlacePreview
              :open="Boolean(inlinePreviewPlace)"
              :place="inlinePreviewPlace"
              :anchor-el="inlinePreviewAnchorEl"
              :is-saved="isRecommendationSaved(inlinePreviewPlace || {})"
              @popover-enter="handleInlinePreviewEnter"
              @popover-leave="handleInlinePreviewLeave"
              @save="openSaveToTripModalForPlace"
            />

            <MapPlacePopup
              :open="Boolean(mapPopupPlace)"
              :place="mapPopupPlace"
              :anchor-el="mapPopupAnchorEl"
              :is-saved="isRecommendationSaved(mapPopupPlace || {})"
              :reposition-key="mapPopupRepositionKey"
              @close="closeChatMapPlacePopup"
              @save="openSaveToTripModalForPlace"
            />

            <section class="map-panel">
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
                  <button
                    type="button"
                    class="map-chat-toggle-btn"
                    :aria-label="panelCollapsed ? 'Show chat panel' : 'Hide chat panel'"
                    :title="panelCollapsed ? 'Show chat panel' : 'Hide chat panel'"
                    @click="toggleMapPanel"
                  >
                    <svg
                      v-if="panelCollapsed"
                      class="map-chat-toggle-glyph"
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
                      class="map-chat-toggle-glyph"
                      viewBox="0 0 24 24"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path d="M20 12H10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
                      <path d="m14 8-4 4 4 4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
                      <path d="M6 5v14" stroke="#000000" stroke-width="2.2" stroke-linecap="round" />
                    </svg>
                  </button>
                </template>
              </MapViewport>
            </section>
          </div>
        </div>
      </section>
    </template>

    <template v-else>
      <section class="mobile-map-column">
        <MapPlacePopup
          :open="Boolean(mapPopupPlace)"
          :place="mapPopupPlace"
          :anchor-el="mapPopupAnchorEl"
          :centered="shouldCenterMobilePlacePopup"
          :is-saved="isRecommendationSaved(mapPopupPlace || {})"
          :reposition-key="mapPopupRepositionKey"
          @close="closeChatMapPlacePopup"
          @save="openSaveToTripModalForPlace"
        />

        <div class="mobile-map-viewport-layer">
          <MapViewport
            ref="mapViewportEl"
            :is-live-location-tracking="false"
            :is-live-location-pending="isLiveLocationPending"
            :location-control-title="locationControlTitle"
            :show-controls="mobileChatView === 'map'"
            :controls-style="mobileMapControlsStyle"
            @toggle-live-location="locateCurrentLocation"
            @zoom-in="zoomInMap"
            @zoom-out="zoomOutMap"
          />
        </div>

        <ChatConversationPanel
          ref="conversationPanelEl"
          v-model:chat-input="chatInput"
          mobile
          :mobile-bottom-inset="mobileBottomInset"
          :mobile-nav-visible="isMobileNavVisible"
          :mobile-view="mobileChatView"
          :title="activeChatTitle"
          :rendered-messages="renderedMessages"
          :is-submitting="isSubmitting"
          :submitting-chat-id="submittingChatId"
          :active-chat-id="activeChatId"
          :recommendation-error-message="recommendationErrorMessage"
          :active-place-id="activePlaceId"
          :is-chat-input-multiline="isChatInputMultiline"
          :can-send-message="canSendMessage"
          :title-menu-open="titleMenuOpen"
          :composer-menu-open="composerMenuOpen"
          :composer-menu-view="composerMenuView"
          :active-chat-model-label="activeChatModelLabel"
          :active-chat-model-tooltip-label="activeChatModelTooltipLabel"
          :active-chat-web-search-tooltip-label="activeChatWebSearchTooltipLabel"
          :active-chat-web-search-enabled="activeChatWebSearchEnabled"
          :active-model-web-search-supported="activeModelWebSearchSupported"
          :active-chat-web-search-status-label="activeChatWebSearchStatusLabel"
          :active-streaming-phase="activeStreamingPhase"
          :active-chat-web-search-disabled-title="activeChatWebSearchDisabledTitle"
          :ai-providers-loading="aiProvidersLoading"
          :has-ai-provider-catalog="hasAiProviderCatalog"
          :ai-providers-error="aiProvidersError"
          :ai-providers="aiProviders"
          :should-show-message-recommendation-list="shouldShowMessageRecommendationList"
          :should-show-message-place-grid="shouldShowMessagePlaceGrid"
          :get-recommendation-place-id="getRecommendationPlaceId"
          :get-added-place-ids-for-message="getAddedPlaceIdsForMessage"
          :is-model-selected="isModelSelected"
          @open-chat-picker="openChatPage"
          @toggle-title-menu="toggleTitleMenu"
          @open-rename="openRenameModal(activeChatId)"
          @open-delete="openDeleteConfirm(activeChatId)"
          @open-create-trip="openCreateTripModal"
          @new-chat="openNewChatPage"
          @submit-chat="submitChat"
          @chat-input="handleChatInput"
          @chat-input-keydown="onChatInputKeydown"
          @chat-panel-scroll="onChatPanelScroll"
          @toggle-composer-menu="toggleComposerMenu"
          @show-composer-root-menu="openComposerRootMenu"
          @open-composer-model-menu="openComposerModelMenu"
          @toggle-web-search="toggleActiveChatWebSearch"
          @select-model="selectModelForActiveChat"
          @inline-place-mouseenter="handleInlinePlaceAnchorMouseenter"
          @inline-place-mouseleave="handleInlinePlaceAnchorMouseleave"
          @inline-place-focus="handleInlinePlaceAnchorFocus"
          @inline-place-blur="handleInlinePlaceAnchorBlur"
          @inline-place-click="handleInlinePlaceAnchorClick"
          @message-place-card-select="handleMessagePlaceCardSelect"
          @message-place-card-hover-enter="handleMessagePlaceCardHoverEnter"
          @message-place-card-hover-leave="handleMessagePlaceCardHoverLeave"
          @message-place-card-add="openSaveToTripModalForPlace"
          @cache-place-image="cachePlaceCardImage"
          @show-map="openMobileMapView"
          @return-to-chat="returnToMobileChatView"
          @mobile-sheet-top-change="handleMobileSheetTopChange"
        />

        <div
          ref="mobileNavLayerEl"
          class="mobile-nav-layer"
          :class="{ 'is-hidden': !isMobileNavVisible }"
        >
          <ExploreMobileNav
            :active-item="mobileNavActiveItem"
            @open-chat="openChatPage"
            @open-trips="openTripsPage"
            @open-explore="openExplorePage"
          />
        </div>
      </section>
    </template>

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

    <CreateTripModal :open="showCreateTripModal" @close="closeCreateTripModal" @submit="submitCreateTrip" />

    <transition name="chat-modal-fade">
      <div v-if="showTripLimitModal" class="chat-modal-overlay" @click.self="closeTripLimitModal">
        <section class="chat-modal-card" role="dialog" aria-modal="true" aria-label="Trip limit reached">
          <h3>Trip limit reached</h3>
          <p class="chat-modal-copy">{{ tripLimitMessage }}</p>
          <div class="chat-modal-actions">
            <button type="button" class="modal-btn primary" @click="closeTripLimitModal">OK</button>
          </div>
        </section>
      </div>
    </transition>

    <transition name="chat-modal-fade">
      <div v-if="renameModalOpen" class="chat-modal-overlay" @click.self="closeRenameModal">
        <section class="chat-modal-card" role="dialog" aria-modal="true" aria-label="Rename chat">
          <h3>Rename chat</h3>
          <input
            v-model="renameValue"
            type="text"
            class="rename-modal-input"
            maxlength="120"
            placeholder="Chat title"
            @keydown.enter.prevent="submitRenameChat"
          />
          <div class="chat-modal-actions">
            <button type="button" class="modal-btn subtle" @click="closeRenameModal">Cancel</button>
            <button type="button" class="modal-btn primary" @click="submitRenameChat">Save</button>
          </div>
        </section>
      </div>
    </transition>

    <transition name="chat-modal-fade">
      <div v-if="deleteConfirmOpen" class="chat-modal-overlay" @click.self="closeDeleteConfirm">
        <section class="chat-modal-card" role="dialog" aria-modal="true" aria-label="Delete chat">
          <h3>Delete chat</h3>
          <p class="chat-modal-copy">This chat will be removed permanently from local history.</p>
          <div class="chat-modal-actions">
            <button type="button" class="modal-btn subtle" @click="closeDeleteConfirm">Cancel</button>
            <button type="button" class="modal-btn danger" @click="confirmDeleteChat">Delete</button>
          </div>
        </section>
      </div>
    </transition>

    <div v-if="toastMessage" class="chat-toast" role="status" aria-live="polite">{{ toastMessage }}</div>
  </RoutePlannerShellLayout>
</template>

<style scoped>
.chat-workspace {
  --map-width: 100vw;
  --map-height: 100vh;
  --dock-expanded-width: 256px;
  --dock-collapsed-width: 72px;
  --dock-width: var(--dock-expanded-width);
  width: var(--map-width);
  height: var(--map-height);
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-columns: var(--dock-width) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  align-items: stretch;
  background: #f4f6f9;
  overflow: hidden;
  transition: grid-template-columns 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.chat-workspace.dock-collapsed {
  --dock-width: var(--dock-collapsed-width);
}

.rail-column {
  min-width: 0;
  min-height: 0;
  height: 100%;
  position: relative;
  z-index: 24;
  background: #ffffff;
  border-right: 1px solid #e5e7eb;
  overflow: hidden;
}

.rail-column :deep(.dock-shell) {
  min-height: 0;
  height: 100%;
}

.main-column {
  position: relative;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  overflow: hidden;
}

.main-body {
  position: relative;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.chat-global-topbar {
  height: 50px;
  min-height: 50px;
  border-bottom: 1px solid #e5e7eb;
  background: #ffffff;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  gap: 8px;
}

.chat-title-wrap {
  position: relative;
  min-width: 0;
}

.chat-title-btn {
  max-width: min(460px, 44vw);
  height: 34px;
  border: 0;
  border-radius: 999px;
  background: #eef0f4;
  color: #111827;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 14px;
  cursor: pointer;
}

.chat-title-text {
  font-size: clamp(18px, 1.6vw, 24px);
  font-weight: 650;
  letter-spacing: -0.02em;
  line-height: 1.1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chat-title-chevron {
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.chat-title-chevron svg {
  width: 14px;
  height: 10px;
  display: block;
}

.chat-title-chevron path {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.chat-title-menu {
  position: absolute;
  top: calc(100% + 10px);
  left: 0;
  width: 230px;
  border-radius: 14px;
  border: 1px solid #e5e7eb;
  background: #ffffff;
  box-shadow: 0 14px 28px rgba(17, 24, 39, 0.2);
  overflow: hidden;
  z-index: 40;
}

.menu-item {
  width: 100%;
  height: 52px;
  border: 0;
  background: #ffffff;
  text-align: left;
  padding: 0 16px;
  font-size: 17px;
  color: #111827;
  cursor: pointer;
}

.menu-item + .menu-item {
  border-top: 1px solid #eef1f4;
}

.menu-item:hover {
  background: #f3f4f6;
}

.menu-item.danger {
  color: #e03131;
}

.create-trip-btn {
  height: 40px;
  border: 0;
  border-radius: 999px;
  background: #090a0b;
  color: #fff;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 16px;
  cursor: pointer;
  font-size: 16px;
  font-weight: 600;
  white-space: nowrap;
}

.create-trip-btn span:first-child {
  font-size: 18px;
  line-height: 1;
}

.content-row {
  --chat-column-size: 50%;
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: grid;
  align-items: stretch;
  grid-template-columns: minmax(0, var(--chat-column-size)) minmax(0, 1fr);
  overflow: hidden;
  transition: grid-template-columns 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.content-row.panel-collapsed {
  --chat-column-size: 0px;
}

.chat-panel-host {
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  opacity: 1;
  transition: opacity 0.2s ease;
}

.content-row.panel-collapsed .chat-panel-host {
  opacity: 0;
  pointer-events: none;
}

.chat-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.chat-empty-state {
  margin: auto 0;
  border: 1px solid #dce2ea;
  background: #ffffff;
  border-radius: 16px;
  padding: 20px;
}

.chat-empty-state h2 {
  margin: 0 0 8px;
  font-size: 24px;
  color: #111827;
}

.chat-empty-state p {
  margin: 0;
  color: #475569;
  font-size: 14px;
  line-height: 1.5;
}

.message-list {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.message-item {
  display: flex;
  width: 100%;
}

.message-body {
  width: min(100%, 1120px);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.message-item.role-user {
  justify-content: flex-end;
}

.message-item.role-assistant {
  justify-content: flex-start;
}

.message-item.role-user .message-body {
  align-items: flex-end;
  text-align: right;
}

.message-item.role-assistant .message-body {
  align-items: flex-start;
  text-align: left;
}

.message-meta {
  color: #6b7280;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.message-content {
  color: #111827;
  font-size: 17px;
  line-height: 1.8;
  width: min(100%, 1120px);
}

.message-place-grid {
  width: min(100%, 1120px);
  margin-top: 18px;
  padding-inline: 6px;
}

.message-recommendation-list {
  width: min(100%, 820px);
  margin: 12px 0 0;
  padding-left: 24px;
  list-style: disc;
}

.message-recommendation-item {
  margin: 0 0 14px;
  padding-left: 6px;
  color: #111827;
}

.message-recommendation-item.is-active {
  color: #020617;
}

.message-recommendation-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.message-recommendation-line {
  margin: 0;
  font-size: 17px;
  line-height: 1.75;
}

.message-recommendation-title {
  display: inline;
  border: 0;
  padding: 0;
  margin: 0;
  background: transparent;
  color: #0f172a;
  font: inherit;
  font-weight: 800;
  line-height: inherit;
  text-align: left;
  cursor: pointer;
  text-decoration: none;
  box-shadow: inset 0 -0.22em 0 rgba(15, 23, 42, 0.08);
  transition: color 120ms ease, box-shadow 120ms ease, background-color 120ms ease;
}

.message-recommendation-title:hover,
.message-recommendation-title:focus-visible {
  background: rgba(15, 23, 42, 0.06);
  box-shadow: inset 0 -0.28em 0 rgba(15, 23, 42, 0.16);
}

.message-recommendation-title:focus-visible {
  outline: 2px solid rgba(15, 23, 42, 0.22);
  outline-offset: 2px;
  border-radius: 8px;
}

.message-recommendation-reason {
  margin-left: 8px;
}

.message-line {
  margin: 0;
  max-width: min(100%, 1120px);
  white-space: normal;
  word-break: break-word;
}

.message-line + .message-line {
  margin-top: 10px;
}

.message-line.is-empty {
  min-height: 18px;
}

.message-line-spacer {
  display: inline-block;
  min-height: 18px;
}

.chat-error-row {
  border-radius: 12px;
  border: 1px solid #fecaca;
  background: #fff7f7;
  color: #7f1d1d;
  font-size: 12px;
  padding: 8px 10px;
}

.chat-input-bar {
  border-top: 1px solid #e5e7eb;
  background: #ffffff;
  padding: 10px 12px 12px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.chat-input-shell {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  border: 1.5px solid #1f2937;
  border-radius: 22px;
  background: #ffffff;
  padding: 10px 12px 10px 14px;
  min-height: 94px;
  box-sizing: border-box;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.08);
  transition: border-color 140ms ease, box-shadow 140ms ease;
}

.chat-input-shell.is-multiline {
  min-height: 110px;
}

.chat-input-shell:focus-within {
  border-color: #111827;
  box-shadow:
    0 2px 10px rgba(15, 23, 42, 0.1),
    0 0 0 2px rgba(17, 24, 39, 0.12);
}

.chat-input-main {
  width: 100%;
  display: block;
}

.chat-input {
  width: 100%;
  min-height: 30px;
  height: 30px;
  max-height: 156px;
  resize: none;
  border: 0;
  border-radius: 0;
  padding: 2px 0 0;
  font-size: 16px;
  font-family: inherit;
  color: #0f172a;
  background: transparent;
  line-height: 30px;
  overflow-y: hidden;
}

.chat-input::placeholder {
  color: #6b7280;
}

.chat-input:focus {
  outline: none;
}

.chat-input-controls {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.chat-input-controls-left {
  min-width: 0;
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  overflow: visible;
}

.composer-menu-anchor {
  position: relative;
  flex: 0 0 auto;
}

.composer-plus-btn {
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 50%;
  background: #f1f3f6;
  color: #111827;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 30px;
  line-height: 1;
  padding: 0;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}

.composer-plus-btn:hover,
.composer-plus-btn:focus-visible {
  background: #e5e7eb;
}

.composer-plus-btn:focus-visible {
  outline: 2px solid rgba(17, 24, 39, 0.28);
  outline-offset: 2px;
}

.composer-menu-popover {
  position: absolute;
  left: 0;
  bottom: calc(100% + 10px);
  z-index: 40;
  width: min(340px, calc(100vw - 48px));
  min-width: 250px;
  max-height: min(420px, 58vh);
  border: 1px solid #d1d5db;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.2);
  padding: 8px;
  overflow: hidden;
}

.composer-menu-item {
  width: 100%;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: #111827;
  min-height: 42px;
  padding: 10px 12px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  column-gap: 10px;
  text-align: left;
  font-size: 15px;
  cursor: pointer;
}

.composer-menu-item:hover,
.composer-menu-item:focus-visible {
  background: #f3f4f6;
}

.composer-menu-item.is-disabled,
.composer-menu-item:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  background: transparent;
}

.composer-menu-item.is-disabled:hover,
.composer-menu-item.is-disabled:focus-visible,
.composer-menu-item:disabled:hover,
.composer-menu-item:disabled:focus-visible {
  background: transparent;
}

.composer-menu-item-meta {
  color: #6b7280;
  font-size: 14px;
}

.composer-menu-item-meta.is-active {
  color: #1d4ed8;
}

.composer-menu-chevron {
  color: #6b7280;
  font-size: 18px;
  line-height: 1;
}

.composer-menu-back {
  width: 100%;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: #111827;
  min-height: 40px;
  padding: 8px 10px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  cursor: pointer;
}

.composer-menu-back:hover,
.composer-menu-back:focus-visible {
  background: #f3f4f6;
}

.composer-model-groups {
  margin-top: 6px;
  max-height: min(320px, 44vh);
  overflow: auto;
  padding-right: 2px;
}

.composer-model-group + .composer-model-group {
  margin-top: 10px;
}

.composer-model-group h4 {
  margin: 0 0 6px;
  padding: 0 8px;
  color: #6b7280;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.composer-model-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.composer-model-item {
  width: 100%;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: #111827;
  min-height: 38px;
  padding: 8px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  text-align: left;
  font-size: 14px;
  cursor: pointer;
}

.composer-model-item:hover,
.composer-model-item:focus-visible {
  background: #f3f4f6;
}

.composer-model-item.is-selected {
  background: #edf2ff;
  color: #1d4ed8;
  font-weight: 600;
}

.composer-model-check {
  font-size: 14px;
  line-height: 1;
}

.composer-model-empty {
  margin: 0;
  padding: 8px 10px;
  color: #6b7280;
  font-size: 13px;
}

.chat-status-pill {
  border: 0;
  border-radius: 999px;
  background: #f3f4f6;
  color: #111827;
  min-height: 30px;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: min(52vw, 230px);
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

.chat-status-pill:hover,
.chat-status-pill:focus-visible {
  background: #e5e7eb;
}

.chat-status-pill.is-enabled {
  background: #e8f1ff;
  color: #1d4ed8;
}

.chat-status-pill.is-disabled,
.chat-status-pill:disabled {
  background: #eceff3;
  color: #9ca3af;
  cursor: not-allowed;
}

.chat-status-pill.is-disabled:hover,
.chat-status-pill.is-disabled:focus-visible,
.chat-status-pill:disabled:hover,
.chat-status-pill:disabled:focus-visible {
  background: #eceff3;
}

.chat-status-pill .status-label {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.chat-status-pill .status-value {
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.send-btn {
  width: 38px;
  height: 38px;
  flex: 0 0 38px;
  align-self: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: #9ca3af;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 140ms ease, color 140ms ease;
}

.chat-input-shell.is-multiline .send-btn {
  align-self: center;
}

.send-btn.is-ready {
  color: #111827;
}

.send-btn:hover:not(:disabled),
.send-btn:focus-visible:not(:disabled) {
  background: #eceff3;
  color: #111827;
}

.send-btn svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.send-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.chat-input-note {
  margin: 0;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: #6b7280;
  font-size: 12.5px;
  line-height: 1.3;
  text-align: center;
  white-space: normal;
  overflow-wrap: anywhere;
}

.chat-input-note-icon {
  width: 16px;
  height: 16px;
  border: 1px solid #9ca3af;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}

.composer-menu-fade-enter-active,
.composer-menu-fade-leave-active {
  transition: opacity 120ms ease, transform 120ms ease;
}

.composer-menu-fade-enter-from,
.composer-menu-fade-leave-to {
  opacity: 0;
  transform: translateY(5px);
}

.map-panel {
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #ffffff;
  overflow: hidden;
}

.map-chat-toggle-btn {
  position: absolute;
  top: 12px;
  left: 12px;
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
  z-index: 6;
}

.map-chat-toggle-btn:hover {
  background: #ffffff;
}

.map-chat-toggle-btn:active {
  transform: scale(0.96);
}

.map-chat-toggle-btn:focus-visible {
  outline: 2px solid #111827;
  outline-offset: 2px;
}

.map-chat-toggle-glyph {
  width: 20px;
  height: 20px;
  display: block;
}

.mobile-map-column {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #eef2f7;
}

.mobile-map-viewport-layer {
  flex: 1;
  min-height: 0;
  display: flex;
}

.mobile-map-viewport-layer :deep(.map-frame) {
  flex: 1;
  min-height: 0;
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

.chat-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 220;
  background: rgba(15, 23, 42, 0.36);
  display: grid;
  place-items: center;
  padding: 14px;
}

.chat-modal-card {
  width: min(420px, calc(100vw - 28px));
  border-radius: 14px;
  background: #ffffff;
  box-shadow: 0 22px 48px rgba(15, 23, 42, 0.26);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.chat-modal-card h3 {
  margin: 0;
  font-size: 22px;
  color: #111827;
}

.chat-modal-copy {
  margin: 0;
  font-size: 14px;
  color: #374151;
}

.rename-modal-input {
  height: 44px;
  border: 1px solid #d1d5db;
  border-radius: 10px;
  font-size: 16px;
  color: #111827;
  padding: 0 12px;
}

.rename-modal-input:focus {
  outline: 2px solid #bfdbfe;
  border-color: #93c5fd;
}

.chat-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.modal-btn {
  height: 38px;
  border-radius: 999px;
  border: 0;
  font-size: 14px;
  font-weight: 600;
  padding: 0 14px;
  cursor: pointer;
}

.modal-btn.subtle {
  background: #e5e7eb;
  color: #111827;
}

.modal-btn.primary {
  background: #111827;
  color: #ffffff;
}

.modal-btn.danger {
  background: #e03131;
  color: #ffffff;
}

.chat-modal-fade-enter-active,
.chat-modal-fade-leave-active {
  transition: opacity 150ms ease;
}

.chat-modal-fade-enter-from,
.chat-modal-fade-leave-to {
  opacity: 0;
}

.chat-toast {
  position: fixed;
  left: 50%;
  bottom: 20px;
  transform: translateX(-50%);
  z-index: 240;
  background: rgba(17, 24, 39, 0.94);
  color: #ffffff;
  border-radius: 999px;
  padding: 9px 14px;
  font-size: 13px;
  line-height: 1;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.24);
  pointer-events: none;
}

:global(.chat-place-marker) {
  position: relative;
  width: 18px;
  height: 18px;
  cursor: pointer;
}

:global(.chat-place-marker-dot) {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ffffff;
  border: 2px solid #0f172a;
  box-shadow: 0 0 0 4px rgba(15, 23, 42, 0.14);
  color: #0f172a;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  position: absolute;
  left: 0;
  top: 0;
}

:global(.chat-place-marker-anchor) {
  position: absolute;
  left: 9px;
  top: 9px;
  width: 2px;
  height: 2px;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

:global(.chat-place-marker-label) {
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
}

:global(.chat-place-marker.is-active .chat-place-marker-dot) {
  background: #0f172a;
  color: #ffffff;
  border-color: #ffffff;
  box-shadow: 0 0 0 4px rgba(15, 23, 42, 0.3);
}

:global(.chat-place-marker.is-active .chat-place-marker-label) {
  background: rgba(15, 23, 42, 0.95);
  color: #ffffff;
  border-color: rgba(255, 255, 255, 0.62);
}

:global(.chat-current-location-marker) {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #1a73e8;
  border: 2px solid #ffffff;
  box-shadow: 0 0 0 6px rgba(26, 115, 232, 0.2);
}

@media (max-width: 1320px) {
  .chat-workspace {
    --dock-expanded-width: 232px;
    --dock-collapsed-width: 64px;
  }
}

@media (max-width: 980px) {
  .chat-workspace {
    --dock-expanded-width: 204px;
    --dock-collapsed-width: 58px;
    position: relative;
  }

  .content-row {
    grid-template-columns: minmax(0, 1fr);
    position: relative;
  }

  .chat-panel-host {
    position: absolute;
    top: 0;
    left: 0;
    bottom: 0;
    width: min(420px, 92%);
    z-index: 10;
    box-shadow: 8px 0 20px rgba(0, 0, 0, 0.22);
  }

  .content-row.panel-collapsed .chat-panel-host {
    transform: translateX(-100%);
  }

  .map-panel {
    grid-column: 1;
  }
}

@media (max-width: 768px) {
  .chat-workspace {
    height: 100dvh;
    min-height: 100dvh;
    display: block;
    position: relative;
    background: #eef2f7;
  }
}

@media (max-width: 640px) {
  .chat-workspace {
    --dock-expanded-width: 180px;
    --dock-collapsed-width: 54px;
  }

  .chat-global-topbar {
    height: 46px;
    min-height: 46px;
    padding: 0 12px;
  }

  .chat-title-btn {
    height: 32px;
    padding: 0 10px;
    max-width: min(260px, 70vw);
  }

  .chat-title-text {
    font-size: 16px;
  }

  .create-trip-btn {
    height: 34px;
    padding: 0 12px;
    font-size: 14px;
  }

  .chat-scroll {
    padding: 12px;
  }

  .chat-input-bar {
    padding: 8px 8px 10px;
  }

  .chat-input-shell {
    border-radius: 18px;
    min-height: 88px;
    padding: 8px 10px 10px 11px;
  }

  .chat-input {
    font-size: 15px;
  }

  .chat-input-controls-left {
    gap: 6px;
  }

  .composer-plus-btn {
    width: 34px;
    height: 34px;
    font-size: 28px;
  }

  .composer-menu-popover {
    min-width: min(300px, calc(100vw - 32px));
    width: min(320px, calc(100vw - 32px));
  }

  .chat-status-pill {
    max-width: min(40vw, 150px);
    padding: 0 9px;
  }

  .message-content {
    font-size: 15px;
    line-height: 1.7;
  }

  .send-btn {
    width: 36px;
    height: 36px;
    flex-basis: 36px;
  }

  .send-btn svg {
    width: 20px;
    height: 20px;
  }

  .chat-input-note {
    font-size: 11.5px;
    gap: 6px;
  }

  .chat-input-note-icon {
    width: 14px;
    height: 14px;
    font-size: 10px;
  }
}
</style>
