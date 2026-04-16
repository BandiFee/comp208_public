<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRetryableImageState } from '../../composables/useRetryableImageState.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  place: { type: Object, default: null },
  anchorEl: { type: Object, default: null },
  isSaved: { type: Boolean, default: false }
})

const emit = defineEmits(['popover-enter', 'popover-leave', 'save'])

const shellEl = ref(null)
const shellStyle = ref({
  top: '-9999px',
  left: '-9999px'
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
  const baseKey = String(props.place?.placeId || props.place?.id || props.place?.title || props.place?.name || '').trim()
  return baseKey ? `${baseKey}::inline-preview` : ''
})
const shouldRenderPlaceImage = computed(() => shouldRenderImage(placeImageKey.value, placeImageUrl.value))
const shouldShowPlaceImageLoading = computed(() => shouldShowLoading(placeImageKey.value, placeImageUrl.value))
const shouldShowPlaceImageFallback = computed(() => shouldShowFallback(placeImageKey.value, placeImageUrl.value))
const placeImageLoadingLabel = computed(() =>
  getImageStatus(placeImageKey.value, placeImageUrl.value) === 'retrying' ? 'Retrying image...' : 'Loading image...'
)

const handleFocusOut = (event) => {
  const currentTarget = event.currentTarget
  const relatedTarget = event.relatedTarget
  if (
    currentTarget &&
    typeof currentTarget.contains === 'function' &&
    relatedTarget &&
    currentTarget.contains(relatedTarget)
  ) {
    return
  }
  emit('popover-leave')
}

const resolveAnchorRect = () => {
  const anchor = props.anchorEl
  if (!(anchor instanceof HTMLElement)) return null
  return anchor.getBoundingClientRect()
}

const updatePosition = () => {
  if (!props.open) return

  const anchorRect = resolveAnchorRect()
  const shell = shellEl.value
  if (!anchorRect || !(shell instanceof HTMLElement)) return

  const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0
  const shellWidth = shell.offsetWidth || 332
  const shellHeight = shell.offsetHeight || 420
  const gutter = 12

  const preferredLeft = anchorRect.left + (anchorRect.width / 2) - (shellWidth / 2)
  const maxLeft = Math.max(gutter, viewportWidth - shellWidth - gutter)
  const left = Math.min(Math.max(gutter, preferredLeft), maxLeft)

  const hasSpaceBelow = anchorRect.bottom + gutter + shellHeight <= viewportHeight - gutter
  const top = hasSpaceBelow
    ? Math.max(gutter, anchorRect.bottom + gutter)
    : Math.max(gutter, anchorRect.top - shellHeight - gutter)

  shellStyle.value = {
    top: `${top}px`,
    left: `${left}px`
  }
}

const handleViewportChange = () => {
  if (!props.open) return
  updatePosition()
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
  () => [props.open, props.place, props.anchorEl, placeImageUrl.value],
  ([open]) => {
    window.removeEventListener('scroll', handleViewportChange, true)
    window.removeEventListener('resize', handleViewportChange)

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
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  window.removeEventListener('scroll', handleViewportChange, true)
  window.removeEventListener('resize', handleViewportChange)
})
</script>

<template>
  <Teleport to="body">
    <section
      v-if="open && place"
      ref="shellEl"
      class="chat-inline-preview-shell"
      :style="shellStyle"
      @mouseenter="emit('popover-enter')"
      @mouseleave="emit('popover-leave')"
      @focusin="emit('popover-enter')"
      @focusout="handleFocusOut"
      >
      <div class="preview-media">
        <img
          v-if="shouldRenderPlaceImage"
          :key="getImageRenderKey(placeImageKey, placeImageUrl)"
          :src="placeImageUrl"
          :alt="place.title || place.name || 'Recommended place'"
          @load="handleMediaLoad"
          @error="handleMediaError"
        />
        <div v-if="shouldShowPlaceImageLoading" class="preview-media-loading" aria-hidden="true">
          <span class="preview-media-loading-chip">{{ placeImageLoadingLabel }}</span>
        </div>
        <div v-if="shouldShowPlaceImageFallback" class="preview-media-fallback" aria-hidden="true">No image</div>
        <button
          type="button"
          class="preview-save-btn"
          :class="{ 'is-saved': isSaved }"
          :aria-label="isSaved ? 'Manage trip save' : 'Save to trip'"
          :title="isSaved ? 'Manage trip save' : 'Save to trip'"
          @click.stop="emit('save', place)"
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

      <div class="preview-body">
        <div class="preview-head">
          <h3>{{ place.title || place.name || 'Recommended place' }}</h3>
          <span v-if="ratingLabel" class="preview-rating">{{ ratingLabel }}</span>
        </div>
        <div class="preview-type">{{ place.type || 'Attraction' }}</div>
        <div class="preview-location">{{ place.location || 'Address unavailable' }}</div>
        <p v-if="place.reason" class="preview-reason">{{ place.reason }}</p>
      </div>
    </section>
  </Teleport>
</template>

<style scoped>
.chat-inline-preview-shell {
  position: fixed;
  z-index: 260;
  width: min(332px, calc(100vw - 24px));
  border-radius: 18px;
  overflow: hidden;
  border: 1px solid rgba(15, 23, 42, 0.16);
  background: #ffffff;
  box-shadow: 0 18px 48px rgba(15, 23, 42, 0.24);
}

.preview-media {
  position: relative;
  height: 222px;
  background: #eef2f7;
}

.preview-media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.preview-media-loading,
.preview-media-fallback {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
}

.preview-media-fallback {
  color: #64748b;
  font-size: 14px;
  font-weight: 600;
}

.preview-media-loading {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(120deg, rgba(255, 255, 255, 0) 22%, rgba(255, 255, 255, 0.56) 50%, rgba(255, 255, 255, 0) 78%),
    linear-gradient(180deg, rgba(226, 232, 240, 0.9), rgba(241, 245, 249, 0.96));
  overflow: hidden;
}

.preview-media-loading-chip {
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

.preview-save-btn {
  position: absolute;
  top: 14px;
  right: 14px;
  width: 34px;
  height: 34px;
  border: 2px solid rgba(255, 255, 255, 0.92);
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.42);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
}

.preview-save-btn.is-saved {
  background: #111827;
  color: #ffffff;
  border-color: #111827;
}

.preview-save-btn:hover,
.preview-save-btn:focus-visible {
  background: rgba(255, 255, 255, 0.96);
  color: #111827;
  border-color: #111827;
}

.preview-save-btn svg {
  width: 16px;
  height: 16px;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.preview-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 16px 16px 18px;
}

.preview-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.preview-head h3 {
  margin: 0;
  font-size: 22px;
  line-height: 1.15;
  color: #111827;
}

.preview-rating {
  flex-shrink: 0;
  color: #334155;
  font-size: 13px;
  font-weight: 700;
}

.preview-type {
  color: #475569;
  font-size: 13px;
  font-weight: 700;
}

.preview-location {
  color: #6b7280;
  font-size: 13px;
  line-height: 1.45;
}

.preview-reason {
  margin: 0;
  color: #1f2937;
  font-size: 14px;
  line-height: 1.55;
}

@media (max-width: 640px) {
  .chat-inline-preview-shell {
    width: min(320px, calc(100vw - 20px));
  }

  .preview-media {
    height: 192px;
  }

  .preview-head h3 {
    font-size: 20px;
  }
}
</style>
