<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMobileBottomSheet } from '../composables/useMobileBottomSheet'
import TopSearchBar from './TopSearchBar.vue'
import PlaceCardGrid from './shared/PlaceCardGrid.vue'
import { normalizePlaceId } from '../services/placesShared.js'

const searchQuery = defineModel('searchQuery', { type: String, default: '' })

const props = defineProps({
  mobile: { type: Boolean, default: false },
  mobileNavVisible: { type: Boolean, default: false },
  cityName: { type: String, default: 'Current area' },
  globalSuggestions: { type: Array, default: () => [] },
  places: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  loadingMore: { type: Boolean, default: false },
  hasMore: { type: Boolean, default: false },
  error: { type: String, default: '' },
  emptyStateMessage: { type: String, default: 'No places found in this area. Move the map or adjust search terms.' },
  addedIds: { type: Array, default: () => [] },
  activePlaceId: { type: String, default: '' },
  citySuggestions: { type: Array, default: () => [] },
  recentCities: { type: Array, default: () => [] },
  citySuggestionLoading: { type: Boolean, default: false }
})

const emit = defineEmits([
  'search-input',
  'search-focus',
  'search-blur',
  'select-suggestion',
  'clear-search',
  'reset-explore',
  'add-place',
  'cache-place-image',
  'select-card',
  'card-hover-enter',
  'card-hover-leave',
  'retry-load',
  'load-more',
  'city-query-input',
  'select-city',
  'use-current-location',
  'content-scroll',
  'mobile-sheet-top-change'
])

const topSearchBarEl = ref(null)
const placeCardGridEl = ref(null)
const cityPickerOpen = ref(false)
const cityQuery = ref('')
const contentScrollEl = ref(null)
const loadMoreRequested = ref(false)
const hasUserScrolled = ref(false)
const highlightedPlaceId = ref('')
const isRestoringScroll = ref(false)
const mobileContentGestureState = ref(null)
const lastExpandedMobileSheetSnap = ref('mid')
const preservedMobileContentScrollTop = ref(0)
const shouldRestorePreservedMobileContentScroll = ref(false)
let placeHighlightDelayTimer = null
let placeHighlightClearTimer = null
let restoreScrollRafId = null
let restoreScrollNestedRafId = null

const LOAD_MORE_BOTTOM_TOLERANCE_PX = 2
const SCROLL_HIGHLIGHT_DELAY_MS = 120
const SCROLL_HIGHLIGHT_DURATION_MS = 1700
const MOBILE_SHEET_PEEK_VISIBLE_PX = 64
const MOBILE_SHEET_MID_VISIBLE_RATIO = 0.4
const MOBILE_SHEET_FULL_TOP_GAP_PX = 12
const MOBILE_CONTENT_SHEET_GESTURE_THRESHOLD_PX = 6
const isInteractiveContentTarget = (target) =>
  target instanceof HTMLElement &&
  Boolean(target.closest('.place-card, button, input, textarea, a, select, [role="button"]'))

const shouldPromoteMidSheetFromContentTarget = (target) =>
  props.mobile &&
  mobileSheetSnap.value === 'mid' &&
  target instanceof HTMLElement &&
  !isInteractiveContentTarget(target)

function normalizeExpandedMobileSheetSnap(value) {
  return value === 'full' ? 'full' : 'mid'
}

function getStoredExpandedMobileSheetSnap() {
  return normalizeExpandedMobileSheetSnap(lastExpandedMobileSheetSnap.value)
}

function preserveMobileSheetContext({ snap = mobileSheetSnap.value } = {}) {
  if (!props.mobile) return
  if (snap === 'mid' || snap === 'full') {
    lastExpandedMobileSheetSnap.value = snap
  }
  preservedMobileContentScrollTop.value = getContentScrollTop()
}

function schedulePreservedMobileContentScrollRestore() {
  if (!props.mobile || isMobilePeekState.value) {
    shouldRestorePreservedMobileContentScroll.value = false
    return
  }

  const nextScrollTop = preservedMobileContentScrollTop.value
  if (nextScrollTop <= 0) {
    shouldRestorePreservedMobileContentScroll.value = false
    return
  }

  nextTick(() => {
    if (!props.mobile || isMobilePeekState.value) return

    const currentScrollTop = getContentScrollTop()
    if (Math.abs(currentScrollTop - nextScrollTop) <= 2) {
      shouldRestorePreservedMobileContentScroll.value = false
      return
    }

    restoreContentScrollTop(nextScrollTop)
    shouldRestorePreservedMobileContentScroll.value = false
  })
}

const {
  sheetTop: mobileSheetTop,
  sheetSnap: mobileSheetSnap,
  sheetDragState: mobileSheetDragState,
  pointerSessionActive: mobileSheetPointerSessionActive,
  sheetTransitionEnabled: mobileSheetTransitionEnabled,
  getFullTop: getMobileFullTop,
  getPeekTop: getMobilePeekTop,
  setSheetTop: setMobileSheetTop,
  snapTo: snapMobileSheetTo,
  getNearestSnap: getNearestMobileSheetSnap,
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
  onTap: () => {
    if (!props.mobile) return null
    if (mobileSheetSnap.value === 'peek') return getStoredExpandedMobileSheetSnap()
    if (mobileSheetSnap.value === 'mid') return 'full'
    if (mobileSheetSnap.value === 'full') return 'mid'
    return null
  },
  onTopChange: (top) => {
    emit('mobile-sheet-top-change', top)
  }
})

const showRecentCities = computed(
  () => !cityQuery.value.trim() && Array.isArray(props.recentCities) && props.recentCities.length > 0
)

const mobileSheetStyle = computed(() => {
  if (!props.mobile) return null
  return {
    top: `${mobileSheetTop.value}px`,
    transition: mobileSheetTransitionEnabled.value ? undefined : 'none'
  }
})
const isMobilePeekState = computed(() => props.mobile && mobileSheetSnap.value === 'peek')
const showMobileSearchSlot = computed(() => props.mobile && mobileSheetSnap.value !== 'full')
const isMobileContentScrollEnabled = computed(() => !props.mobile || mobileSheetSnap.value === 'full')
const showMobileMapButton = computed(() => props.mobile && mobileSheetSnap.value === 'full')

const expandMobileSheet = () => {
  if (!props.mobile || !isMobilePeekState.value) return
  snapMobileSheetTo(getStoredExpandedMobileSheetSnap(), { animate: true })
}

const toggleMobileHeadSheet = () => {
  if (!props.mobile) return
  if (mobileSheetSnap.value === 'peek') {
    snapMobileSheetTo(getStoredExpandedMobileSheetSnap(), { animate: true })
    return
  }
  if (mobileSheetSnap.value === 'mid') {
    snapMobileSheetTo('full', { animate: true })
    return
  }
  if (mobileSheetSnap.value === 'full') {
    snapMobileSheetTo('mid', { animate: true })
  }
}

const collapseMobileSheet = () => {
  if (!props.mobile) return
  if (mobileSheetSnap.value === 'peek') return
  preserveMobileSheetContext()
  snapMobileSheetTo('peek', { animate: true })
}

const returnToInitialMobileSheetPosition = () => {
  if (!props.mobile) return
  collapseMobileSheet()
}

const finishMobileContentGesture = () => {
  const gestureState = mobileContentGestureState.value
  mobileContentGestureState.value = null
  if (!gestureState || gestureState.mode !== 'sheet') return
  snapMobileSheetTo(getNearestMobileSheetSnap(mobileSheetTop.value), { animate: true })
}

const handleContentTouchStart = (event) => {
  if (!props.mobile) return
  if (mobileSheetPointerSessionActive.value) return
  const touch = event.touches?.[0]
  if (!touch) return

  mobileContentGestureState.value = {
    startY: touch.clientY,
    startSheetTop: mobileSheetTop.value,
    mode: 'scroll'
  }
}

const handleContentTouchMove = (event) => {
  if (!props.mobile) return
  if (mobileSheetPointerSessionActive.value) return
  const gestureState = mobileContentGestureState.value
  const touch = event.touches?.[0]
  if (!gestureState || !touch) return

  const deltaY = touch.clientY - gestureState.startY
  if (Math.abs(deltaY) < MOBILE_CONTENT_SHEET_GESTURE_THRESHOLD_PX) return

  const scrollTop = getContentScrollTop()
  const canExpandSheet = mobileSheetTop.value > getMobileFullTop() + 1
  const canCollapseSheet = mobileSheetTop.value < getMobilePeekTop() - 1

  if (gestureState.mode !== 'sheet') {
    const shouldExpandSheet = deltaY < 0 && canExpandSheet
    const shouldCollapseSheet = deltaY > 0 && scrollTop <= 0 && canCollapseSheet

    if (shouldExpandSheet || shouldCollapseSheet) {
      gestureState.mode = 'sheet'
      gestureState.startY = touch.clientY
      gestureState.startSheetTop = mobileSheetTop.value
      mobileSheetTransitionEnabled.value = false
    }
  }

  if (gestureState.mode !== 'sheet') return

  if (event.cancelable) {
    event.preventDefault()
  }

  const nextTop = gestureState.startSheetTop + (touch.clientY - gestureState.startY)
  setMobileSheetTop(nextTop, { animate: false })
}

const handleContentTouchEnd = () => {
  if (mobileSheetPointerSessionActive.value) return
  finishMobileContentGesture()
}

const handleContentTouchCancel = () => {
  if (mobileSheetPointerSessionActive.value) return
  finishMobileContentGesture()
}

const handleSheetClickCapture = (event) => {
  consumePendingSheetTapClick(event)
}

const handleSectionHeadClick = () => {
  if (!props.mobile) return
  toggleMobileHeadSheet()
}

const handleContentPointerDown = (event) => {
  if (!shouldPromoteMidSheetFromContentTarget(event.target)) return
  handleMobileSheetPointerDown(event)
}

const clearPlaceHighlightTimers = () => {
  if (placeHighlightDelayTimer) {
    clearTimeout(placeHighlightDelayTimer)
    placeHighlightDelayTimer = null
  }
  if (placeHighlightClearTimer) {
    clearTimeout(placeHighlightClearTimer)
    placeHighlightClearTimer = null
  }
}

const triggerPlaceScrollHighlight = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return
  clearPlaceHighlightTimers()
  highlightedPlaceId.value = ''

  placeHighlightDelayTimer = setTimeout(() => {
    highlightedPlaceId.value = normalizedPlaceId
    placeHighlightDelayTimer = null
    placeHighlightClearTimer = setTimeout(() => {
      if (highlightedPlaceId.value === normalizedPlaceId) {
        highlightedPlaceId.value = ''
      }
      placeHighlightClearTimer = null
    }, SCROLL_HIGHLIGHT_DURATION_MS)
  }, SCROLL_HIGHLIGHT_DELAY_MS)
}

const focusSearch = () => {
  if (props.mobile) {
    snapMobileSheetTo('full')
  }

  if (typeof topSearchBarEl.value?.focusSearch === 'function') {
    topSearchBarEl.value.focusSearch()
  }
}

const toggleMobileSheetFromNav = () => {
  if (!props.mobile) return

  if (mobileSheetSnap.value === 'full') {
    snapMobileSheetTo('mid', { animate: true })
    return
  }

  focusSearch()
}

const scrollToPlace = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return false

  if (props.mobile) {
    snapMobileSheetTo('mid')
  }

  const didScroll =
    typeof placeCardGridEl.value?.scrollToPlace === 'function'
      ? placeCardGridEl.value.scrollToPlace(normalizedPlaceId)
      : false

  if (!didScroll) return false
  triggerPlaceScrollHighlight(normalizedPlaceId)
  return true
}

const maybeRequestLoadMore = () => {
  const el = contentScrollEl.value
  if (!el) return
  if (!hasUserScrolled.value) return
  if (!props.hasMore || props.loading || props.loadingMore || loadMoreRequested.value) return

  const scrollHeight = Number(el.scrollHeight) || 0
  const visibleBottom = (Number(el.scrollTop) || 0) + (Number(el.clientHeight) || 0)
  const remaining = scrollHeight - visibleBottom
  if (remaining > LOAD_MORE_BOTTOM_TOLERANCE_PX) return

  loadMoreRequested.value = true
  emit('load-more')
}

const onContentScroll = () => {
  if (isRestoringScroll.value) return
  const scrollTop = getContentScrollTop()
  hasUserScrolled.value = true
  if (props.mobile && mobileSheetSnap.value !== 'peek') {
    preservedMobileContentScrollTop.value = scrollTop
  }
  emit('content-scroll', scrollTop)
  maybeRequestLoadMore()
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

const getContentScrollTop = () => {
  const el = contentScrollEl.value
  if (!el) return 0
  const scrollTop = Number(el.scrollTop)
  if (!Number.isFinite(scrollTop) || scrollTop <= 0) return 0
  return Math.max(0, Math.trunc(scrollTop))
}

const restoreContentScrollTop = (value) => {
  const el = contentScrollEl.value
  if (!el) return

  const parsed = Number(value)
  const normalized = Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0
  const maxScrollTop = Math.max(0, (Number(el.scrollHeight) || 0) - (Number(el.clientHeight) || 0))
  const nextScrollTop = Math.min(normalized, maxScrollTop)
  preservedMobileContentScrollTop.value = nextScrollTop

  isRestoringScroll.value = true
  hasUserScrolled.value = nextScrollTop > 0
  loadMoreRequested.value = false

  if (typeof el.scrollTo === 'function') {
    el.scrollTo({
      top: nextScrollTop,
      behavior: 'auto'
    })
  } else {
    el.scrollTop = nextScrollTop
  }

  clearRestoreScrollFrames()
  if (typeof requestAnimationFrame !== 'function') {
    isRestoringScroll.value = false
    return
  }

  restoreScrollRafId = requestAnimationFrame(() => {
    restoreScrollRafId = null
    restoreScrollNestedRafId = requestAnimationFrame(() => {
      restoreScrollNestedRafId = null
      isRestoringScroll.value = false
    })
  })
}

const openCityPicker = () => {
  cityPickerOpen.value = true
  cityQuery.value = String(props.cityName || '')
  emit('city-query-input', cityQuery.value)
}

const closeCityPicker = () => {
  cityPickerOpen.value = false
}

const updateCityQuery = (event) => {
  const next = String(event?.target?.value || '')
  cityQuery.value = next
  emit('city-query-input', next)
}

const clearCityQuery = () => {
  if (!cityQuery.value.trim()) {
    closeCityPicker()
    return
  }
  cityQuery.value = ''
  emit('city-query-input', '')
}

const selectCity = (cityItem) => {
  emit('select-city', cityItem)
  closeCityPicker()
}

const useCurrentLocation = () => {
  emit('use-current-location')
  closeCityPicker()
}

watch(
  () => props.cityName,
  (next) => {
    if (!cityPickerOpen.value) {
      cityQuery.value = String(next || '')
    }
  },
  { immediate: true }
)

watch(
  () => props.places,
  (nextPlaces) => {
    const normalizedPlaces = Array.isArray(nextPlaces) ? nextPlaces : []
    const liveIds = new Set(normalizedPlaces.map((item) => normalizePlaceId(item?.placeId || item?.id || '')).filter(Boolean))
    if (highlightedPlaceId.value && !liveIds.has(highlightedPlaceId.value)) {
      highlightedPlaceId.value = ''
    }
  }
)

watch(
  () => props.loadingMore,
  (isLoadingMore) => {
    if (!isLoadingMore) {
      loadMoreRequested.value = false
    }
  }
)

watch(
  () => props.hasMore,
  (hasMore) => {
    if (!hasMore) {
      loadMoreRequested.value = false
    }
  }
)

watch(
  mobileSheetSnap,
  (nextSnap, prevSnap) => {
    if (!props.mobile) return

    if (nextSnap === 'peek') {
      preserveMobileSheetContext({ snap: prevSnap })
      shouldRestorePreservedMobileContentScroll.value = preservedMobileContentScrollTop.value > 0
      return
    }

    if (nextSnap === 'mid' || nextSnap === 'full') {
      lastExpandedMobileSheetSnap.value = nextSnap
      if (prevSnap === 'peek' && shouldRestorePreservedMobileContentScroll.value) {
        schedulePreservedMobileContentScrollRestore()
        return
      }
    }

    shouldRestorePreservedMobileContentScroll.value = false
  }
)

watch(
  () => props.mobile,
  (isMobile) => {
    if (!isMobile) {
      mobileContentGestureState.value = null
      lastExpandedMobileSheetSnap.value = 'mid'
      preservedMobileContentScrollTop.value = 0
      shouldRestorePreservedMobileContentScroll.value = false
    }
  },
  { immediate: true }
)

onMounted(() => {
  startMobileBottomSheet()
})

onBeforeUnmount(() => {
  clearPlaceHighlightTimers()
  clearRestoreScrollFrames()
  isRestoringScroll.value = false
  stopMobileBottomSheet()
  finishMobileContentGesture()
})

defineExpose({
  focusSearch,
  toggleMobileSheetFromNav,
  scrollToPlace,
  collapseMobileSheet,
  getContentScrollTop,
  restoreContentScrollTop
})
</script>

<template>
  <div
    class="explore-shell"
    :class="{
      'is-mobile': props.mobile,
      'has-mobile-nav': props.mobile && props.mobileNavVisible,
      'is-mobile-peek': isMobilePeekState
    }"
  >
    <div v-if="showMobileSearchSlot" class="mobile-search-slot">
      <TopSearchBar
        ref="topSearchBarEl"
        v-model:searchQuery="searchQuery"
        :global-suggestions="globalSuggestions"
        :auto-focus="false"
        inline
        @search-input="emit('search-input')"
        @search-focus="emit('search-focus')"
        @search-blur="emit('search-blur')"
        @select-suggestion="emit('select-suggestion', $event)"
        @clear-search="emit('clear-search')"
      />
    </div>

    <section
      class="panel-surface"
      :class="{
        'is-mobile-sheet': props.mobile,
        'is-dragging': props.mobile && Boolean(mobileSheetDragState)
      }"
      :style="mobileSheetStyle"
      @click.capture="handleSheetClickCapture"
    >
      <div
        v-if="props.mobile"
        class="mobile-sheet-grabber-zone"
        @pointerdown="handleMobileSheetPointerDown"
      >
        <span class="mobile-sheet-grabber" aria-hidden="true"></span>
      </div>

      <button
        v-if="isMobilePeekState"
        type="button"
        class="mobile-peek-cta"
        data-sheet-handle="true"
        @pointerdown="handleMobileSheetPointerDown"
        @click="expandMobileSheet"
      >
        Back to explore
      </button>

      <div
        v-else
        class="explore-head"
        :class="{ 'is-mobile-head': props.mobile }"
        @pointerdown="props.mobile ? handleMobileSheetPointerDown : null"
      >
        <button
          type="button"
          class="city-btn"
          :class="{ 'is-open': cityPickerOpen }"
          @click="openCityPicker"
        >
          <span>{{ cityName }}</span>
          <span class="city-chevron" aria-hidden="true">
            <svg viewBox="0 0 12 8">
              <path d="M1.2 1.2 6 6l4.8-4.8" />
            </svg>
          </span>
        </button>
        <div
          v-if="props.mobile"
          class="mobile-head-tap-zone"
          aria-hidden="true"
          data-sheet-handle="true"
          @pointerdown="handleMobileSheetPointerDown"
          @click="toggleMobileHeadSheet"
        ></div>
        <button
          type="button"
          class="reset-all-btn"
          @click="emit('reset-explore')"
        >
          Reset all
        </button>
      </div>

      <TopSearchBar
        v-if="!props.mobile"
        ref="topSearchBarEl"
        v-model:searchQuery="searchQuery"
        :global-suggestions="globalSuggestions"
        inline
        @search-input="emit('search-input')"
        @search-focus="emit('search-focus')"
        @search-blur="emit('search-blur')"
        @select-suggestion="emit('select-suggestion', $event)"
        @clear-search="emit('clear-search')"
      />

      <div
        v-show="!isMobilePeekState"
        ref="contentScrollEl"
        class="content-scroll"
        :class="{
          'is-mobile-scroll': props.mobile,
          'has-mobile-nav': props.mobile && props.mobileNavVisible,
          'is-sheet-scroll-locked': props.mobile && !isMobileContentScrollEnabled
        }"
        @pointerdown="handleContentPointerDown"
        @scroll="onContentScroll"
        @touchstart="handleContentTouchStart"
        @touchmove="handleContentTouchMove"
        @touchend="handleContentTouchEnd"
        @touchcancel="handleContentTouchCancel"
      >
        <div
          class="section-head"
          @pointerdown="props.mobile ? handleMobileSheetPointerDown : null"
          @click="handleSectionHeadClick"
        >
          <h2 class="section-title">Discover Nearby</h2>
        </div>

        <div v-if="loading" class="state-box">Loading nearby places...</div>

        <div v-else-if="error" class="state-box state-error">
          <div>{{ error }}</div>
          <button type="button" class="retry-btn" @click="emit('retry-load')">Retry</button>
        </div>

        <div v-else-if="!places.length" class="state-box">{{ emptyStateMessage }}</div>

        <PlaceCardGrid
          v-else
          ref="placeCardGridEl"
          :places="places"
          :active-place-id="props.activePlaceId"
          :highlighted-place-id="highlightedPlaceId"
          :added-ids="props.addedIds"
          @select-card="emit('select-card', $event)"
          @card-hover-enter="emit('card-hover-enter', $event)"
          @card-hover-leave="emit('card-hover-leave', $event)"
          @add-place="emit('add-place', $event)"
          @cache-place-image="emit('cache-place-image', $event)"
        />

        <div v-if="loadingMore" class="load-more-state">Loading more places...</div>
        <div v-else-if="places.length && !loading && !hasMore" class="load-more-end">
          No more Google results in this area.
        </div>
      </div>

      <button
        v-if="showMobileMapButton"
        type="button"
        class="mobile-map-cta"
        @click="returnToInitialMobileSheetPosition"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7.5 9 5l6 2.5L20 5v11.5L15 19l-6-2.5L4 19z"></path>
          <path d="M9 5v11.5"></path>
          <path d="M15 7.5V19"></path>
        </svg>
        <span>Map</span>
      </button>
    </section>

    <div v-if="cityPickerOpen" class="city-picker-layer" @click.self="closeCityPicker">
      <section class="city-picker-sheet" role="dialog" aria-modal="true" aria-label="Choose location">
        <div class="city-search-row">
          <input
            :value="cityQuery"
            type="text"
            class="city-search-input"
            placeholder="Search location (city, region, country)"
            @input="updateCityQuery"
          />
          <button type="button" class="city-search-clear" @click="clearCityQuery">×</button>
        </div>

        <button type="button" class="city-current-btn" @click="useCurrentLocation">
          <span class="city-current-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M12 21s-6-4.65-6-9.35A6 6 0 1 1 18 11.65C18 16.35 12 21 12 21z" />
              <circle cx="12" cy="11.5" r="2.3" />
            </svg>
          </span>
          <span class="city-current-label">Use current location</span>
        </button>

        <div class="city-list-wrap">
          <div class="city-list-title">
            {{ showRecentCities ? 'Recent locations' : 'Suggested locations' }}
          </div>

          <div v-if="citySuggestionLoading" class="city-list-state">Loading locations...</div>
          <div
            v-else-if="!showRecentCities && !citySuggestions.length && cityQuery.trim()"
            class="city-list-state"
          >
            No matching location found.
          </div>

          <div v-else class="city-list">
            <button
              v-for="(item, index) in showRecentCities ? recentCities : citySuggestions"
              :key="item.id"
              type="button"
              class="city-list-item"
              @click="selectCity(item)"
            >
              <div class="city-item-thumb">
                <img
                  v-if="item.image"
                  :src="item.image"
                  :alt="item.title"
                  :loading="index < 1 ? 'eager' : 'lazy'"
                  :fetchpriority="index < 3 ? 'high' : 'auto'"
                  decoding="async"
                />
                <span v-else aria-hidden="true">{{ (item.title || '?').charAt(0) }}</span>
              </div>
              <div class="city-item-text">
                <div class="city-item-title">{{ item.title }}</div>
                <div class="city-item-subtitle">{{ item.subtitle }}</div>
              </div>
            </button>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.explore-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 14px;
  background: #f6f7f9;
  color: #111827;
  position: relative;
}

.panel-surface {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.explore-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.city-btn {
  min-width: 0;
  border: 0;
  background: transparent;
  color: #111827;
  font-size: 28px;
  font-weight: 700;
  line-height: 1;
  padding: 0;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  transition: color 120ms ease;
}

.city-btn:hover {
  color: #0f172a;
}

.reset-all-btn {
  height: 32px;
  border: 1px solid #d1d5db;
  border-radius: 999px;
  background: #ffffff;
  color: #ef4444;
  font-size: 12px;
  font-weight: 700;
  padding: 0 12px;
  position: relative;
  overflow: hidden;
  cursor: pointer;
  transition:
    background 160ms ease,
    border-color 160ms ease,
    color 160ms ease,
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 180ms ease;
}

.reset-all-btn::after {
  content: '';
  position: absolute;
  inset: -30%;
  border-radius: inherit;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.44) 0%, rgba(255, 255, 255, 0) 62%);
  opacity: 0;
  transform: scale(0.52);
  transition:
    opacity 200ms ease,
    transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.reset-all-btn:hover,
.reset-all-btn:focus-visible {
  background: #ef4444;
  border-color: #ef4444;
  color: #ffffff;
  transform: translateY(-1px);
  box-shadow: 0 10px 20px rgba(239, 68, 68, 0.26);
}

.reset-all-btn:hover::after,
.reset-all-btn:focus-visible::after {
  opacity: 0.62;
  transform: scale(1);
}

.reset-all-btn:active {
  transform: translateY(0) scale(0.94);
  box-shadow: 0 4px 10px rgba(239, 68, 68, 0.22);
}

.reset-all-btn:active::after {
  opacity: 0.82;
  transform: scale(1.28);
}

.city-chevron {
  width: 26px;
  height: 26px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition:
    transform 160ms ease,
    background-color 140ms ease,
    box-shadow 140ms ease,
    color 140ms ease;
}

.city-chevron svg {
  width: 12px;
  height: 8px;
  display: block;
}

.city-chevron path {
  fill: none;
  stroke: currentColor;
  stroke-width: 2.1;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.city-btn.is-open .city-chevron {
  transform: rotate(180deg);
}

.city-btn:hover .city-chevron,
.city-btn:focus-visible .city-chevron {
  background: #e5e7eb;
  box-shadow:
    inset 0 0 0 1px #cbd5e1,
    0 1px 1px rgba(15, 23, 42, 0.08);
  color: #0f172a;
}

.content-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-right: -14px;
  padding: 0 26px 12px 8px;
}

.section-title {
  margin: 0;
  font-size: 42px;
  color: #111827;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.state-box {
  border-radius: 16px;
  padding: 18px;
  border: 1px solid #e5e7eb;
  background: #ffffff;
  color: #374151;
  font-size: 15px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.state-error {
  border-color: #fecaca;
  background: #fff7f7;
  color: #7f1d1d;
}

.load-more-state {
  border-radius: 12px;
  padding: 10px 12px;
  font-size: 13px;
  color: #6b7280;
  text-align: center;
}

.load-more-end {
  border-radius: 12px;
  padding: 8px 12px;
  font-size: 12px;
  color: #9ca3af;
  text-align: center;
}

.retry-btn {
  align-self: flex-start;
  border: 0;
  border-radius: 999px;
  padding: 7px 12px;
  font-size: 13px;
  font-weight: 600;
  background: #111827;
  color: #ffffff;
  cursor: pointer;
}

.city-picker-layer {
  position: absolute;
  inset: 0;
  z-index: 30;
  background: rgba(17, 24, 39, 0.18);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 8px;
}

.city-picker-sheet {
  width: min(560px, 100%);
  max-height: min(520px, calc(100vh - 40px));
  border-radius: 20px;
  background: #f1f2f4;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.2);
  padding: 14px 16px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: auto;
}

.city-search-row {
  border: 1.5px solid #1f2937;
  border-radius: 999px;
  background: #ffffff;
  min-height: 48px;
  display: flex;
  align-items: center;
  padding: 0 6px 0 14px;
  gap: 6px;
}

.city-search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: #111827;
  font-size: 17px;
  line-height: 1;
  outline: none;
  font-weight: 500;
  font-family: inherit;
}

.city-search-clear {
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 50%;
  background: #d1d5db;
  color: #ffffff;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.city-current-btn {
  border: 0;
  border-radius: 10px;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0;
  cursor: pointer;
  width: fit-content;
}

.city-current-icon {
  width: 52px;
  height: 52px;
  border-radius: 10px;
  background: #e7e8ea;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.city-current-icon svg {
  width: 24px;
  height: 24px;
  fill: none;
  stroke: #111827;
  stroke-width: 1.8;
}

.city-current-label {
  font-size: 18px;
  line-height: 1;
  font-weight: 650;
  color: #111827;
}

.city-list-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.city-list-title {
  font-size: 17px;
  color: #6b7280;
}

.city-list-state {
  color: #6b7280;
  font-size: 14px;
  padding: 2px 0;
}

.city-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.city-list-item {
  border: 0;
  border-radius: 10px;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
  padding: 6px;
  cursor: pointer;
}

.city-list-item:hover {
  background: rgba(255, 255, 255, 0.7);
}

.city-item-thumb {
  width: 52px;
  height: 52px;
  border-radius: 10px;
  overflow: hidden;
  background: #cbd5e1;
  display: grid;
  place-items: center;
  color: #111827;
  font-size: 20px;
  font-weight: 700;
}

.city-item-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.city-item-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.city-item-title {
  font-size: 17px;
  color: #111827;
  font-weight: 700;
}

.city-item-subtitle {
  font-size: 14px;
  color: #111827;
  font-weight: 500;
}

.explore-shell.is-mobile {
  --mobile-bottom-offset: 34px;
  position: absolute;
  inset: 0;
  padding: 0;
  background: transparent;
  pointer-events: none;
}

.explore-shell.is-mobile.has-mobile-nav {
  --mobile-bottom-offset: 96px;
}

.mobile-search-slot {
  position: absolute;
  left: 14px;
  right: 14px;
  top: calc(env(safe-area-inset-top, 0px) + 12px);
  z-index: 14;
  padding: 0;
  pointer-events: auto;
}

.explore-shell.is-mobile .panel-surface {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  top: 22vh;
  z-index: 12;
  width: 100%;
  max-width: none;
  gap: 0;
  background: rgba(255, 255, 255, 0.96);
  border-radius: 26px 26px 0 0;
  box-shadow: 0 -18px 42px rgba(15, 23, 42, 0.18);
  backdrop-filter: blur(16px);
  overflow: hidden;
  pointer-events: auto;
  transition: top 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.explore-shell.is-mobile.is-mobile-peek .panel-surface {
  border-radius: 26px 26px 0 0;
}

.explore-shell.is-mobile .panel-surface.is-dragging {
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

.explore-head.is-mobile-head,
.content-scroll.is-mobile-scroll .section-head {
  padding: 0 18px 10px;
  touch-action: none;
}

.content-scroll.is-mobile-scroll .section-head {
  padding: 0;
}

.explore-head.is-mobile-head .city-btn {
  font-size: 18px;
  line-height: 1.15;
}

.mobile-head-tap-zone {
  flex: 1 1 auto;
  min-width: 56px;
  min-height: 30px;
  display: block;
  align-self: stretch;
  touch-action: none;
  background: transparent;
}

.explore-head.is-mobile-head .reset-all-btn {
  height: 30px;
  padding: 0 11px;
  font-size: 11px;
}

.content-scroll.is-mobile-scroll {
  margin-right: 0;
  padding: 0 18px calc(var(--mobile-bottom-offset) + env(safe-area-inset-bottom, 0px));
  gap: 14px;
  overscroll-behavior-y: contain;
  touch-action: pan-y;
}

.content-scroll.is-mobile-scroll.is-sheet-scroll-locked {
  overflow-y: hidden;
}

.mobile-map-cta {
  position: absolute;
  left: 50%;
  bottom: calc(var(--mobile-bottom-offset) + 8px);
  transform: translateX(-50%);
  z-index: 3;
  border: 0;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.96);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: 13px 20px;
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.2);
  cursor: pointer;
}

.mobile-map-cta svg {
  width: 18px;
  height: 18px;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.content-scroll.is-mobile-scroll .section-title {
  font-size: 28px;
}

.explore-shell.is-mobile .city-picker-layer {
  position: absolute;
  inset: 0;
  align-items: flex-end;
  padding: 0;
  background: rgba(15, 23, 42, 0.36);
  pointer-events: auto;
}

.explore-shell.is-mobile .city-picker-sheet {
  width: 100%;
  max-height: min(78vh, calc(100dvh - 24px));
  border-radius: 24px 24px 0 0;
  padding: 16px 16px calc(var(--mobile-bottom-offset) + env(safe-area-inset-bottom, 0px));
  box-shadow: 0 -18px 44px rgba(15, 23, 42, 0.22);
}

@media (max-width: 640px) {
  .mobile-search-slot {
    left: 12px;
    right: 12px;
  }

  .content-scroll.is-mobile-scroll .section-title {
    font-size: 24px;
  }

  .explore-head.is-mobile-head {
    padding: 0 16px 10px;
  }

  .content-scroll.is-mobile-scroll {
    padding: 0 16px calc(var(--mobile-bottom-offset) + env(safe-area-inset-bottom, 0px));
  }
}
</style>
