<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import Draggable from 'vuedraggable'

const props = defineProps({
  savedPlaces: { type: Array, default: () => [] },
  selectedStartId: { type: [String, Number], default: null },
  selectedEndId: { type: [String, Number], default: null },
  hoveredPlaceId: { type: [String, Number], default: '' },
  routeSegments: { type: Array, default: () => [] },
  showTitle: { type: Boolean, default: true }
})

const emit = defineEmits([
  'clear-places',
  'remove-place',
  'segment-mode-change',
  'segment-duration-change',
  'reorder-places',
  'place-hover-enter',
  'place-hover-leave'
])

const localPlaces = ref([])
const pendingRemovePlace = ref(null)
const pendingClearAll = ref(false)
const placesSidebarEl = ref(null)
const focusedPlaceId = ref('')
const brokenPlaceImageKeys = ref(new Set())
let focusHighlightTimer = null

const getPlaceImageUrl = (place) => String(place?.image || '').trim()

const getPlaceImageKey = (place) => {
  const imageUrl = getPlaceImageUrl(place)
  if (!imageUrl) return ''
  const sourcePlaceId = String(place?.sourcePlaceId || place?.id || '').trim()
  if (sourcePlaceId) return `${sourcePlaceId}::${imageUrl}`
  return imageUrl
}

const hasPlaceImage = (place) => {
  const imageKey = getPlaceImageKey(place)
  if (!imageKey) return false
  return !brokenPlaceImageKeys.value.has(imageKey)
}

const handlePlaceImageError = (place) => {
  const imageKey = getPlaceImageKey(place)
  if (!imageKey || brokenPlaceImageKeys.value.has(imageKey)) return
  const nextBrokenKeys = new Set(brokenPlaceImageKeys.value)
  nextBrokenKeys.add(imageKey)
  brokenPlaceImageKeys.value = nextBrokenKeys
}

const pruneBrokenPlaceImageKeys = (places = localPlaces.value) => {
  if (!brokenPlaceImageKeys.value.size) return
  const validKeys = new Set((Array.isArray(places) ? places : []).map((place) => getPlaceImageKey(place)).filter(Boolean))
  const nextBrokenKeys = new Set([...brokenPlaceImageKeys.value].filter((key) => validKeys.has(key)))
  if (nextBrokenKeys.size === brokenPlaceImageKeys.value.size) return
  brokenPlaceImageKeys.value = nextBrokenKeys
}

watch(
  () => props.savedPlaces,
  (value) => {
    localPlaces.value = Array.isArray(value) ? [...value] : []
    if (!localPlaces.value.length) {
      pendingClearAll.value = false
    }
    if (
      pendingRemovePlace.value?.id &&
      !localPlaces.value.some((place) => String(place?.id || '') === String(pendingRemovePlace.value.id))
    ) {
      pendingRemovePlace.value = null
    }
    pruneBrokenPlaceImageKeys(localPlaces.value)
  },
  { immediate: true, deep: true }
)

const requestRemovePlace = (place) => {
  if (!place?.id) return
  pendingRemovePlace.value = {
    id: place.id,
    label: String(place.label || 'Location')
  }
}

const cancelRemovePlace = () => {
  pendingRemovePlace.value = null
}

const confirmRemovePlace = () => {
  if (!pendingRemovePlace.value?.id) return
  const deletingId = pendingRemovePlace.value.id
  emit('remove-place', deletingId)
  localPlaces.value = localPlaces.value.filter((place) => place.id !== deletingId)
  pendingRemovePlace.value = null
}

const requestClearAll = () => {
  if (!localPlaces.value.length) return
  pendingClearAll.value = true
}

const cancelClearAll = () => {
  pendingClearAll.value = false
}

const confirmClearAll = () => {
  if (!localPlaces.value.length) {
    pendingClearAll.value = false
    return
  }
  emit('clear-places')
  localPlaces.value = []
  pendingClearAll.value = false
}

const getSegmentKey = (fromPlace, toPlace) => `${fromPlace?.id || ''}__${toPlace?.id || ''}`

const getSegmentIndex = (segments, key) =>
  segments.findIndex((segment) => segment.key === key)

const getSegmentMode = (segments, key) =>
  segments.find((segment) => segment.key === key)?.mode || 'DRIVING'

const getSegmentDurationMinutes = (segments, key) =>
  segments.find((segment) => segment.key === key)?.durationMinutes ?? ''

const getSegmentError = (segments, key) =>
  segments.find((segment) => segment.key === key)?.error || ''

const draggingActive = ref(false)
const releaseEffectPlaceId = ref('')
let releaseEffectTimer = null
let buttonReorderVisibilityTimer = null
const BUTTON_REORDER_FLIP_TRANSITION = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)'
const BUTTON_REORDER_VISIBILITY_TOLERANCE_PX = 2
const BUTTON_REORDER_SCROLL_SAFE_ZONE_PX = 56
const BUTTON_REORDER_VISIBILITY_FOLLOW_UP_DELAY_MS = 220
const EDGE_AUTO_SCROLL_ZONE = 84
const EDGE_AUTO_SCROLL_MAX_STEP = 18
const dragPointerY = ref(null)
let dragAutoScrollRaf = null
let dragPointerListenersAttached = false

const triggerReleaseEffect = (placeId) => {
  if (!placeId) return
  releaseEffectPlaceId.value = String(placeId)
  if (releaseEffectTimer) {
    clearTimeout(releaseEffectTimer)
  }
  releaseEffectTimer = setTimeout(() => {
    releaseEffectPlaceId.value = ''
    releaseEffectTimer = null
  }, 320)
}

const handleDragChange = (event) => {
  if (!event?.moved) return
  const fromIndex = Number(event.moved.oldIndex)
  const toIndex = Number(event.moved.newIndex)
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex) || fromIndex === toIndex) return
  emit('reorder-places', { fromIndex, toIndex })
  triggerReleaseEffect(event.moved.element?.id)
}

const movePlaceByButton = (index, delta) => {
  const fromIndex = Number(index)
  const offset = Number(delta)
  if (!Number.isInteger(fromIndex) || !Number.isInteger(offset)) return
  if (draggingActive.value) return

  const toIndex = fromIndex + offset
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= localPlaces.value.length ||
    toIndex >= localPlaces.value.length
  ) {
    return
  }

  const beforeRects = capturePlaceItemRects()
  const updated = [...localPlaces.value]
  const [moved] = updated.splice(fromIndex, 1)
  if (!moved) return
  updated.splice(toIndex, 0, moved)
  localPlaces.value = updated
  void animateButtonReorderWithFlip(beforeRects)
  void ensureButtonReorderedPlaceVisible(moved.id)

  emit('reorder-places', { fromIndex, toIndex })
  triggerReleaseEffect(moved.id)
}

const capturePlaceItemRects = () => {
  const rects = new Map()
  const itemNodes = placesSidebarEl.value?.querySelectorAll?.('.place-item[data-place-id]')
  if (!itemNodes?.length) return rects
  for (const node of itemNodes) {
    if (!(node instanceof HTMLElement)) continue
    const placeId = String(node.dataset.placeId || '').trim()
    if (!placeId) continue
    rects.set(placeId, node.getBoundingClientRect())
  }
  return rects
}

const animateButtonReorderWithFlip = async (beforeRects = new Map()) => {
  if (!(beforeRects instanceof Map) || !beforeRects.size) return
  await nextTick()
  const itemNodes = placesSidebarEl.value?.querySelectorAll?.('.place-item[data-place-id]')
  if (!itemNodes?.length) return

  const movingNodes = []
  for (const node of itemNodes) {
    if (!(node instanceof HTMLElement)) continue
    const placeId = String(node.dataset.placeId || '').trim()
    if (!placeId || !beforeRects.has(placeId)) continue
    const previousRect = beforeRects.get(placeId)
    const nextRect = node.getBoundingClientRect()
    const deltaY = previousRect.top - nextRect.top
    if (Math.abs(deltaY) < 1) continue

    node.style.transition = 'none'
    node.style.transform = `translateY(${deltaY}px)`
    node.style.willChange = 'transform'
    movingNodes.push(node)
  }

  if (!movingNodes.length) return

  requestAnimationFrame(() => {
    for (const node of movingNodes) {
      node.style.transition = BUTTON_REORDER_FLIP_TRANSITION
      node.style.transform = ''
      const cleanup = () => {
        node.style.transition = ''
        node.style.transform = ''
        node.style.willChange = ''
      }
      node.addEventListener('transitionend', cleanup, { once: true })
    }
  })
}

const getClientYFromEvent = (event) => {
  const touches = event?.touches
  if (touches?.length) {
    return Number(touches[0]?.clientY)
  }
  return Number(event?.clientY)
}

const getPlacesListElement = () =>
  placesSidebarEl.value?.querySelector?.('.places-list') || null

const canElementScrollY = (element) => {
  if (!(element instanceof HTMLElement)) return false
  if ((Number(element.scrollHeight) || 0) <= (Number(element.clientHeight) || 0) + 1) return false
  const overflowY = String(window.getComputedStyle(element).overflowY || '').toLowerCase()
  return overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay'
}

const getNearestScrollableAncestor = (element) => {
  let current = element?.parentElement || null
  while (current && current !== document.body) {
    if (canElementScrollY(current)) {
      return current
    }
    current = current.parentElement
  }
  return getPlacesListElement()
}

const getScrollableViewportRect = (element) => {
  if (!(element instanceof HTMLElement)) {
    return {
      top: 0,
      bottom: window.innerHeight || 0
    }
  }
  return element.getBoundingClientRect()
}

const findPlaceCardElementById = (placeId) => {
  const normalizedPlaceId = String(placeId || '').trim()
  if (!normalizedPlaceId || !placesSidebarEl.value) return null

  const cardEls = placesSidebarEl.value.querySelectorAll('.place-card[data-place-id]')
  return (
    [...cardEls].find(
      (node) => String(node?.dataset?.placeId || '').trim() === normalizedPlaceId
    ) || null
  )
}

const syncReorderedPlaceCardVisibility = (placeId) => {
  const normalizedPlaceId = String(placeId || '').trim()
  if (!normalizedPlaceId) return

  const targetEl = findPlaceCardElementById(normalizedPlaceId)
  if (!targetEl) return

  const scrollContainer = getNearestScrollableAncestor(targetEl)
  const containerRect = getScrollableViewportRect(scrollContainer)
  const targetRect = targetEl.getBoundingClientRect()
  const isComfortablyVisible =
    targetRect.top >= containerRect.top + BUTTON_REORDER_SCROLL_SAFE_ZONE_PX &&
    targetRect.bottom <= containerRect.bottom - BUTTON_REORDER_SCROLL_SAFE_ZONE_PX
  const isStrictlyVisible =
    targetRect.top >= containerRect.top + BUTTON_REORDER_VISIBILITY_TOLERANCE_PX &&
    targetRect.bottom <= containerRect.bottom - BUTTON_REORDER_VISIBILITY_TOLERANCE_PX

  if (!isComfortablyVisible || !isStrictlyVisible) {
    targetEl.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
      inline: 'nearest'
    })
  }
}

const ensureButtonReorderedPlaceVisible = async (placeId) => {
  const normalizedPlaceId = String(placeId || '').trim()
  if (!normalizedPlaceId) return

  await nextTick()
  syncReorderedPlaceCardVisibility(normalizedPlaceId)
  if (buttonReorderVisibilityTimer) {
    clearTimeout(buttonReorderVisibilityTimer)
  }
  buttonReorderVisibilityTimer = setTimeout(() => {
    syncReorderedPlaceCardVisibility(normalizedPlaceId)
    buttonReorderVisibilityTimer = null
  }, BUTTON_REORDER_VISIBILITY_FOLLOW_UP_DELAY_MS)

  triggerMapFocusHighlight(normalizedPlaceId)
}

const removeDragPointerListeners = () => {
  if (!dragPointerListenersAttached) return
  dragPointerListenersAttached = false
  document.removeEventListener('pointermove', onDragPointerMove)
  document.removeEventListener('mousemove', onDragPointerMove)
  document.removeEventListener('touchmove', onDragPointerMove)
  document.removeEventListener('dragover', onDragPointerMove)
}

const stopEdgeAutoScroll = () => {
  removeDragPointerListeners()
  dragPointerY.value = null
  if (dragAutoScrollRaf != null) {
    cancelAnimationFrame(dragAutoScrollRaf)
    dragAutoScrollRaf = null
  }
}

const runEdgeAutoScrollFrame = () => {
  if (!draggingActive.value) {
    dragAutoScrollRaf = null
    return
  }

  const listEl = getPlacesListElement()
  const currentPointerY = Number(dragPointerY.value)

  if (listEl && Number.isFinite(currentPointerY)) {
    const rect = listEl.getBoundingClientRect()
    const topThreshold = rect.top + EDGE_AUTO_SCROLL_ZONE
    const bottomThreshold = rect.bottom - EDGE_AUTO_SCROLL_ZONE
    let delta = 0

    if (currentPointerY < topThreshold) {
      const ratio = Math.min(1, (topThreshold - currentPointerY) / EDGE_AUTO_SCROLL_ZONE)
      delta = -Math.ceil(ratio * EDGE_AUTO_SCROLL_MAX_STEP)
    } else if (currentPointerY > bottomThreshold) {
      const ratio = Math.min(1, (currentPointerY - bottomThreshold) / EDGE_AUTO_SCROLL_ZONE)
      delta = Math.ceil(ratio * EDGE_AUTO_SCROLL_MAX_STEP)
    }

    if (delta !== 0) {
      listEl.scrollTop += delta
    }
  }

  dragAutoScrollRaf = requestAnimationFrame(runEdgeAutoScrollFrame)
}

const startEdgeAutoScroll = () => {
  if (!dragPointerListenersAttached) {
    dragPointerListenersAttached = true
    document.addEventListener('pointermove', onDragPointerMove, { passive: true })
    document.addEventListener('mousemove', onDragPointerMove, { passive: true })
    document.addEventListener('touchmove', onDragPointerMove, { passive: true })
    document.addEventListener('dragover', onDragPointerMove)
  }
  if (dragAutoScrollRaf == null) {
    dragAutoScrollRaf = requestAnimationFrame(runEdgeAutoScrollFrame)
  }
}

const onDragPointerMove = (event) => {
  if (!draggingActive.value) return
  const clientY = getClientYFromEvent(event)
  if (!Number.isFinite(clientY)) return
  dragPointerY.value = clientY
}

const handleDragStart = (event) => {
  draggingActive.value = true
  onDragPointerMove(event?.originalEvent || event)
  startEdgeAutoScroll()
}

const handleDragEnd = () => {
  draggingActive.value = false
  stopEdgeAutoScroll()
}

const onHandleKeydown = (index, event) => {
  if (event.key === 'ArrowUp' && index > 0) {
    event.preventDefault()
    movePlaceByButton(index, -1)
  } else if (event.key === 'ArrowDown' && index < localPlaces.value.length - 1) {
    event.preventDefault()
    movePlaceByButton(index, 1)
  }
}

const isHoveredPlace = (placeId) =>
  String(props.hoveredPlaceId || '') === String(placeId || '')

const triggerMapFocusHighlight = (placeId) => {
  const normalizedPlaceId = String(placeId || '').trim()
  if (!normalizedPlaceId) return
  focusedPlaceId.value = normalizedPlaceId
  if (focusHighlightTimer) {
    clearTimeout(focusHighlightTimer)
  }
  focusHighlightTimer = setTimeout(() => {
    focusedPlaceId.value = ''
    focusHighlightTimer = null
  }, 1400)
}

const scrollToPlace = (placeId) => {
  const normalizedPlaceId = String(placeId || '').trim()
  if (!normalizedPlaceId || !placesSidebarEl.value) return

  const targetEl = findPlaceCardElementById(normalizedPlaceId)
  if (!targetEl) return

  targetEl.scrollIntoView({
    behavior: 'smooth',
    block: 'center',
    inline: 'nearest'
  })
  triggerMapFocusHighlight(normalizedPlaceId)
}

defineExpose({
  scrollToPlace
})

onBeforeUnmount(() => {
  stopEdgeAutoScroll()
  if (focusHighlightTimer) {
    clearTimeout(focusHighlightTimer)
    focusHighlightTimer = null
  }
  if (releaseEffectTimer) {
    clearTimeout(releaseEffectTimer)
    releaseEffectTimer = null
  }
  if (buttonReorderVisibilityTimer) {
    clearTimeout(buttonReorderVisibilityTimer)
    buttonReorderVisibilityTimer = null
  }
})
</script>

<template>
  <div ref="placesSidebarEl" class="places-sidebar">
    <div class="places-sidebar-header" :class="{ 'no-title': !showTitle }">
      <div v-if="showTitle" class="places-sidebar-title">Saved locations</div>
      <div class="places-sidebar-controls">
        <div class="places-sidebar-count">{{ localPlaces.length }}</div>
        <button
          type="button"
          class="secondary mini"
          :disabled="!localPlaces.length"
          @click="requestClearAll"
        >
          Clear all
        </button>
      </div>
    </div>
    <div class="places-hint">Drag cards to reorder. Select mode between cards.</div>
    <div v-if="!localPlaces.length" class="empty-state">
      No saved locations yet. Add one above.
    </div>
    <Draggable
      v-model="localPlaces"
      item-key="id"
      class="places-list"
      handle=".drag-handle"
      ghost-class="place-item-ghost"
      chosen-class="place-item-chosen"
      drag-class="place-item-drag"
      :animation="180"
      :scroll="true"
      :scroll-sensitivity="80"
      :scroll-speed="14"
      :bubble-scroll="true"
      @start="handleDragStart"
      @end="handleDragEnd"
      @change="handleDragChange"
    >
      <template #item="{ element: place, index }">
        <div
          class="place-item"
          :class="{ 'is-drag-active': draggingActive }"
          :data-place-id="String(place.id || '')"
        >
          <div
            class="place-card"
            :data-place-id="String(place.id || '')"
            :class="{
              'is-drop-release': String(place.id || '') === releaseEffectPlaceId,
              'is-map-hovered': isHoveredPlace(place.id),
              'is-map-focused': String(place.id || '') === focusedPlaceId
            }"
            @mouseenter="emit('place-hover-enter', place.id)"
            @mouseleave="emit('place-hover-leave', place.id)"
          >
            <div class="place-card-body">
              <div class="place-thumb" aria-hidden="true">
                <img
                  v-if="hasPlaceImage(place)"
                  :src="getPlaceImageUrl(place)"
                  alt=""
                  loading="lazy"
                  decoding="async"
                  @error="handlePlaceImageError(place)"
                />
                <div v-else class="place-thumb-placeholder">No image</div>
              </div>
              <div class="place-info">
                <div class="place-card-header">
                  <div class="place-title">
                    {{ place.label }}
                    <span v-if="selectedStartId === place.id" class="place-badge">Start</span>
                    <span v-if="selectedEndId === place.id" class="place-badge badge-end">End</span>
                  </div>
                  <div class="place-card-controls">
                    <button
                      type="button"
                      class="place-shift-btn shift-up-btn"
                      aria-label="Move location up"
                      data-tooltip="Move up"
                      :disabled="draggingActive || index === 0"
                      @click="movePlaceByButton(index, -1)"
                    >
                      <svg class="shift-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      class="place-shift-btn shift-down-btn"
                      aria-label="Move location down"
                      data-tooltip="Move down"
                      :disabled="draggingActive || index === localPlaces.length - 1"
                      @click="movePlaceByButton(index, 1)"
                    >
                      <svg class="shift-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 5v14m-5.5-5.5L12 19l5.5-5.5" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      class="place-remove-btn"
                      aria-label="Remove location"
                      @click="requestRemovePlace(place)"
                    >
                      ×
                    </button>
                    <div
                      class="drag-handle"
                      aria-label="Drag to reorder"
                      role="button"
                      tabindex="0"
                      @keydown="onHandleKeydown(index, $event)"
                    >
                      ⋮⋮
                    </div>
                  </div>
                </div>
                <div class="place-meta">
                  {{ place.address || 'Address not available' }}
                </div>
              </div>
            </div>
          </div>

          <div v-if="index < localPlaces.length - 1" class="segment-row">
            <div class="segment-label">
              {{ place.label || 'Start' }} → {{ localPlaces[index + 1]?.label || 'End' }}
            </div>
            <select
              class="segment-select"
              :value="getSegmentMode(routeSegments, getSegmentKey(place, localPlaces[index + 1]))"
              @change="(event) => {
                  const key = getSegmentKey(place, localPlaces[index + 1])
                  const segmentIndex = getSegmentIndex(routeSegments, key)
                  if (segmentIndex >= 0) {
                    emit('segment-mode-change', { index: segmentIndex, mode: event.target.value })
                  }
                }"
    >
              <option value="DRIVING">Driving</option>
              <option value="WALKING">Walking</option>
              <option value="BICYCLING">Bicycling</option>
              <option value="TRANSIT">Transit</option>
              <option value="FLIGHT">Flight</option>
              <option value="TRAIN">Train</option>
            </select>

            <div
              v-if="['FLIGHT', 'TRAIN'].includes(getSegmentMode(routeSegments, getSegmentKey(place, localPlaces[index + 1])))"
              class="segment-duration"
            >
              <input
                type="number"
                min="0"
                step="1"
                :value="getSegmentDurationMinutes(routeSegments, getSegmentKey(place, localPlaces[index + 1]))"
                placeholder="min"
                @change="(event) => {
                  const key = getSegmentKey(place, localPlaces[index + 1])
                  const segmentIndex = getSegmentIndex(routeSegments, key)
                  if (segmentIndex >= 0) {
                    emit('segment-duration-change', { index: segmentIndex, minutes: event.target.value })
                  }
                }"
              />
              <span class="segment-duration-unit">min</span>
            </div>

            <div
              v-if="getSegmentError(routeSegments, getSegmentKey(place, localPlaces[index + 1]))"
              class="segment-error"
            >
              {{ getSegmentError(routeSegments, getSegmentKey(place, localPlaces[index + 1])) }}
            </div>
          </div>
        </div>
      </template>
    </Draggable>

    <Teleport to="body">
      <div
        v-if="pendingRemovePlace"
        class="remove-confirm-backdrop"
        @click="cancelRemovePlace"
      >
        <div
          class="remove-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm remove location"
          @click.stop
        >
          <div class="remove-confirm-title">Remove location?</div>
          <div class="remove-confirm-body">
            <strong>{{ pendingRemovePlace.label }}</strong> will be removed from this trip.
          </div>
          <div class="remove-confirm-actions">
            <button type="button" class="confirm-btn secondary" @click="cancelRemovePlace">
              Cancel
            </button>
            <button type="button" class="confirm-btn danger" @click="confirmRemovePlace">
              Delete
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="pendingClearAll"
        class="remove-confirm-backdrop"
        @click="cancelClearAll"
      >
        <div
          class="remove-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm clear all locations"
          @click.stop
        >
          <div class="remove-confirm-title">Clear all locations?</div>
          <div class="remove-confirm-body">
            This will remove all saved locations from this trip.
          </div>
          <div class="remove-confirm-actions">
            <button type="button" class="confirm-btn secondary" @click="cancelClearAll">
              Cancel
            </button>
            <button type="button" class="confirm-btn danger" @click="confirmClearAll">
              Clear all
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.places-sidebar {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  color: #111827;
}

.places-sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.places-sidebar-header.no-title {
  justify-content: flex-end;
}

.places-sidebar-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.places-sidebar-controls .secondary.mini {
  height: 30px;
  border: 1px solid #d1d5db;
  border-radius: 999px;
  background: #ffffff;
  color: #dc2626;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 12px;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  position: relative;
  overflow: hidden;
  cursor: pointer;
  transition:
    background-color 160ms ease,
    border-color 160ms ease,
    color 160ms ease,
    opacity 140ms ease,
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 180ms ease;
}

.places-sidebar-controls .secondary.mini::after {
  content: '';
  position: absolute;
  inset: -34%;
  border-radius: inherit;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.46) 0%, rgba(255, 255, 255, 0) 62%);
  opacity: 0;
  transform: scale(0.5);
  transition:
    opacity 200ms ease,
    transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.places-sidebar-controls .secondary.mini:hover:not(:disabled),
.places-sidebar-controls .secondary.mini:focus-visible:not(:disabled) {
  background: #ef4444;
  border-color: #ef4444;
  color: #ffffff;
  transform: translateY(-1px);
  box-shadow: 0 10px 20px rgba(239, 68, 68, 0.24);
}

.places-sidebar-controls .secondary.mini:hover:not(:disabled)::after,
.places-sidebar-controls .secondary.mini:focus-visible:not(:disabled)::after {
  opacity: 0.62;
  transform: scale(1);
}

.places-sidebar-controls .secondary.mini:active:not(:disabled) {
  transform: translateY(0) scale(0.94);
  box-shadow: 0 4px 10px rgba(239, 68, 68, 0.2);
}

.places-sidebar-controls .secondary.mini:active:not(:disabled)::after {
  opacity: 0.82;
  transform: scale(1.28);
}

.places-sidebar-controls .secondary.mini:focus-visible {
  outline: 2px solid rgba(239, 68, 68, 0.22);
  outline-offset: 2px;
}

.places-sidebar-controls .secondary.mini:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.places-sidebar-title {
  font-size: 16px;
  font-weight: 700;
  color: #111827;
}

.places-sidebar-count {
  min-width: 28px;
  height: 28px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  color: #111827;
  background: #eef0f3;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 9px;
}

.places-hint {
  font-size: 12px;
  color: #6b7280;
}

.places-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
  min-height: 0;
  padding: 2px;
}

.place-item {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.place-item-ghost {
  opacity: 0.38;
}

.place-item-chosen .place-card {
  border-color: #1a73e8;
  box-shadow: 0 0 0 2px rgba(26, 115, 232, 0.18);
}

.place-item-drag .place-card {
  opacity: 0.55;
  transform: scale(0.985);
}

.place-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1px solid #e5e7eb;
  padding: 12px;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.08);
  transition:
    border-color 170ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 170ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 170ms cubic-bezier(0.22, 1, 0.36, 1);
}

.place-card.is-map-hovered {
  border-color: #94a3b8;
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.14);
  transform: translateY(-1px);
}

.place-card.is-map-focused {
  border-color: #1d4ed8;
  box-shadow: 0 0 0 2px rgba(29, 78, 216, 0.22), 0 12px 24px rgba(15, 23, 42, 0.16);
  transform: translateY(-1px);
}

.place-card-body {
  display: flex;
  align-items: stretch;
  gap: 12px;
  min-width: 0;
}

.place-info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.place-thumb {
  width: 92px;
  min-width: 92px;
  height: 72px;
  border-radius: 10px;
  overflow: hidden;
  background: #e5e7eb;
  border: 1px solid #d1d5db;
}

.place-thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.place-thumb-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  color: #6b7280;
  background:
    radial-gradient(circle at 26% 24%, rgba(255, 255, 255, 0.65) 0%, rgba(255, 255, 255, 0) 42%),
    linear-gradient(145deg, #66a6f5 0%, #77c8c8 60%, #8bd677 100%);
}

.place-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.place-card-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
}

.place-shift-btn {
  width: 26px !important;
  height: 26px !important;
  min-width: 26px;
  flex: 0 0 26px;
  padding: 0 !important;
  border-radius: 999px !important;
  border: 1px solid #cbd5e1 !important;
  background: #f8fafc !important;
  color: #334155 !important;
  font-size: 14px;
  font-weight: 800;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  position: relative;
  cursor: pointer;
  transition:
    border-color 0.14s ease,
    background-color 0.14s ease,
    color 0.14s ease,
    transform 0.14s ease,
    box-shadow 0.14s ease;
}

.shift-icon {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.place-shift-btn:hover:not(:disabled) {
  background: #e8f0ff !important;
  border-color: #3b82f6 !important;
  color: #1d4ed8 !important;
  transform: translateY(-1px);
  box-shadow: 0 5px 12px rgba(59, 130, 246, 0.26);
}

.place-shift-btn:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 1px;
}

.place-shift-btn:disabled {
  opacity: 0.42;
  color: #64748b !important;
  cursor: not-allowed;
}

.place-shift-btn::after {
  content: attr(data-tooltip);
  position: absolute;
  left: 50%;
  top: calc(100% + 8px);
  transform: translateX(-50%) translateY(-3px);
  border-radius: 999px;
  border: 1px solid rgba(17, 24, 39, 0.18);
  background: rgba(255, 255, 255, 0.98);
  color: #0f172a;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  padding: 5px 8px;
  white-space: nowrap;
  box-shadow: 0 6px 14px rgba(15, 23, 42, 0.16);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.14s ease, transform 0.14s ease;
  z-index: 4;
}

.place-shift-btn:hover:not(:disabled)::after,
.place-shift-btn:focus-visible::after {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}

.place-remove-btn {
  width: 28px !important;
  height: 28px !important;
  min-width: 28px;
  flex: 0 0 28px;
  box-sizing: border-box;
  padding: 0 !important;
  border: 0;
  border-radius: 50% !important;
  aspect-ratio: 1 / 1;
  background: #0f172a;
  color: #ffffff;
  font-size: 22px;
  font-weight: 500;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 6px 12px rgba(15, 23, 42, 0.2);
  transition: transform 0.16s ease, box-shadow 0.16s ease, background-color 0.16s ease;
}

.place-remove-btn:hover {
  background: #1e293b;
  transform: translateY(-1px);
  box-shadow: 0 10px 22px rgba(15, 23, 42, 0.3);
}

.place-remove-btn:active {
  transform: translateY(0);
}

.drag-handle {
  font-size: 18px;
  color: #9ca3af;
  cursor: grab;
  user-select: none;
}

.place-card.is-drop-release {
  animation: place-drop-release 320ms cubic-bezier(0.2, 0.85, 0.25, 1);
}

@keyframes place-drop-release {
  0% {
    transform: scale(1);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.08);
    border-color: #e5e7eb;
  }
  35% {
    transform: scale(1.02);
    box-shadow: 0 0 0 2px rgba(26, 115, 232, 0.24), 0 10px 24px rgba(26, 115, 232, 0.16);
    border-color: #1a73e8;
  }
  100% {
    transform: scale(1);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.08);
    border-color: #e5e7eb;
  }
}

.place-title {
  font-size: 14px;
  font-weight: 700;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.place-badge {
  font-size: 11px;
  background: #eef0f3;
  color: #111827;
  border-radius: 999px;
  padding: 2px 8px;
}

.badge-end {
  background: #e6f8ed;
  color: #166534;
}

.place-meta {
  font-size: 12px;
  color: #4b5563;
}

@media (max-width: 640px) {
  .places-sidebar-header {
    align-items: flex-start;
  }

  .places-sidebar-controls {
    gap: 6px;
  }

  .places-sidebar-controls .secondary.mini {
    height: 28px;
    padding: 0 10px;
    font-size: 11px;
  }

  .place-thumb {
    width: 80px;
    min-width: 80px;
    height: 64px;
  }
}

.segment-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  background: #f8fafc;
}

.segment-label {
  font-size: 12px;
  color: #374151;
  flex: 1;
}

.segment-select {
  border: 1px solid #d1d5db;
  border-radius: 10px;
  padding: 6px 8px;
  font-size: 12px;
  background: #ffffff;
}

.segment-duration {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.segment-duration input {
  width: 78px;
  border: 1px solid #d1d5db;
  border-radius: 10px;
  padding: 6px 8px;
  font-size: 12px;
  height: 32px;
}

.segment-duration-unit {
  font-size: 12px;
  color: #6b7280;
}

.segment-error {
  font-size: 11px;
  color: #b3261e;
  margin-left: auto;
}

.empty-state {
  font-size: 13px;
  color: #6b7280;
  border: 1px dashed #d1d5db;
  border-radius: 12px;
  padding: 14px;
  background: #f9fafb;
}

.remove-confirm-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.42);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  z-index: 2100;
}

.remove-confirm-modal {
  width: min(360px, 100%);
  border-radius: 14px;
  border: 1px solid #e5e7eb;
  background: #ffffff;
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.24);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.remove-confirm-title {
  font-size: 16px;
  font-weight: 700;
  color: #111827;
}

.remove-confirm-body {
  font-size: 13px;
  color: #4b5563;
  line-height: 1.45;
}

.remove-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.confirm-btn {
  height: 32px;
  border-radius: 999px;
  padding: 0 12px;
  font-size: 12px;
  font-weight: 700;
  border: 1px solid #d1d5db;
  background: #ffffff;
  color: #111827;
  cursor: pointer;
}

.confirm-btn.secondary:hover {
  background: #f3f4f6;
}

.confirm-btn.danger {
  border-color: #ef4444;
  background: #ef4444;
  color: #ffffff;
}

.confirm-btn.danger:hover {
  background: #dc2626;
  border-color: #dc2626;
}
</style>
