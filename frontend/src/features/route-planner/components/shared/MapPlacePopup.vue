<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRetryableImageState } from '../../composables/useRetryableImageState.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  place: { type: Object, default: null },
  anchorEl: { type: Object, default: null },
  centered: { type: Boolean, default: false },
  isSaved: { type: Boolean, default: false },
  showGoogleActions: { type: Boolean, default: true },
  repositionKey: { type: [Number, String], default: 0 }
})

const emit = defineEmits(['close', 'save'])

const shellEl = ref(null)
const shellPlacement = ref('top')
const shellStyle = ref({
  top: '-9999px',
  left: '-9999px',
  '--popup-arrow-left': '50%'
})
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

const resolvePlaceTitle = (place = {}) =>
  String(place?.title || place?.name || place?.query || 'Recommended place').trim() || 'Recommended place'

const formatReviewCount = (value) => {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return 'No reviews'
  if (numeric >= 1000) {
    const compact = `${(numeric / 1000).toFixed(1)}`.replace(/\.0$/, '')
    return `${compact}k reviews`
  }
  return `${Math.trunc(numeric)} reviews`
}

const ratingLabel = computed(() => {
  const numeric = Number(props.place?.rating)
  if (!Number.isFinite(numeric)) return ''
  return `${numeric.toFixed(1)} · ${formatReviewCount(props.place?.reviews)}`
})
const placeImageUrl = computed(() => String(props.place?.image || '').trim())
const placeImageKey = computed(() => {
  const baseKey = String(props.place?.placeId || props.place?.id || resolvePlaceTitle(props.place)).trim()
  return baseKey ? `${baseKey}::popup` : ''
})
const shouldRenderPlaceImage = computed(() => shouldRenderImage(placeImageKey.value, placeImageUrl.value))
const shouldShowPlaceImageLoading = computed(() => shouldShowLoading(placeImageKey.value, placeImageUrl.value))
const shouldShowPlaceImageFallback = computed(() => shouldShowFallback(placeImageKey.value, placeImageUrl.value))
const placeImageLoadingLabel = computed(() =>
  getImageStatus(placeImageKey.value, placeImageUrl.value) === 'retrying' ? 'Retrying image...' : 'Loading image...'
)

const searchQuery = computed(() => resolvePlaceTitle(props.place))

const googleSearchUrl = computed(() => {
  if (!searchQuery.value) return ''
  return `https://www.google.com/search?q=${encodeURIComponent(searchQuery.value)}`
})

const googleMapsUrl = computed(() => {
  const query = searchQuery.value
  if (!query) return ''
  const normalizedPlaceId = String(props.place?.placeId || props.place?.id || '')
    .replace(/^places\//, '')
    .trim()
  const queryParam = `query=${encodeURIComponent(query)}`
  const placeParam = normalizedPlaceId
    ? `&query_place_id=${encodeURIComponent(normalizedPlaceId)}`
    : ''
  return `https://www.google.com/maps/search/?api=1&${queryParam}${placeParam}`
})

const resolveAnchorRect = () => {
  const anchor = props.anchorEl
  if (!(anchor instanceof HTMLElement)) return null
  return anchor.getBoundingClientRect()
}

const updatePosition = () => {
  if (!props.open) return

  const shell = shellEl.value
  if (!(shell instanceof HTMLElement)) return

  if (props.centered) {
    shellPlacement.value = 'center'
    shellStyle.value = {
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      '--popup-arrow-left': '50%'
    }
    return
  }

  const anchorRect = resolveAnchorRect()
  if (!anchorRect) return

  const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0
  const shellWidth = shell.offsetWidth || 340
  const shellHeight = shell.offsetHeight || 440
  const gutter = 12
  const gap = 14

  const preferredLeft = anchorRect.left + (anchorRect.width / 2) - (shellWidth / 2)
  const maxLeft = Math.max(gutter, viewportWidth - shellWidth - gutter)
  const left = Math.min(Math.max(gutter, preferredLeft), maxLeft)

  const spaceAbove = anchorRect.top - gutter
  const spaceBelow = viewportHeight - anchorRect.bottom - gutter
  let placement = 'top'
  let top = anchorRect.top - shellHeight - gap

  if (spaceAbove < shellHeight + gap && spaceBelow > spaceAbove) {
    placement = 'bottom'
    top = anchorRect.bottom + gap
  }

  const maxTop = Math.max(gutter, viewportHeight - shellHeight - gutter)
  top = Math.min(Math.max(gutter, top), maxTop)

  const arrowLeft = Math.min(
    Math.max(24, anchorRect.left + (anchorRect.width / 2) - left),
    Math.max(24, shellWidth - 24)
  )

  shellPlacement.value = placement
  shellStyle.value = {
    top: `${top}px`,
    left: `${left}px`,
    transform: 'none',
    '--popup-arrow-left': `${arrowLeft}px`
  }
}

const handleViewportChange = () => {
  if (!props.open) return
  updatePosition()
}

const handleGlobalPointerDown = (event) => {
  if (!props.open || !(event.target instanceof Node)) return

  const shell = shellEl.value
  if (shell instanceof HTMLElement && shell.contains(event.target)) return

  const anchor = props.anchorEl
  if (anchor instanceof HTMLElement && anchor.contains(event.target)) return

  emit('close')
}

const handleGlobalKeydown = (event) => {
  if (!props.open || event.key !== 'Escape') return
  emit('close')
}

const handleMediaLoad = () => {
  if (placeImageKey.value && placeImageUrl.value) {
    markImageLoad(placeImageKey.value, placeImageUrl.value)
  }
  updatePosition()
}

const handleMediaError = () => {
  if (placeImageKey.value && placeImageUrl.value) {
    markImageError(placeImageKey.value, placeImageUrl.value)
  }
  updatePosition()
}

watch(
  () => [props.open, props.place, props.anchorEl, props.repositionKey, placeImageUrl.value],
  ([open]) => {
    window.removeEventListener('scroll', handleViewportChange, true)
    window.removeEventListener('resize', handleViewportChange)
    window.removeEventListener('pointerdown', handleGlobalPointerDown, true)
    window.removeEventListener('keydown', handleGlobalKeydown)

    if (!open) {
      syncEntries([])
      return
    }

    syncEntries([
      {
        key: placeImageKey.value,
        url: placeImageUrl.value
      }
    ])

    nextTick(() => {
      updatePosition()
    })

    window.addEventListener('scroll', handleViewportChange, true)
    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('pointerdown', handleGlobalPointerDown, true)
    window.addEventListener('keydown', handleGlobalKeydown)
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  window.removeEventListener('scroll', handleViewportChange, true)
  window.removeEventListener('resize', handleViewportChange)
  window.removeEventListener('pointerdown', handleGlobalPointerDown, true)
  window.removeEventListener('keydown', handleGlobalKeydown)
})
</script>

<template>
  <Teleport to="body">
    <section
      v-if="open && place"
      ref="shellEl"
      class="map-place-popup"
      :data-placement="shellPlacement"
      :style="shellStyle"
      role="dialog"
      aria-modal="false"
      :aria-label="resolvePlaceTitle(place)"
    >
      <button
        type="button"
        class="popup-close-btn"
        aria-label="Close place popup"
        @click="emit('close')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6.5 6.5 11 11"></path>
          <path d="m17.5 6.5-11 11"></path>
        </svg>
      </button>

      <div class="popup-media">
        <img
          v-if="shouldRenderPlaceImage"
          :key="getImageRenderKey(placeImageKey, placeImageUrl)"
          :src="placeImageUrl"
          :alt="resolvePlaceTitle(place)"
          @load="handleMediaLoad"
          @error="handleMediaError"
        />
        <div v-if="shouldShowPlaceImageLoading" class="popup-media-loading" aria-hidden="true">
          <span class="popup-media-loading-chip">{{ placeImageLoadingLabel }}</span>
        </div>
        <div v-if="shouldShowPlaceImageFallback" class="popup-media-fallback" aria-hidden="true">No image</div>
      </div>

      <div class="popup-body">
        <div class="popup-head">
          <div class="popup-title-wrap">
            <h3>{{ resolvePlaceTitle(place) }}</h3>
            <div v-if="place.type" class="popup-type">{{ place.type }}</div>
          </div>
          <button
            type="button"
            class="popup-save-btn"
            :class="{ 'is-saved': isSaved }"
            :aria-label="isSaved ? 'Manage trip save' : 'Save to trip'"
            :title="isSaved ? 'Manage trip save' : 'Save to trip'"
            @click="emit('save', place)"
          >
            <svg v-if="isSaved" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m5.2 12.6 4.4 4.2 9.2-10"></path>
            </svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14"></path>
              <path d="M5 12h14"></path>
            </svg>
          </button>
        </div>

        <div v-if="ratingLabel" class="popup-rating">{{ ratingLabel }}</div>
        <div class="popup-location">{{ place.location || 'Address unavailable' }}</div>
        <p v-if="place.reason" class="popup-reason">{{ place.reason }}</p>

        <div v-if="showGoogleActions" class="popup-actions">
          <a
            v-if="googleSearchUrl"
            class="popup-action-btn"
            :href="googleSearchUrl"
            target="_blank"
            rel="noreferrer noopener"
          >
            Google Search
          </a>
          <a
            v-if="googleMapsUrl"
            class="popup-action-btn is-secondary"
            :href="googleMapsUrl"
            target="_blank"
            rel="noreferrer noopener"
          >
            Google Maps
          </a>
        </div>
      </div>
    </section>
  </Teleport>
</template>

<style scoped>
.map-place-popup {
  position: fixed;
  z-index: 110;
  width: min(360px, calc(100vw - 24px));
  border-radius: 20px;
  overflow: visible;
  border: 1px solid rgba(15, 23, 42, 0.16);
  background: #ffffff;
  color: #0f172a;
  box-shadow: 0 24px 54px rgba(15, 23, 42, 0.28);
}

.map-place-popup::after {
  content: '';
  position: absolute;
  left: calc(var(--popup-arrow-left) - 10px);
  width: 20px;
  height: 20px;
  background: #ffffff;
  border-left: 1px solid rgba(15, 23, 42, 0.12);
  border-top: 1px solid rgba(15, 23, 42, 0.12);
  transform: rotate(45deg);
}

.map-place-popup[data-placement='center']::after {
  display: none;
}

.map-place-popup[data-placement='top']::after {
  bottom: -10px;
  border-right: 0;
  border-bottom: 0;
}

.map-place-popup[data-placement='bottom']::after {
  top: -10px;
  border-right: 0;
  border-bottom: 0;
}

.popup-close-btn {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 2;
  width: 34px;
  height: 34px;
  border: 1px solid rgba(255, 255, 255, 0.82);
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.46);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    border-color 120ms ease,
    color 120ms ease,
    transform 120ms ease,
    box-shadow 120ms ease;
}

.popup-close-btn svg,
.popup-save-btn svg {
  width: 16px;
  height: 16px;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.popup-close-btn:hover,
.popup-close-btn:focus-visible {
  background: rgba(255, 255, 255, 0.96);
  border-color: rgba(15, 23, 42, 0.2);
  color: #0f172a;
  box-shadow: 0 8px 18px rgba(15, 23, 42, 0.18);
  transform: translateY(-1px);
}

.popup-close-btn:active {
  transform: scale(0.96);
  box-shadow: 0 4px 10px rgba(15, 23, 42, 0.16);
}

.popup-close-btn:focus-visible {
  outline: 2px solid rgba(15, 23, 42, 0.92);
  outline-offset: 2px;
}

.popup-media {
  position: relative;
  height: 188px;
  border-radius: 20px 20px 0 0;
  overflow: hidden;
  background: #e9eef4;
}

.popup-media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.popup-media-loading,
.popup-media-fallback {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
}

.popup-media-fallback {
  color: #64748b;
  font-size: 14px;
  font-weight: 600;
}

.popup-media-loading {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(120deg, rgba(255, 255, 255, 0) 22%, rgba(255, 255, 255, 0.54) 50%, rgba(255, 255, 255, 0) 78%),
    linear-gradient(180deg, rgba(226, 232, 240, 0.9), rgba(241, 245, 249, 0.96));
  overflow: hidden;
}

.popup-media-loading-chip {
  position: relative;
  z-index: 1;
  padding: 8px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.9);
  color: #334155;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.01em;
}

.popup-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 16px 18px;
}

.popup-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.popup-title-wrap {
  min-width: 0;
  flex: 1;
}

.popup-title-wrap h3 {
  margin: 0;
  color: #0f172a;
  font-size: 22px;
  line-height: 1.1;
}

.popup-type {
  margin-top: 6px;
  color: #475569;
  font-size: 13px;
  font-weight: 700;
}

.popup-save-btn {
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border: 1px solid rgba(15, 23, 42, 0.12);
  border-radius: 999px;
  background: #f8fafc;
  color: #0f172a;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    border-color 120ms ease,
    color 120ms ease,
    transform 120ms ease,
    box-shadow 120ms ease;
}

.popup-save-btn.is-saved {
  background: #111827;
  border-color: #111827;
  color: #ffffff;
}

.popup-save-btn:hover,
.popup-save-btn:focus-visible {
  background: #e2e8f0;
  border-color: rgba(15, 23, 42, 0.24);
  color: #0f172a;
  box-shadow: 0 10px 20px rgba(15, 23, 42, 0.1);
  transform: translateY(-1px);
}

.popup-save-btn.is-saved:hover,
.popup-save-btn.is-saved:focus-visible {
  background: #0f172a;
  border-color: #0f172a;
  color: #ffffff;
}

.popup-save-btn:active {
  transform: scale(0.96);
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.1);
}

.popup-save-btn:focus-visible {
  outline: 2px solid rgba(15, 23, 42, 0.92);
  outline-offset: 2px;
}

.popup-rating {
  color: #0f172a;
  font-size: 14px;
  font-weight: 700;
}

.popup-location {
  color: #475569;
  font-size: 14px;
  line-height: 1.45;
}

.popup-reason {
  margin: 0;
  color: #334155;
  font-size: 14px;
  line-height: 1.5;
}

.popup-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.popup-action-btn {
  min-height: 38px;
  padding: 0 14px;
  border-radius: 999px;
  background: #0f172a;
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition:
    background-color 120ms ease,
    color 120ms ease,
    transform 120ms ease,
    box-shadow 120ms ease,
    opacity 120ms ease;
}

.popup-action-btn.is-secondary {
  background: #e2e8f0;
  color: #0f172a;
}

.popup-action-btn:hover,
.popup-action-btn:focus-visible {
  transform: translateY(-1px);
  box-shadow: 0 10px 20px rgba(15, 23, 42, 0.14);
}

.popup-action-btn:hover {
  background: #020617;
}

.popup-action-btn.is-secondary:hover,
.popup-action-btn.is-secondary:focus-visible {
  background: #cbd5e1;
  color: #020617;
}

.popup-action-btn:active {
  transform: scale(0.98);
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.12);
}

.popup-action-btn:focus-visible {
  outline: 2px solid rgba(15, 23, 42, 0.92);
  outline-offset: 2px;
}

@media (max-width: 720px) {
  .map-place-popup {
    width: min(340px, calc(100vw - 18px));
  }

  .map-place-popup[data-placement='center'] {
    width: min(360px, calc(100vw - 32px));
  }

  .popup-media {
    height: 164px;
  }

  .popup-title-wrap h3 {
    font-size: 20px;
  }
}
</style>
