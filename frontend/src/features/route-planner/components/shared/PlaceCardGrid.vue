<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRetryableImageState } from '../../composables/useRetryableImageState.js'
import { normalizePlaceId } from '../../services/placesShared.js'

const props = defineProps({
  places: { type: Array, default: () => [] },
  activePlaceId: { type: String, default: '' },
  highlightedPlaceId: { type: String, default: '' },
  addedIds: { type: Array, default: () => [] },
  interactive: { type: Boolean, default: true },
  layout: { type: String, default: 'grid' },
  showNavButtons: { type: Boolean, default: false }
})

const emit = defineEmits([
  'select-card',
  'card-hover-enter',
  'card-hover-leave',
  'add-place',
  'cache-place-image'
])

const scrollViewportEl = ref(null)
const placeCardElementsById = new Map()
const canScrollPrev = ref(false)
const canScrollNext = ref(false)
let resizeObserver = null
const {
  getImageRenderKey,
  getImageStatus,
  markImageError,
  markImageLoad,
  shouldRenderImage,
  shouldShowFallback,
  shouldShowLoading,
  syncEntries
} = useRetryableImageState()

const normalizedActivePlaceId = computed(() => normalizePlaceId(props.activePlaceId || ''))
const normalizedHighlightedPlaceId = computed(() => normalizePlaceId(props.highlightedPlaceId || ''))
const addedIdSet = computed(() => new Set(props.addedIds.map((value) => normalizePlaceId(value || '')).filter(Boolean)))
const isHorizontalLayout = computed(() => props.layout === 'horizontal')
const showHorizontalNav = computed(
  () => isHorizontalLayout.value && props.showNavButtons && (Array.isArray(props.places) ? props.places.length : 0) > 1
)

const getCardPlaceId = (card) => normalizePlaceId(card?.placeId || card?.id || '')

const getCardImageUrl = (card) => String(card?.image || '').trim()

const getCardImageKey = (card) => {
  const imageUrl = getCardImageUrl(card)
  if (!imageUrl) return ''
  const placeId = getCardPlaceId(card)
  if (placeId) return `${placeId}::${imageUrl}`
  return imageUrl
}

watch(
  () => props.places,
  (nextPlaces) => {
    const normalizedPlaces = Array.isArray(nextPlaces) ? nextPlaces : []
    const liveIds = new Set(
      normalizedPlaces
        .map((item) => getCardPlaceId(item))
        .filter(Boolean)
    )
    for (const cachedId of placeCardElementsById.keys()) {
      if (!liveIds.has(cachedId)) {
        placeCardElementsById.delete(cachedId)
      }
    }
    syncEntries(normalizedPlaces.map((item) => ({
      key: getCardImageKey(item),
      url: getCardImageUrl(item)
    })))
  },
  { immediate: true }
)

const registerCardElement = (card, element) => {
  const placeId = getCardPlaceId(card)
  if (!placeId) return
  if (element instanceof HTMLElement) {
    placeCardElementsById.set(placeId, element)
    return
  }
  placeCardElementsById.delete(placeId)
}

const scrollToPlace = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return false
  const targetCard = placeCardElementsById.get(normalizedPlaceId)
  if (!targetCard) return false
  targetCard.scrollIntoView({
    behavior: 'smooth',
    block: isHorizontalLayout.value ? 'nearest' : 'center',
    inline: isHorizontalLayout.value ? 'center' : 'nearest'
  })
  return true
}

const updateHorizontalNavState = () => {
  if (!showHorizontalNav.value) {
    canScrollPrev.value = false
    canScrollNext.value = false
    return
  }

  const viewport = scrollViewportEl.value
  if (!(viewport instanceof HTMLElement)) {
    canScrollPrev.value = false
    canScrollNext.value = false
    return
  }

  const maxScrollLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth)
  const scrollLeft = Math.max(0, viewport.scrollLeft)
  canScrollPrev.value = scrollLeft > 6
  canScrollNext.value = maxScrollLeft - scrollLeft > 6
}

const queueHorizontalNavStateUpdate = () => {
  nextTick(() => {
    updateHorizontalNavState()
  })
}

const handleViewportScroll = () => {
  updateHorizontalNavState()
}

const scrollHorizontalViewport = (direction = 1) => {
  if (!showHorizontalNav.value) return
  const viewport = scrollViewportEl.value
  if (!(viewport instanceof HTMLElement)) return

  const distance = Math.max(280, Math.round(viewport.clientWidth * 0.82)) * (direction < 0 ? -1 : 1)
  viewport.scrollBy({
    left: distance,
    behavior: 'smooth'
  })
}

const formatReviewCount = (value) => {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return 'No reviews'
  if (numeric >= 1000) {
    const compact = `${(numeric / 1000).toFixed(1)}`.replace(/\.0$/, '')
    return `${compact}k reviews`
  }
  return `${Math.trunc(numeric)} reviews`
}

const isAdded = (card) => addedIdSet.value.has(getCardPlaceId(card))

const handleSelectCard = (card) => {
  if (!props.interactive) return
  emit('select-card', card)
}

const handleAddPlace = (card) => {
  emit('add-place', card)
}

const handleMouseenter = (card) => {
  if (!props.interactive) return
  emit('card-hover-enter', card)
}

const handleMouseleave = (card) => {
  if (!props.interactive) return
  emit('card-hover-leave', card)
}


const isCardImageLoaded = (card) => {
  const imageKey = getCardImageKey(card)
  const imageUrl = getCardImageUrl(card)
  return getImageStatus(imageKey, imageUrl) === 'loaded'
}

const shouldRenderCardImage = (card) => {
  const imageKey = getCardImageKey(card)
  const imageUrl = getCardImageUrl(card)
  return shouldRenderImage(imageKey, imageUrl)
}

const shouldShowCardImageLoading = (card) => {
  const imageKey = getCardImageKey(card)
  const imageUrl = getCardImageUrl(card)
  return shouldShowLoading(imageKey, imageUrl)
}

const shouldShowCardImageFallback = (card) => {
  const imageKey = getCardImageKey(card)
  const imageUrl = getCardImageUrl(card)
  return shouldShowFallback(imageKey, imageUrl)
}

const getCardImageLoadingLabel = (card) => {
  const imageKey = getCardImageKey(card)
  const imageUrl = getCardImageUrl(card)
  return getImageStatus(imageKey, imageUrl) === 'retrying' ? 'Retrying image...' : 'Loading image...'
}

const handleCardImageError = (card) => {
  const imageKey = getCardImageKey(card)
  const imageUrl = getCardImageUrl(card)
  if (!imageKey || !imageUrl) return
  markImageError(imageKey, imageUrl)
  updateHorizontalNavState()
}

const handleCardImageLoad = (card) => {
  const imageKey = getCardImageKey(card)
  const imageUrl = getCardImageUrl(card)
  if (!imageKey || !imageUrl) return
  markImageLoad(imageKey, imageUrl)
  updateHorizontalNavState()
  emit('cache-place-image', imageUrl)
}

watch(
  [() => props.places, () => props.layout, () => props.showNavButtons],
  () => {
    queueHorizontalNavStateUpdate()
  },
  { immediate: true }
)

onMounted(() => {
  queueHorizontalNavStateUpdate()

  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => {
      updateHorizontalNavState()
    })
    if (scrollViewportEl.value instanceof HTMLElement) {
      resizeObserver.observe(scrollViewportEl.value)
    }
  }
})

onBeforeUnmount(() => {
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  placeCardElementsById.clear()
})

defineExpose({
  scrollToPlace
})
</script>

<template>
  <div
    :class="[
      'place-card-grid-shell',
      {
        'is-horizontal': isHorizontalLayout,
        'has-nav': showHorizontalNav
      }
    ]"
  >
    <button
      v-if="showHorizontalNav"
      type="button"
      class="place-card-nav place-card-nav-prev"
      :disabled="!canScrollPrev"
      aria-label="Scroll recommendations left"
      @click="scrollHorizontalViewport(-1)"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M14.5 5.5 8 12l6.5 6.5"></path>
      </svg>
    </button>

    <div
      ref="scrollViewportEl"
      :class="[
        'place-card-grid',
        {
          'is-horizontal': isHorizontalLayout
        }
      ]"
      @scroll="handleViewportScroll"
    >
    <article
      v-for="(card, index) in places"
      :key="card.id"
      :ref="(el) => registerCardElement(card, el)"
      :data-place-id="getCardPlaceId(card)"
      :class="[
        'place-card',
        {
          'is-active': normalizedActivePlaceId === getCardPlaceId(card),
          'is-scroll-highlighted': normalizedHighlightedPlaceId === getCardPlaceId(card),
          'is-static': !interactive
        }
      ]"
      @click="handleSelectCard(card)"
      @mouseenter="handleMouseenter(card)"
      @mouseleave="handleMouseleave(card)"
    >
      <div class="card-media">
        <img
          v-if="shouldRenderCardImage(card)"
          :key="getImageRenderKey(getCardImageKey(card), getCardImageUrl(card))"
          :class="['card-media-image', { 'is-loaded': isCardImageLoaded(card) }]"
          :src="card.image"
          :alt="card.title"
          :loading="index < 2 ? 'eager' : 'lazy'"
          :fetchpriority="index < 4 ? 'high' : 'auto'"
          decoding="async"
          @load="handleCardImageLoad(card)"
          @error="handleCardImageError(card)"
        />
        <div v-if="shouldShowCardImageLoading(card)" class="card-media-loading" aria-hidden="true">
          <span class="card-media-loading-chip">{{ getCardImageLoadingLabel(card) }}</span>
        </div>
        <div v-if="shouldShowCardImageFallback(card)" class="card-media-placeholder" aria-hidden="true">No image</div>
        <div class="media-actions">
          <button
            type="button"
            :class="{ 'is-added': isAdded(card) }"
            :aria-label="isAdded(card) ? 'Manage trip save' : 'Save to trip'"
            :title="isAdded(card) ? 'Manage trip save' : 'Save to trip'"
            @click.stop="handleAddPlace(card)"
          >
            <svg v-if="isAdded(card)" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m5.2 12.6 4.4 4.2 9.2-10"></path>
            </svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14"></path>
              <path d="M5 12h14"></path>
            </svg>
          </button>
        </div>
      </div>
      <div class="card-body">
        <div class="card-title-row">
          <div class="card-title">{{ card.title }}</div>
          <div v-if="card.rating != null" class="card-rating">
            {{ card.rating.toFixed(1) }} ({{ formatReviewCount(card.reviews) }})
          </div>
        </div>
        <div class="card-type">{{ card.type || 'Attraction' }}</div>
        <div class="card-location">{{ card.location || 'Address unavailable' }}</div>
      </div>
    </article>
    </div>

    <button
      v-if="showHorizontalNav"
      type="button"
      class="place-card-nav place-card-nav-next"
      :disabled="!canScrollNext"
      aria-label="Scroll recommendations right"
      @click="scrollHorizontalViewport(1)"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9.5 5.5 16 12l-6.5 6.5"></path>
      </svg>
    </button>
  </div>
</template>

<style scoped>
.place-card-grid-shell {
  position: relative;
  --horizontal-card-width: clamp(168px, 18vw, 224px);
  --horizontal-card-gap: 16px;
  --horizontal-media-height: calc(var(--horizontal-card-width) * 0.75);
}

.place-card-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.place-card-grid.is-horizontal {
  grid-auto-flow: column;
  grid-auto-columns: var(--horizontal-card-width);
  grid-template-columns: none;
  overflow-x: auto;
  overflow-y: visible;
  overscroll-behavior-x: contain;
  padding: 6px 2px 12px;
  scroll-behavior: smooth;
  scroll-snap-type: x proximity;
  scrollbar-width: thin;
  gap: var(--horizontal-card-gap);
}

.place-card-grid.is-horizontal::-webkit-scrollbar {
  height: 8px;
}

.place-card-grid.is-horizontal::-webkit-scrollbar-thumb {
  background: rgba(148, 163, 184, 0.9);
  border-radius: 999px;
}

.place-card-grid.is-horizontal::-webkit-scrollbar-track {
  background: rgba(226, 232, 240, 0.75);
  border-radius: 999px;
}

.place-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 10px;
  cursor: pointer;
  border-radius: 24px;
  border: 1px solid #d9e1ea;
  background: #ffffff;
  color: #111827;
  transform-origin: center center;
  transition: transform 140ms ease, box-shadow 140ms ease, border-color 140ms ease;
}

.place-card-grid.is-horizontal .place-card {
  scroll-snap-align: start;
  gap: 8px;
}

.place-card:hover {
  transform: translateY(-2px);
  border-color: #9db2c8;
  box-shadow: 0 10px 22px rgba(15, 23, 42, 0.12);
}

.place-card.is-static {
  cursor: default;
}

.place-card.is-static:hover {
  transform: none;
}

.place-card.is-active {
  border-color: #0f172a;
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.18);
}

.place-card::before,
.place-card::after {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 28px;
  pointer-events: none;
  opacity: 0;
  transform: none;
  z-index: 0;
}

.place-card::before {
  border: 3px solid #0f172a;
  box-shadow:
    0 14px 32px rgba(15, 23, 42, 0.28),
    0 0 0 1px rgba(255, 255, 255, 0.95) inset;
}

.place-card > * {
  position: relative;
  z-index: 1;
}

.place-card.is-scroll-highlighted {
  z-index: 6;
  animation: place-scroll-highlight-card 520ms cubic-bezier(0.22, 1, 0.36, 1);
}

.place-card.is-scroll-highlighted::before {
  animation: place-scroll-highlight-frame 1450ms cubic-bezier(0.22, 1, 0.36, 1);
}

.place-card.is-scroll-highlighted::after {
  animation: place-scroll-highlight-ring 1450ms cubic-bezier(0.22, 1, 0.36, 1);
}

.card-media {
  position: relative;
  border-radius: 22px;
  overflow: hidden;
  aspect-ratio: 4 / 3;
  background: #d1d5db;
}

.place-card.is-scroll-highlighted .card-media {
  animation: place-scroll-highlight-media 1200ms cubic-bezier(0.22, 1, 0.36, 1);
}

.place-card.is-scroll-highlighted .card-title {
  animation: place-scroll-highlight-text 1200ms cubic-bezier(0.22, 1, 0.36, 1);
}

.card-media-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  opacity: 0;
  transition: opacity 220ms ease;
}

.card-media-image.is-loaded {
  opacity: 1;
}

.card-media-placeholder {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  color: #475569;
  font-size: 14px;
  background: linear-gradient(135deg, #cbd5e1 0%, #e2e8f0 100%);
}

.card-media-loading {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  display: flex;
  align-items: flex-end;
  padding: 10px;
  background: linear-gradient(135deg, #cbd5e1 0%, #e2e8f0 100%);
}

.card-media-loading::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(
    110deg,
    rgba(255, 255, 255, 0) 24%,
    rgba(255, 255, 255, 0.38) 50%,
    rgba(255, 255, 255, 0) 76%
  );
  transform: translateX(-120%);
  animation: place-card-image-shimmer 1.1s linear infinite;
}

.card-media-loading-chip {
  position: relative;
  z-index: 1;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.72);
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  padding: 6px 10px;
  letter-spacing: 0.01em;
}

.media-actions {
  position: absolute;
  top: 12px;
  right: 12px;
  display: flex;
  gap: 6px;
}

.media-actions button {
  width: 28px;
  height: 28px;
  border: 2px solid rgba(255, 255, 255, 0.9);
  border-radius: 999px;
  background: rgba(107, 114, 128, 0.45);
  color: #f9fafb;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transform: scale(0.93);
  transition:
    opacity 140ms ease,
    transform 140ms ease,
    background 120ms ease,
    color 120ms ease,
    border-color 120ms ease;
}

.place-card:hover .media-actions button,
.place-card:focus-within .media-actions button {
  opacity: 1;
  pointer-events: auto;
  transform: scale(1);
}

.place-card.is-static .media-actions button {
  opacity: 1;
  pointer-events: auto;
  transform: scale(1);
}

.media-actions button.is-added {
  border-color: #111827;
  background: #111827;
  color: #ffffff;
}

.media-actions button:hover,
.media-actions button:focus-visible {
  border-color: #111827;
  background: rgba(255, 255, 255, 0.96);
  color: #111827;
}

.media-actions button.is-added:hover,
.media-actions button.is-added:focus-visible {
  border-color: #111827;
  background: rgba(255, 255, 255, 0.96);
  color: #111827;
}

.media-actions button svg {
  width: 15px;
  height: 15px;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.card-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.place-card-grid.is-horizontal .card-body {
  gap: 4px;
}

.card-title-row {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
}

.card-title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 22px;
  font-weight: 700;
  color: #111827;
}

.place-card-grid.is-horizontal .card-title {
  font-size: 17px;
  line-height: 1.2;
}

.card-rating {
  max-width: 100%;
  font-size: 13px;
  color: #111827;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.place-card-grid.is-horizontal .card-rating {
  font-size: 11px;
}

.card-type,
.card-location {
  font-size: 14px;
  color: #4b5563;
}

.place-card-grid.is-horizontal .card-type,
.place-card-grid.is-horizontal .card-location {
  font-size: 12px;
  line-height: 1.35;
}

.place-card-nav {
  position: absolute;
  top: calc((var(--horizontal-media-height) / 2) - 22px);
  z-index: 8;
  width: 44px;
  height: 44px;
  border: 1px solid rgba(148, 163, 184, 0.38);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  color: #0f172a;
  box-shadow: 0 12px 24px rgba(15, 23, 42, 0.14);
  backdrop-filter: blur(8px);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    transform 140ms ease,
    box-shadow 140ms ease,
    opacity 140ms ease,
    background 140ms ease;
}

.place-card-nav:hover,
.place-card-nav:focus-visible {
  transform: translateY(-1px);
  box-shadow: 0 18px 30px rgba(15, 23, 42, 0.2);
  background: #ffffff;
}

.place-card-nav:disabled {
  opacity: 0.34;
  cursor: default;
  transform: none;
  box-shadow: 0 8px 16px rgba(15, 23, 42, 0.08);
}

.place-card-nav svg {
  width: 18px;
  height: 18px;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.place-card-nav-prev {
  left: 10px;
}

.place-card-nav-next {
  right: 10px;
}

@keyframes place-scroll-highlight-card {
  0% {
    transform: translateY(8px);
  }
  45% {
    transform: translateY(-4px);
  }
  100% {
    transform: translateY(0);
  }
}

@keyframes place-scroll-highlight-frame {
  0% {
    opacity: 0;
    transform: none;
  }
  18% {
    opacity: 1;
    transform: none;
  }
  66% {
    opacity: 1;
    transform: none;
  }
  100% {
    opacity: 0;
    transform: none;
  }
}

@keyframes place-scroll-highlight-ring {
  0% {
    opacity: 0;
    box-shadow: 0 0 0 0 rgba(17, 24, 39, 0);
    transform: none;
  }
  22% {
    opacity: 0.95;
    box-shadow: 0 0 0 6px rgba(17, 24, 39, 0.28);
    transform: none;
  }
  78% {
    opacity: 0.4;
    box-shadow: 0 0 0 18px rgba(17, 24, 39, 0.08);
    transform: none;
  }
  100% {
    opacity: 0;
    box-shadow: 0 0 0 24px rgba(17, 24, 39, 0);
    transform: none;
  }
}

@keyframes place-scroll-highlight-media {
  0% {
    transform: translateY(0);
    filter: saturate(1) contrast(1);
    box-shadow: 0 0 0 0 rgba(17, 24, 39, 0);
  }
  30% {
    transform: translateY(-2px);
    filter: saturate(1.08) contrast(1.04);
    box-shadow: 0 16px 30px rgba(17, 24, 39, 0.32);
  }
  100% {
    transform: translateY(0);
    filter: saturate(1) contrast(1);
    box-shadow: 0 0 0 0 rgba(17, 24, 39, 0);
  }
}

@keyframes place-scroll-highlight-text {
  0% {
    color: #111827;
  }
  30% {
    color: #000000;
    text-shadow: 0 1px 0 rgba(255, 255, 255, 0.65);
  }
  100% {
    color: #111827;
  }
}

@keyframes place-card-image-shimmer {
  0% {
    transform: translateX(-120%);
  }
  100% {
    transform: translateX(120%);
  }
}

@media (max-width: 900px) {
  .place-card-grid {
    grid-template-columns: 1fr;
  }

  .place-card {
    gap: 8px;
    border-radius: 20px;
  }

  .place-card::before,
  .place-card::after {
    border-radius: 24px;
  }

  .card-media {
    border-radius: 18px;
  }

  .card-body {
    gap: 4px;
  }

  .card-title {
    font-size: 18px;
    line-height: 1.2;
  }

  .card-rating {
    font-size: 11px;
  }

  .card-type,
  .card-location {
    font-size: 12px;
    line-height: 1.35;
  }

  .place-card-grid.is-horizontal {
    grid-auto-columns: minmax(192px, 64vw);
  }

  .place-card-nav {
    display: none;
  }
}

@media (hover: none), (pointer: coarse) {
  .media-actions button {
    opacity: 1;
    pointer-events: auto;
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .place-card,
  .place-card::before,
  .place-card::after,
  .place-card .card-media,
  .place-card .card-title,
  .card-media-image,
  .media-actions button,
  .card-media-loading::before {
    animation: none !important;
    transition: none !important;
  }
}
</style>
