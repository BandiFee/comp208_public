<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMobileBottomSheet } from '../../composables/useMobileBottomSheet'
import PlaceCardGrid from '../shared/PlaceCardGrid.vue'
import UiTooltip from '../shared/UiTooltip.vue'

const CHAT_INPUT_MIN_HEIGHT_PX = 30
const CHAT_INPUT_MAX_HEIGHT_PX = 156
const MOBILE_SHEET_PEEK_VISIBLE_PX = 64
const MOBILE_SHEET_MID_VISIBLE_RATIO = 0.46
const MOBILE_SHEET_FULL_TOP_GAP_PX = 18

const chatInputModel = defineModel('chatInput', { type: String, default: '' })

const props = defineProps({
  mobile: { type: Boolean, default: false },
  mobileBottomInset: { type: Number, default: 0 },
  mobileNavVisible: { type: Boolean, default: false },
  mobileView: { type: String, default: 'chat' },
  title: { type: String, default: 'Untitled' },
  renderedMessages: { type: Array, default: () => [] },
  isSubmitting: { type: Boolean, default: false },
  submittingChatId: { type: String, default: '' },
  activeChatId: { type: String, default: '' },
  recommendationErrorMessage: { type: String, default: '' },
  activePlaceId: { type: String, default: '' },
  isChatInputMultiline: { type: Boolean, default: false },
  canSendMessage: { type: Boolean, default: false },
  titleMenuOpen: { type: Boolean, default: false },
  composerMenuOpen: { type: Boolean, default: false },
  composerMenuView: { type: String, default: 'root' },
  activeChatModelLabel: { type: String, default: 'Select model' },
  activeChatModelTooltipLabel: { type: String, default: '' },
  activeChatWebSearchTooltipLabel: { type: String, default: '' },
  activeChatWebSearchEnabled: { type: Boolean, default: false },
  activeModelWebSearchSupported: { type: Boolean, default: false },
  activeChatWebSearchStatusLabel: { type: String, default: 'Web search off' },
  activeStreamingPhase: { type: String, default: '' },
  activeChatWebSearchDisabledTitle: { type: String, default: '' },
  aiProvidersLoading: { type: Boolean, default: false },
  hasAiProviderCatalog: { type: Boolean, default: false },
  aiProvidersError: { type: String, default: '' },
  aiProviders: { type: Array, default: () => [] },
  shouldShowMessageRecommendationList: { type: Function, default: () => false },
  shouldShowMessagePlaceGrid: { type: Function, default: () => false },
  getRecommendationPlaceId: { type: Function, default: () => '' },
  getAddedPlaceIdsForMessage: { type: Function, default: () => [] },
  isModelSelected: { type: Function, default: () => false }
})

const emit = defineEmits([
  'open-chat-picker',
  'toggle-title-menu',
  'open-rename',
  'open-delete',
  'open-create-trip',
  'new-chat',
  'submit-chat',
  'chat-input',
  'chat-input-keydown',
  'chat-panel-scroll',
  'toggle-composer-menu',
  'show-composer-root-menu',
  'open-composer-model-menu',
  'toggle-web-search',
  'select-model',
  'inline-place-mouseenter',
  'inline-place-mouseleave',
  'inline-place-focus',
  'inline-place-blur',
  'inline-place-click',
  'message-place-card-select',
  'message-place-card-hover-enter',
  'message-place-card-hover-leave',
  'message-place-card-add',
  'cache-place-image',
  'show-map',
  'return-to-chat',
  'mobile-sheet-top-change'
])

const chatScrollEl = ref(null)
const chatInputEl = ref(null)
const isMobileReturnPressed = ref(false)
const lastExpandedMobileSheetSnap = ref('mid')
const preservedMobileChatScrollTop = ref(0)
const shouldRestorePreservedMobileChatScroll = ref(false)
const sourcesDialogOpen = ref(false)
const sourcesDialogItems = ref([])
const sourcesDialogBodyOverflow = ref('')
const sourcesDialogDocumentOverflow = ref('')
const isMobileChatView = computed(() => props.mobile && props.mobileView === 'chat')
const isMobileMapView = computed(() => props.mobile && props.mobileView === 'map')

function normalizeExpandedMobileSheetSnap(value) {
  return value === 'full' ? 'full' : 'mid'
}

function getStoredExpandedMobileSheetSnap() {
  return normalizeExpandedMobileSheetSnap(lastExpandedMobileSheetSnap.value)
}

function getChatScrollTop() {
  const panel = chatScrollEl.value
  if (!panel) return 0

  const scrollTop = Number(panel.scrollTop)
  if (!Number.isFinite(scrollTop) || scrollTop <= 0) return 0
  return Math.max(0, Math.trunc(scrollTop))
}

function preserveMobileSheetContext({ snap = mobileSheetSnap.value } = {}) {
  if (!props.mobile) return
  if (snap === 'mid' || snap === 'full') {
    lastExpandedMobileSheetSnap.value = snap
  }
  preservedMobileChatScrollTop.value = getChatScrollTop()
}

function restoreChatScrollTop(value) {
  const panel = chatScrollEl.value
  if (!panel) return

  const parsed = Number(value)
  const normalized = Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0
  const maxScrollTop = Math.max(0, (Number(panel.scrollHeight) || 0) - (Number(panel.clientHeight) || 0))
  const nextScrollTop = Math.min(normalized, maxScrollTop)

  panel.scrollTop = nextScrollTop
  preservedMobileChatScrollTop.value = nextScrollTop
}

function schedulePreservedMobileChatScrollRestore() {
  if (!props.mobile || !isMobileMapView.value || isMobilePeekState.value) {
    shouldRestorePreservedMobileChatScroll.value = false
    return
  }

  const nextScrollTop = preservedMobileChatScrollTop.value
  if (nextScrollTop <= 0) {
    shouldRestorePreservedMobileChatScroll.value = false
    return
  }

  nextTick(() => {
    if (!props.mobile || !isMobileMapView.value || isMobilePeekState.value) return

    const currentScrollTop = getChatScrollTop()
    if (Math.abs(currentScrollTop - nextScrollTop) <= 2) {
      shouldRestorePreservedMobileChatScroll.value = false
      return
    }

    restoreChatScrollTop(nextScrollTop)
    shouldRestorePreservedMobileChatScroll.value = false
  })
}

function getMessageSources(message) {
  const items = Array.isArray(message?.sources) ? message.sources : []
  const seen = new Set()

  return items.filter((source) => {
    const url = String(source?.url || '').trim()
    if (!url || seen.has(url)) return false
    seen.add(url)
    return true
  })
}

function hasMessageSources(message) {
  return getMessageSources(message).length > 0
}

function getMessageSourceCount(message) {
  return getMessageSources(message).length
}

function isPlainRenderMessage(message) {
  return String(message?.renderMode || '').trim() === 'plain'
}

function getPlainTextForMessage(message) {
  return String(message?.plainText || message?.text || '')
}

function shouldShowStreamingIndicator(message) {
  return (
    Boolean(message?.isStreamingDraft) &&
    props.isSubmitting &&
    String(props.submittingChatId || '').trim() === String(props.activeChatId || '').trim()
  )
}

function getLastMessageInlineLineIndex(message) {
  const lines = Array.isArray(message?.inlineLines) ? message.inlineLines : []

  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (Array.isArray(lines[index]) && lines[index].length) {
      return index
    }
  }

  return -1
}

function shouldRenderInlineSources(message, lineIndex) {
  return hasMessageSources(message) && getLastMessageInlineLineIndex(message) === lineIndex
}

function shouldRenderDetachedSources(message) {
  return hasMessageSources(message) && getLastMessageInlineLineIndex(message) === -1
}

function getMessageSourceKey(source = {}, index = 0) {
  return `${String(source?.url || '').trim() || 'source'}-${index}`
}

function getSourceLabel(source = {}) {
  const title = String(source?.title || '').trim()
  if (title) return title

  const url = String(source?.url || '').trim()
  if (!url) return 'Source'

  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function getSourceHost(source = {}) {
  const url = String(source?.url || '').trim()
  if (!url) return ''

  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function openSourcesDialog(message) {
  const items = getMessageSources(message)
  if (!items.length) return
  sourcesDialogItems.value = items
  sourcesDialogOpen.value = true
}

function closeSourcesDialog() {
  sourcesDialogOpen.value = false
  sourcesDialogItems.value = []
}

function syncSourcesDialogScrollLock(isOpen) {
  if (typeof document === 'undefined') return

  const bodyStyle = document.body?.style
  const documentStyle = document.documentElement?.style
  if (!bodyStyle || !documentStyle) return

  if (isOpen) {
    sourcesDialogBodyOverflow.value = bodyStyle.overflow
    sourcesDialogDocumentOverflow.value = documentStyle.overflow
    bodyStyle.overflow = 'hidden'
    documentStyle.overflow = 'hidden'
    return
  }

  bodyStyle.overflow = sourcesDialogBodyOverflow.value
  documentStyle.overflow = sourcesDialogDocumentOverflow.value
}

function handleWindowKeydown(event) {
  if (event?.key === 'Escape' && sourcesDialogOpen.value) {
    closeSourcesDialog()
  }
}

const sourcesDialogButtonLabel = computed(() => {
  const count = sourcesDialogItems.value.length
  if (count <= 0) return 'Sources'
  return count === 1 ? '1 source' : `${count} sources`
})
const showChatInputNote = computed(() => props.isSubmitting || !props.mobile)
const chatInputNoteText = computed(() =>
  props.isSubmitting
    ? (props.activeStreamingPhase === 'searching' ? 'Searching the web...' : 'Guide is responding...')
    : 'Generative AI can make mistakes. Check important info.'
)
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
  enabled: () => isMobileMapView.value,
  defaultSnap: () => 'peek',
  fullTop: () => MOBILE_SHEET_FULL_TOP_GAP_PX,
  peekVisible: () => MOBILE_SHEET_PEEK_VISIBLE_PX,
  midVisibleRatio: () => MOBILE_SHEET_MID_VISIBLE_RATIO,
  onTopChange: (top) => {
    emit('mobile-sheet-top-change', top)
  },
  onPointerRelease: ({ nextSnap }) => {
    if (nextSnap === 'full') {
      emit('return-to-chat')
      return false
    }
    return null
  },
  onTap: ({ target }) => {
    if (!isMobilePeekState.value) return null
    if (!target?.closest('.mobile-sheet-grabber-zone')) return null
    return getStoredExpandedMobileSheetSnap()
  }
})

const isMobilePeekState = computed(() => isMobileMapView.value && mobileSheetSnap.value === 'peek')
const showDesktopHeader = computed(() => !props.mobile)
const showMobileHeader = computed(() => isMobileChatView.value)
const showMobileMapSheetHeader = computed(() => isMobileMapView.value && !isMobilePeekState.value)
const mobileSheetStyle = computed(() => {
  if (!isMobileMapView.value) return null
  return {
    top: `${mobileSheetTop.value}px`,
    transition: mobileSheetTransitionEnabled.value ? undefined : 'none'
  }
})
const mobileTitle = computed(() => {
  const normalized = String(props.title || '').trim()
  if (!normalized || normalized.toLowerCase() === 'untitled') return 'New chat'
  return normalized
})
const mobileShellStyle = computed(() => ({
  '--mobile-bottom-inset': `${Math.max(0, Number(props.mobileBottomInset) || 0)}px`
}))

const expandMobileSheet = () => {
  if (!isMobilePeekState.value) return
  snapMobileSheetTo(getStoredExpandedMobileSheetSnap(), { animate: true })
}

const handleChatPanelClickCapture = (event) => {
  consumePendingSheetTapClick(event)
}

const handleMobileReturnPointerDown = () => {
  isMobileReturnPressed.value = true
}

const clearMobileReturnPressed = () => {
  isMobileReturnPressed.value = false
}

const handleChatInput = (event) => {
  chatInputModel.value = String(event?.target?.value || '')
  emit('chat-input', event)
}

const handleChatScroll = () => {
  if (props.mobile && !isMobilePeekState.value) {
    preservedMobileChatScrollTop.value = getChatScrollTop()
  }
  emit('chat-panel-scroll')
}

const focusInput = () => {
  chatInputEl.value?.focus?.()
}

const getScrollElement = () => chatScrollEl.value

const getInputElement = () => chatInputEl.value

const scrollToBottom = () => {
  const panel = chatScrollEl.value
  if (!panel) return
  panel.scrollTop = panel.scrollHeight
  preservedMobileChatScrollTop.value = getChatScrollTop()
}

watch(
  () => props.mobileView,
  (nextView) => {
    if (!props.mobile || nextView !== 'map') {
      shouldRestorePreservedMobileChatScroll.value = false
      emit('mobile-sheet-top-change', null)
      return
    }
  },
  { immediate: true }
)

watch(
  mobileSheetSnap,
  (nextSnap, prevSnap) => {
    if (!props.mobile) return

    if (nextSnap === 'peek') {
      preserveMobileSheetContext({ snap: prevSnap })
      shouldRestorePreservedMobileChatScroll.value = preservedMobileChatScrollTop.value > 0
      return
    }

    if (nextSnap === 'mid' || nextSnap === 'full') {
      lastExpandedMobileSheetSnap.value = nextSnap
      if (prevSnap === 'peek' && shouldRestorePreservedMobileChatScroll.value) {
        schedulePreservedMobileChatScrollRestore()
        return
      }
    }

    shouldRestorePreservedMobileChatScroll.value = false
  }
)

watch(
  () => props.mobile,
  (isMobile) => {
    if (isMobile) return
    lastExpandedMobileSheetSnap.value = 'mid'
    preservedMobileChatScrollTop.value = 0
    shouldRestorePreservedMobileChatScroll.value = false
    emit('mobile-sheet-top-change', null)
  }
)

watch(
  () => props.activeChatId,
  (nextId, previousId) => {
    if (!nextId || nextId === previousId) return
    lastExpandedMobileSheetSnap.value = 'mid'
    preservedMobileChatScrollTop.value = 0
    shouldRestorePreservedMobileChatScroll.value = false
    closeSourcesDialog()
  }
)

watch(
  sourcesDialogOpen,
  (isOpen) => {
    syncSourcesDialogScrollLock(isOpen)
  }
)

onMounted(() => {
  startMobileBottomSheet()
  window.addEventListener('keydown', handleWindowKeydown)
})

onBeforeUnmount(() => {
  stopMobileBottomSheet()
  window.removeEventListener('keydown', handleWindowKeydown)
  syncSourcesDialogScrollLock(false)
})

defineExpose({
  focusInput,
  getScrollElement,
  getInputElement,
  scrollToBottom
})
</script>

<template>
  <section
    class="chat-conversation-shell"
    :class="{
      'is-mobile': props.mobile,
      'has-mobile-nav': props.mobile && props.mobileNavVisible,
      'is-mobile-chat': isMobileChatView,
      'is-mobile-map': isMobileMapView,
      'is-mobile-peek': isMobilePeekState
    }"
    :style="props.mobile ? mobileShellStyle : null"
  >
    <section
      class="chat-panel"
      :class="{
        'is-mobile-panel': props.mobile,
        'is-mobile-sheet': isMobileMapView,
        'is-dragging': isMobileMapView && Boolean(mobileSheetDragState)
      }"
      :style="mobileSheetStyle"
      @click.capture="handleChatPanelClickCapture"
    >
      <div
        v-if="isMobileMapView"
        class="mobile-sheet-grabber-zone"
        data-sheet-handle="true"
        @pointerdown="handleMobileSheetPointerDown"
      >
        <span class="mobile-sheet-grabber" aria-hidden="true"></span>
      </div>

      <div
        v-if="isMobilePeekState"
        class="mobile-peek-cta"
        data-sheet-handle="true"
        role="button"
        tabindex="0"
        @pointerdown="handleMobileSheetPointerDown"
        @click="expandMobileSheet"
        @keydown.enter.prevent="expandMobileSheet"
        @keydown.space.prevent="expandMobileSheet"
      >
        Back to chat
      </div>

      <div class="chat-panel-content" :class="{ 'is-hidden-for-peek': isMobilePeekState }">
        <header v-if="showDesktopHeader" class="chat-global-topbar">
          <div class="chat-title-wrap">
            <button type="button" class="chat-title-btn" @click="emit('toggle-title-menu')">
              <span class="chat-title-text">{{ props.title }}</span>
              <span class="chat-title-chevron" aria-hidden="true">
                <svg viewBox="0 0 14 10">
                  <path d="M1.2 1.8 7 7.6l5.8-5.8" />
                </svg>
              </span>
            </button>

            <div v-if="props.titleMenuOpen" class="chat-title-menu">
              <button type="button" class="menu-item" @click="emit('open-rename')">
                Rename chat
              </button>
              <button type="button" class="menu-item danger" @click="emit('open-delete')">
                Delete chat
              </button>
            </div>
          </div>

          <button type="button" class="create-trip-btn" @click="emit('open-create-trip')">
            <span aria-hidden="true">+</span>
            <span>Create a trip</span>
          </button>
        </header>

        <header v-else-if="showMobileHeader" class="mobile-chat-topbar">
          <button
            type="button"
            class="mobile-topbar-icon-btn"
            aria-label="Open chats"
            @click="emit('open-chat-picker')"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h16"></path>
              <path d="M4 12h16"></path>
              <path d="M4 17h16"></path>
            </svg>
          </button>

          <div class="mobile-chat-title-wrap">
            <button type="button" class="mobile-chat-title-btn" @click="emit('toggle-title-menu')">
              <span class="mobile-chat-title">{{ mobileTitle }}</span>
              <span class="mobile-chat-title-chevron" aria-hidden="true">
                <svg viewBox="0 0 14 10">
                  <path d="M1.2 1.8 7 7.6l5.8-5.8" />
                </svg>
              </span>
            </button>

            <div v-if="props.titleMenuOpen" class="chat-title-menu mobile-title-menu">
              <button type="button" class="menu-item" @click="emit('open-rename')">
                Rename chat
              </button>
              <button type="button" class="menu-item danger" @click="emit('open-delete')">
                Delete chat
              </button>
            </div>
          </div>

          <button
            type="button"
            class="mobile-topbar-icon-btn"
            aria-label="Create a trip"
            @click="emit('open-create-trip')"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 8h16v11H4z"></path>
              <path d="M8 8V6h8v2"></path>
            </svg>
          </button>
        </header>

        <div
          v-else-if="showMobileMapSheetHeader"
          class="mobile-map-sheet-head"
          @pointerdown="handleMobileSheetPointerDown"
        >
          <div class="mobile-map-sheet-title">{{ mobileTitle }}</div>
          <button
            type="button"
            class="mobile-return-btn"
            :class="{ 'is-pressed': isMobileReturnPressed }"
            @pointerdown="handleMobileReturnPointerDown"
            @pointerup="clearMobileReturnPressed"
            @pointercancel="clearMobileReturnPressed"
            @pointerleave="clearMobileReturnPressed"
            @click="emit('return-to-chat')"
          >
            Back to chat
          </button>
        </div>

        <div class="chat-main-body">
          <div ref="chatScrollEl" class="chat-scroll" @scroll="handleChatScroll">
            <div
              v-if="
                !props.renderedMessages.length &&
                !(props.isSubmitting && props.submittingChatId === props.activeChatId)
              "
              class="chat-empty-state"
              :class="{ 'is-mobile-empty': props.mobile }"
            >
              <h2>{{ props.mobile ? 'Ask for travel ideas' : 'Ask for travel ideas' }}</h2>
              <p>Example: Give me some attractions for a Liverpool two-day cultural trip.</p>
            </div>

            <div v-else class="message-list">
              <article
                v-for="message in props.renderedMessages"
                :key="message.id"
                :class="['message-item', `role-${message.role}`]"
              >
                <div class="message-body">
                  <div class="message-meta">
                    {{ message.role === 'user' ? 'You' : 'Guide' }}
                  </div>
                  <div class="message-content">
                    <div
                      v-if="isPlainRenderMessage(message)"
                      class="message-plain-text"
                    >
                      <span>{{ getPlainTextForMessage(message) }}</span>
                      <span
                        v-if="shouldShowStreamingIndicator(message)"
                        class="message-streaming-indicator"
                        aria-hidden="true"
                      ></span>
                    </div>
                    <template v-else>
                      <p
                        v-for="(line, lineIndex) in message.inlineLines"
                        :key="`${message.id}-line-${lineIndex}`"
                        class="message-line"
                        :class="{ 'is-empty': !line.length }"
                      >
                        <template v-if="line.length">
                          <template
                            v-for="(segment, segmentIndex) in line"
                            :key="`${message.id}-${lineIndex}-${segmentIndex}`"
                          >
                            <button
                              v-if="segment.place"
                              type="button"
                              class="message-inline-place-anchor inline-place-anchor"
                              @mouseenter="emit('inline-place-mouseenter', segment.place, $event)"
                              @mouseleave="emit('inline-place-mouseleave', segment.place)"
                              @focus="emit('inline-place-focus', segment.place, $event)"
                              @blur="emit('inline-place-blur', $event)"
                              @click="emit('inline-place-click', segment.place, $event)"
                            >
                              {{ segment.text }}
                            </button>
                            <span v-else-if="!segment.url">{{ segment.text }}</span>
                            <a
                              v-else
                              class="message-citation-link"
                              :href="segment.url"
                              target="_blank"
                              rel="noopener noreferrer"
                              :title="segment.title || segment.url"
                            >
                              {{ segment.text }}
                            </a>
                          </template>
                          <span
                            v-if="shouldRenderInlineSources(message, lineIndex)"
                            class="message-sources message-sources-inline"
                          >
                            <button
                              type="button"
                              class="message-sources-button"
                              @click="openSourcesDialog(message)"
                            >
                              <span class="message-sources-button-label">Sources</span>
                              <span class="message-sources-button-count">
                                {{ getMessageSourceCount(message) }}
                              </span>
                            </button>
                          </span>
                        </template>
                        <span v-else class="message-line-spacer" aria-hidden="true">&nbsp;</span>
                      </p>
                      <div v-if="shouldRenderDetachedSources(message)" class="message-sources">
                        <button
                          type="button"
                          class="message-sources-button"
                          @click="openSourcesDialog(message)"
                        >
                          <span class="message-sources-button-label">Sources</span>
                          <span class="message-sources-button-count">
                            {{ getMessageSourceCount(message) }}
                          </span>
                        </button>
                      </div>
                    </template>
                  </div>
                  <ul
                    v-if="props.shouldShowMessageRecommendationList(message)"
                    class="message-recommendation-list"
                  >
                    <li
                      v-for="place in message.recommendationPlaces"
                      :key="`${message.id}-${props.getRecommendationPlaceId(place)}`"
                      class="message-recommendation-item"
                      :class="{
                        'is-active': props.activePlaceId === props.getRecommendationPlaceId(place)
                      }"
                      :data-recommendation-place-id="props.getRecommendationPlaceId(place)"
                    >
                      <div class="message-recommendation-copy">
                        <p class="message-recommendation-line">
                          <button
                            type="button"
                            class="message-recommendation-title inline-place-anchor"
                            @mouseenter="emit('inline-place-mouseenter', place, $event)"
                            @mouseleave="emit('inline-place-mouseleave', place)"
                            @focus="emit('inline-place-focus', place, $event)"
                            @blur="emit('inline-place-blur', $event)"
                            @click="emit('inline-place-click', place, $event)"
                          >
                            {{ place.title || place.name || 'Recommended place' }}
                          </button>
                          <span v-if="place.reason" class="message-recommendation-reason">
                            {{ place.reason }}
                          </span>
                        </p>
                      </div>
                    </li>
                  </ul>
                  <PlaceCardGrid
                    v-if="props.shouldShowMessagePlaceGrid(message)"
                    class="message-place-grid"
                    :places="message.recommendationPlaces"
                    :active-place-id="props.activePlaceId"
                    :added-ids="props.getAddedPlaceIdsForMessage(message)"
                    layout="horizontal"
                    :show-nav-buttons="true"
                    @select-card="emit('message-place-card-select', $event)"
                    @card-hover-enter="emit('message-place-card-hover-enter', $event)"
                    @card-hover-leave="emit('message-place-card-hover-leave', $event)"
                    @add-place="emit('message-place-card-add', $event)"
                    @cache-place-image="emit('cache-place-image', $event)"
                  />
                </div>
              </article>
            </div>

            <div v-if="props.recommendationErrorMessage" class="chat-error-row">
              {{ props.recommendationErrorMessage }}
            </div>
          </div>

          <button
            v-if="isMobileChatView && !props.mobileNavVisible"
            type="button"
            class="mobile-map-cta"
            @click="emit('show-map')"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7.5 9 5l6 2.5L20 5v11.5L15 19l-6-2.5L4 19z"></path>
              <path d="M9 5v11.5"></path>
              <path d="M15 7.5V19"></path>
            </svg>
            <span>Map</span>
          </button>

          <form class="chat-input-bar" @submit.prevent="emit('submit-chat')">
            <div class="chat-input-shell" :class="{ 'is-multiline': props.isChatInputMultiline }">
              <div class="chat-input-main">
                <textarea
                  ref="chatInputEl"
                  v-model="chatInputModel"
                  class="chat-input"
                  placeholder="Ask anything"
                  rows="1"
                  :disabled="props.isSubmitting"
                  @input="handleChatInput"
                  @keydown="emit('chat-input-keydown', $event)"
                ></textarea>
              </div>

              <div class="chat-input-controls">
                <div class="chat-input-controls-left">
                  <div class="composer-menu-anchor">
                    <UiTooltip text="Chat settings" :disabled="props.mobile">
                      <template #default="{ triggerAttrs }">
                        <button
                          type="button"
                          class="composer-plus-btn"
                          :aria-expanded="props.composerMenuOpen ? 'true' : 'false'"
                          aria-haspopup="menu"
                          aria-label="Open chat settings"
                          v-bind="triggerAttrs"
                          @click="emit('toggle-composer-menu')"
                        >
                          <span aria-hidden="true">+</span>
                        </button>
                      </template>
                    </UiTooltip>

                    <transition name="composer-menu-fade">
                      <div
                        v-if="props.composerMenuOpen"
                        class="composer-menu-popover"
                        role="menu"
                        aria-label="Chat settings"
                      >
                        <template v-if="props.composerMenuView === 'root'">
                          <button type="button" class="composer-menu-item" @click="emit('open-composer-model-menu')">
                            <span>Model</span>
                            <span class="composer-menu-item-meta">{{ props.activeChatModelLabel }}</span>
                            <span class="composer-menu-chevron" aria-hidden="true">›</span>
                          </button>

                          <button
                            type="button"
                            :class="[
                              'composer-menu-item',
                              { 'is-disabled': !props.activeModelWebSearchSupported }
                            ]"
                            :title="
                              props.activeModelWebSearchSupported
                                ? props.activeChatWebSearchStatusLabel
                                : props.activeChatWebSearchDisabledTitle
                            "
                            :aria-disabled="!props.activeModelWebSearchSupported ? 'true' : 'false'"
                            @click="emit('toggle-web-search')"
                          >
                            <span>Web search</span>
                            <span
                              class="composer-menu-item-meta"
                              :class="{
                                'is-active':
                                  props.activeChatWebSearchEnabled && props.activeModelWebSearchSupported
                              }"
                            >
                              {{ props.activeChatWebSearchEnabled ? 'On' : 'Off' }}
                            </span>
                          </button>
                        </template>

                        <template v-else>
                          <button type="button" class="composer-menu-back" @click="emit('show-composer-root-menu')">
                            <span aria-hidden="true">‹</span>
                            <span>Back</span>
                          </button>

                          <div class="composer-model-groups">
                            <p v-if="props.aiProvidersLoading" class="composer-model-empty">Loading models...</p>
                            <p v-else-if="!props.hasAiProviderCatalog" class="composer-model-empty">
                              {{ props.aiProvidersError || 'No model available.' }}
                            </p>
                            <template v-else>
                              <section
                                v-for="provider in props.aiProviders"
                                :key="provider.id"
                                class="composer-model-group"
                              >
                                <h4>{{ provider.name }}</h4>
                                <div class="composer-model-list">
                                  <button
                                    v-for="model in provider.models"
                                    :key="`${provider.id}-${model}`"
                                    type="button"
                                    :class="[
                                      'composer-model-item',
                                      { 'is-selected': props.isModelSelected(provider.id, model) }
                                    ]"
                                    @click="emit('select-model', provider.id, model)"
                                  >
                                    <span>{{ model }}</span>
                                    <span
                                      v-if="props.isModelSelected(provider.id, model)"
                                      class="composer-model-check"
                                      aria-hidden="true"
                                    >
                                      ✓
                                    </span>
                                  </button>
                                </div>
                              </section>
                            </template>
                          </div>
                        </template>
                      </div>
                    </transition>
                  </div>

                  <UiTooltip :text="props.activeChatModelTooltipLabel" :disabled="props.mobile">
                    <template #default="{ triggerAttrs }">
                      <button
                        type="button"
                        class="chat-status-pill"
                        v-bind="triggerAttrs"
                        :aria-label="props.activeChatModelTooltipLabel"
                        @click="emit('open-composer-model-menu')"
                      >
                        <span class="status-label">Model</span>
                        <span class="status-value">{{ props.activeChatModelLabel }}</span>
                      </button>
                    </template>
                  </UiTooltip>

                  <UiTooltip :text="props.activeChatWebSearchTooltipLabel" :disabled="props.mobile">
                    <template #default="{ triggerAttrs }">
                      <button
                        type="button"
                        :class="[
                          'chat-status-pill',
                          {
                            'is-enabled':
                              props.activeChatWebSearchEnabled && props.activeModelWebSearchSupported,
                            'is-disabled': !props.activeModelWebSearchSupported
                          }
                        ]"
                        v-bind="triggerAttrs"
                        :aria-label="props.activeChatWebSearchTooltipLabel"
                        :aria-disabled="!props.activeModelWebSearchSupported ? 'true' : 'false'"
                        @click="emit('toggle-web-search')"
                      >
                        <span class="status-label">Web</span>
                        <span class="status-value">{{ props.activeChatWebSearchEnabled ? 'On' : 'Off' }}</span>
                      </button>
                    </template>
                  </UiTooltip>
                </div>

                <div class="chat-input-controls-right">
                  <UiTooltip text="Send" :disabled="props.mobile">
                    <template #default="{ triggerAttrs }">
                      <button
                        type="submit"
                        :class="['send-btn', { 'is-ready': props.canSendMessage }]"
                        :disabled="!props.canSendMessage"
                        aria-label="Send message"
                        v-bind="triggerAttrs"
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M3 11.5 21 3 13 21 10.5 13.9 3 11.5Z" />
                          <path d="M10.5 13.9 21 3" />
                        </svg>
                      </button>
                    </template>
                  </UiTooltip>
                </div>
              </div>
            </div>

            <p v-if="showChatInputNote" class="chat-input-note" :class="{ 'is-status': props.isSubmitting }">
              <span class="chat-input-note-icon" aria-hidden="true">i</span>
              <span>{{ chatInputNoteText }}</span>
            </p>
          </form>
        </div>
      </div>
    </section>

    <Teleport to="body">
      <transition name="chat-sources-modal-fade">
        <div
          v-if="sourcesDialogOpen"
          class="chat-sources-modal-overlay"
          @click.self="closeSourcesDialog"
        >
          <section class="chat-sources-modal-card" role="dialog" aria-modal="true" aria-label="Sources">
            <div class="chat-sources-modal-head">
              <div>
                <p class="chat-sources-modal-eyebrow">Sources</p>
                <h3>{{ sourcesDialogButtonLabel }}</h3>
              </div>
              <button
                type="button"
                class="chat-sources-modal-close"
                aria-label="Close sources"
                @click="closeSourcesDialog"
              >
                ×
              </button>
            </div>

            <ul class="chat-sources-modal-list">
              <li
                v-for="(source, sourceIndex) in sourcesDialogItems"
                :key="getMessageSourceKey(source, sourceIndex)"
                class="chat-sources-modal-item"
              >
                <a
                  class="chat-sources-modal-link"
                  :href="source.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  :title="source.title || source.url"
                >
                  <span class="chat-sources-modal-link-title">{{ getSourceLabel(source) }}</span>
                  <span class="chat-sources-modal-link-url">{{ source.url }}</span>
                </a>
              </li>
            </ul>
          </section>
        </div>
      </transition>
    </Teleport>
  </section>
</template>

<style scoped>
.chat-conversation-shell {
  min-width: 0;
  min-height: 0;
  height: 100%;
}

.chat-conversation-shell.is-mobile {
  --mobile-safe-bottom-inset: max(var(--mobile-bottom-inset), env(safe-area-inset-bottom, 0px));
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.chat-panel {
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #f6f7f9;
  color: #111827;
  overflow: hidden;
}

.chat-conversation-shell:not(.is-mobile) .chat-panel {
  border-right: 1px solid #e5e7eb;
}

.chat-conversation-shell.is-mobile-chat .chat-panel {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: #f7f7f6;
  pointer-events: auto;
}

.chat-conversation-shell.is-mobile-map .chat-panel {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  top: 16vh;
  width: 100%;
  max-width: none;
  background: rgba(255, 255, 255, 0.96);
  border-radius: 26px 26px 0 0;
  box-shadow: 0 -18px 42px rgba(15, 23, 42, 0.18);
  backdrop-filter: blur(16px);
  overflow: hidden;
  pointer-events: auto;
  transition: top 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.chat-conversation-shell.is-mobile-map .chat-panel.is-dragging {
  box-shadow: 0 -22px 48px rgba(15, 23, 42, 0.22);
}

.mobile-sheet-grabber-zone {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 10px 0 4px;
  cursor: grab;
  touch-action: none;
}

.mobile-sheet-grabber-zone:active {
  cursor: grabbing;
}

.mobile-sheet-grabber {
  width: 44px;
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

.chat-panel-content {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.chat-conversation-shell.is-mobile-map.is-mobile-peek .chat-panel-content.is-hidden-for-peek {
  flex: 0 0 auto;
  min-height: 0;
  max-height: 0;
  overflow: hidden;
  opacity: 0;
  pointer-events: none;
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
  flex: 1 1 auto;
}

.chat-title-btn {
  width: 100%;
  max-width: min(460px, 100%);
  min-width: 0;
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
  min-width: 0;
  flex: 1 1 auto;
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
  position: relative;
  flex: 0 0 auto;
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
  overflow: hidden;
  transform: translateZ(0) scale(1);
  transition:
    transform 120ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 140ms ease,
    box-shadow 180ms ease;
}

.create-trip-btn::after {
  content: '';
  position: absolute;
  inset: 50%;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.28) 0%, rgba(255, 255, 255, 0) 72%);
  transform: translate(-50%, -50%) scale(0.2);
  opacity: 0;
  pointer-events: none;
  transition:
    transform 220ms ease,
    opacity 220ms ease;
}

.create-trip-btn span:first-child {
  position: relative;
  z-index: 1;
  font-size: 18px;
  line-height: 1;
}

.create-trip-btn span:last-child {
  position: relative;
  z-index: 1;
}

.create-trip-btn:hover {
  background: #1b1f24;
  box-shadow: 0 14px 30px rgba(15, 23, 42, 0.24);
  transform: translateY(-2px) scale(1.03);
}

.create-trip-btn:active {
  transform: scale(0.9);
}

.create-trip-btn:active::after {
  transform: translate(-50%, -50%) scale(2);
  opacity: 1;
}

.mobile-chat-topbar,
.mobile-map-sheet-head {
  min-height: 64px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: calc(env(safe-area-inset-top, 0px) + 10px) 14px 10px;
  background: #ffffff;
  border-bottom: 1px solid #e5e7eb;
}

.mobile-map-sheet-head {
  min-height: 56px;
  padding-top: 4px;
  background: transparent;
  border-bottom: 0;
  touch-action: none;
}

.mobile-chat-title-wrap {
  position: relative;
  min-width: 0;
  flex: 1;
}

.mobile-chat-title-btn {
  width: 100%;
  min-width: 0;
  border: 0;
  background: transparent;
  color: #111827;
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  padding: 0;
  text-align: left;
  cursor: pointer;
}

.mobile-chat-title,
.mobile-map-sheet-title {
  min-width: 0;
  font-size: 17px;
  font-weight: 650;
  color: #111827;
  line-height: 1.15;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mobile-chat-title-chevron {
  width: 16px;
  height: 16px;
  flex: 0 0 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #111827;
}

.mobile-chat-title-chevron svg {
  width: 14px;
  height: 10px;
  display: block;
}

.mobile-chat-title-chevron path {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.mobile-title-menu {
  top: calc(100% + 10px);
  left: 0;
  width: min(220px, calc(100vw - 28px));
}

.mobile-topbar-icon-btn,
.mobile-return-btn {
  border: 0;
  border-radius: 12px;
  background: #ffffff;
  color: #111827;
  min-height: 40px;
  min-width: 40px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow:
    inset 0 0 0 1px #e5e7eb,
    0 1px 2px rgba(17, 24, 39, 0.04);
  cursor: pointer;
  transition:
    transform 140ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 160ms ease,
    box-shadow 160ms ease,
    color 160ms ease,
    border-color 160ms ease;
}

.mobile-topbar-icon-btn svg {
  width: 20px;
  height: 20px;
  stroke: currentColor;
  stroke-width: 2.1;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.mobile-return-btn {
  padding-inline: 14px;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

@media (hover: hover) {
  .mobile-map-sheet-head .mobile-return-btn:hover {
    background: #f7f7f8;
    color: #111827;
    box-shadow:
      inset 0 0 0 1px #d8dde4,
      0 8px 18px rgba(15, 23, 42, 0.08);
    transform: translateY(-1px);
  }
}

.mobile-map-sheet-head .mobile-return-btn.is-pressed,
.mobile-map-sheet-head .mobile-return-btn:active {
  background: #eef1f4;
  color: #111827;
  box-shadow:
    inset 0 0 0 1px #d4dae2,
    0 3px 8px rgba(15, 23, 42, 0.05);
  transform: translateY(0) scale(0.975);
}

.mobile-return-btn:focus-visible {
  outline: none;
  box-shadow:
    inset 0 0 0 1px #cfd6df,
    0 0 0 4px rgba(17, 24, 39, 0.08);
}

.chat-main-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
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

.chat-conversation-shell.is-mobile .chat-scroll {
  padding: 0 16px calc(16px + var(--mobile-safe-bottom-inset));
}

.chat-empty-state {
  margin: auto 0;
  border: 1px solid #dce2ea;
  background: #ffffff;
  border-radius: 16px;
  padding: 20px;
}

.chat-empty-state.is-mobile-empty {
  margin: auto 0;
  border: 0;
  background: transparent;
  padding: 32px 20px 20px;
  text-align: center;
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

.message-plain-text {
  max-width: min(100%, 1120px);
  white-space: pre-wrap;
  word-break: break-word;
}

.message-streaming-indicator {
  display: inline-block;
  width: 0.82em;
  height: 0.82em;
  margin-left: 0.42em;
  vertical-align: -0.08em;
  border: 1.7px solid rgba(15, 23, 42, 0.16);
  border-top-color: rgba(15, 23, 42, 0.72);
  border-radius: 999px;
  animation: chat-streaming-spin 720ms linear infinite;
}

@keyframes chat-streaming-spin {
  to {
    transform: rotate(360deg);
  }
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

.message-citation-link {
  color: inherit;
  text-decoration-line: underline;
  text-decoration-thickness: 1.5px;
  text-decoration-color: rgba(59, 130, 246, 0.42);
  text-underline-offset: 0.14em;
  transition: color 120ms ease, text-decoration-color 120ms ease;
}

.message-citation-link:hover,
.message-citation-link:focus-visible {
  color: #1d4ed8;
  text-decoration-color: rgba(29, 78, 216, 0.84);
}

.message-citation-link:focus-visible {
  outline: none;
}

.message-inline-place-anchor {
  display: inline;
  border: 0;
  padding: 0;
  margin: 0;
  background: transparent;
  color: #0f172a;
  font: inherit;
  font-weight: 700;
  line-height: inherit;
  text-align: left;
  cursor: pointer;
  text-decoration: none;
  box-shadow: inset 0 -0.22em 0 rgba(15, 23, 42, 0.08);
  transition: color 120ms ease, box-shadow 120ms ease, background-color 120ms ease;
}

.message-inline-place-anchor:hover,
.message-inline-place-anchor:focus-visible {
  background: rgba(15, 23, 42, 0.06);
  box-shadow: inset 0 -0.28em 0 rgba(15, 23, 42, 0.16);
}

.message-inline-place-anchor:focus-visible {
  outline: 2px solid rgba(15, 23, 42, 0.22);
  outline-offset: 2px;
  border-radius: 8px;
}

.message-sources {
  width: fit-content;
  max-width: 100%;
  margin-top: 10px;
}

.message-sources-inline {
  display: inline-flex;
  margin-left: 12px;
  vertical-align: baseline;
}

.message-sources-inline .message-sources-button {
  margin: 0;
}

.message-sources-button {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 0.36em 0.68em;
  border: 0;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.06);
  color: #0f172a;
  font-size: 0.96em;
  line-height: 1.15;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease, transform 120ms ease;
}

.message-sources-button:hover,
.message-sources-button:focus-visible {
  background: rgba(59, 130, 246, 0.12);
  color: #1d4ed8;
  transform: translateY(-1px);
}

.message-sources-button:focus-visible {
  outline: none;
}

.message-sources-button-label {
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.message-sources-button-count {
  min-width: 1.45em;
  height: 1.45em;
  padding: 0 0.44em;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.86);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.74em;
}

.chat-sources-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 320;
  display: flex;
  align-items: center;
  justify-content: center;
  padding:
    max(20px, calc(env(safe-area-inset-top, 0px) + 12px))
    20px
    max(20px, calc(env(safe-area-inset-bottom, 0px) + 12px));
  background: rgba(15, 23, 42, 0.32);
  backdrop-filter: blur(8px);
  pointer-events: auto;
}

.chat-sources-modal-card {
  width: min(460px, calc(100vw - 40px));
  max-height: min(70vh, calc(100dvh - 40px));
  overflow: hidden;
  border-radius: 24px;
  background: #fff;
  box-shadow: 0 28px 60px rgba(15, 23, 42, 0.22);
  padding: 20px;
  display: flex;
  flex-direction: column;
}

.chat-sources-modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  position: sticky;
  top: 0;
  z-index: 1;
  background: #fff;
  padding-bottom: 12px;
}

.chat-sources-modal-head h3 {
  margin: 2px 0 0;
  font-size: 20px;
  line-height: 1.2;
  color: #0f172a;
}

.chat-sources-modal-eyebrow {
  margin: 0;
  color: #64748b;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.chat-sources-modal-close {
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.06);
  color: #0f172a;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
}

.chat-sources-modal-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: auto;
  overscroll-behavior: contain;
  min-height: 0;
}

.chat-sources-modal-item {
  margin: 0;
}

.chat-sources-modal-link {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 13px 15px;
  border-radius: 16px;
  background: rgba(15, 23, 42, 0.05);
  color: #0f172a;
  text-decoration: none;
  transition: background 120ms ease, color 120ms ease;
}

.chat-sources-modal-link-title {
  display: block;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.35;
}

.chat-sources-modal-link-url {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #64748b;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.35;
}

.chat-sources-modal-link:hover,
.chat-sources-modal-link:focus-visible {
  background: rgba(59, 130, 246, 0.12);
  color: #1d4ed8;
}

.chat-sources-modal-link:focus-visible,
.chat-sources-modal-close:focus-visible {
  outline: none;
}

.chat-sources-modal-fade-enter-active,
.chat-sources-modal-fade-leave-active {
  transition: opacity 140ms ease;
}

.chat-sources-modal-fade-enter-from,
.chat-sources-modal-fade-leave-to {
  opacity: 0;
}

@media (max-width: 768px) {
  .chat-sources-modal-overlay {
    align-items: flex-start;
  }

  .chat-sources-modal-card {
    width: min(100%, 420px);
    max-height: min(76vh, calc(100dvh - 32px));
    margin-top: max(8px, env(safe-area-inset-top, 0px));
    border-radius: 28px;
    padding: 18px;
  }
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

.chat-conversation-shell.is-mobile .chat-input-bar {
  padding: 10px 12px calc(12px + var(--mobile-safe-bottom-inset));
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

.chat-input-controls-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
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

.mobile-map-cta {
  align-self: center;
  margin-bottom: -18px;
  transform: translateY(-18px);
  z-index: 3;
  border: 0;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.96);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 11px 18px;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.2);
  cursor: pointer;
}

.mobile-map-cta svg {
  width: 16px;
  height: 16px;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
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

.chat-input-note.is-status {
  color: #1d4ed8;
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

.chat-input-note.is-status .chat-input-note-icon {
  border-color: rgba(59, 130, 246, 0.4);
  color: #1d4ed8;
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

@media (max-width: 640px) {
  .chat-conversation-shell.is-mobile .chat-scroll {
    padding: 0 14px calc(14px + var(--mobile-safe-bottom-inset));
  }

  .mobile-chat-topbar,
  .mobile-map-sheet-head {
    min-height: 60px;
    padding-left: 14px;
    padding-right: 14px;
  }

  .mobile-chat-title {
    font-size: 16px;
  }

  .mobile-topbar-icon-btn {
    min-width: 38px;
    min-height: 38px;
  }

  .mobile-topbar-icon-btn svg {
    width: 18px;
    height: 18px;
  }

  .chat-input-bar {
    padding: 8px 8px 10px;
  }

  .chat-conversation-shell.is-mobile .chat-input-bar {
    padding: 8px 10px calc(10px + var(--mobile-safe-bottom-inset));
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
    max-width: min(36vw, 136px);
    padding: 0 9px;
  }

  .mobile-map-cta {
    gap: 7px;
    padding: 10px 16px;
    font-size: 12px;
    margin-bottom: -14px;
    transform: translateY(-22px);
  }

  .mobile-map-cta svg {
    width: 15px;
    height: 15px;
  }

  .message-content,
  .message-recommendation-line {
    font-size: 15px;
    line-height: 1.7;
  }

  .message-sources-inline {
    margin-left: 10px;
  }

  .send-btn {
    width: 36px;
    height: 36px;
    flex-basis: 36px;
  }
}
</style>
