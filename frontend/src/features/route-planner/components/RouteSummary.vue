<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  savedPlaces: { type: Array, default: () => [] },
  routeSummary: { type: Object, default: null },
  selectedStartId: { type: [String, Number], default: null },
  selectedEndId: { type: [String, Number], default: null },
  isOptimizingRoute: { type: Boolean, default: false },
  hasDuplicatePlaces: { type: Boolean, default: false },
  optimizeError: { type: String, default: '' }
})

const emit = defineEmits([
  'show-route-details',
  'select-start',
  'select-end',
  'calculate-shortest-route'
])

const findPlaceById = (placeId) => {
  const normalizedId = String(placeId ?? '').trim()
  if (!normalizedId) return null
  return props.savedPlaces.find((place) => String(place?.id || '') === normalizedId) || null
}

const startInputValue = ref('')
const endInputValue = ref('')
const startInputFromSelection = ref(false)
const endInputFromSelection = ref(false)
const startBackspaceClearEligible = ref(false)
const endBackspaceClearEligible = ref(false)
const startDropdownOpen = ref(false)
const endDropdownOpen = ref(false)
const startSelectWrapEl = ref(null)
const endSelectWrapEl = ref(null)
const startInputEl = ref(null)
const endInputEl = ref(null)
const startDropdownStyle = ref({})
const endDropdownStyle = ref({})
let startBlurTimer = null
let endBlurTimer = null

const optimizeDisabledReason = computed(() => {
  if (props.hasDuplicatePlaces) {
    return 'Duplicate places found. Remove duplicates to calculate the recommended shortest route.'
  }
  if (props.isOptimizingRoute) {
    return 'Route calculation in progress.'
  }
  if (props.savedPlaces.length < 2) {
    return 'Add at least two places to calculate the recommended shortest route.'
  }
  return ''
})

const optimizeHelperText = computed(() => {
  if (props.isOptimizingRoute) return ''
  return optimizeDisabledReason.value
})

const canCalculateShortestRoute = computed(() => !optimizeDisabledReason.value)

const formatPlaceOptionLabel = (place) => {
  const label = String(place?.label || 'Location').trim()
  const address = String(place?.address || '').trim()
  return address ? `${label} - ${address}` : label || 'Location'
}

const getDisplayTextById = (placeId) => {
  const place = findPlaceById(placeId)
  return place ? formatPlaceOptionLabel(place) : ''
}

const normalizeSearch = (value) => String(value || '').trim().toLowerCase()

const filteredStartPlaces = computed(() => {
  const query = normalizeSearch(startInputValue.value)
  if (!query) return props.savedPlaces
  return props.savedPlaces.filter((place) =>
    formatPlaceOptionLabel(place).toLowerCase().includes(query)
  )
})

const filteredEndPlaces = computed(() => {
  const query = normalizeSearch(endInputValue.value)
  if (!query) return props.savedPlaces
  return props.savedPlaces.filter((place) =>
    formatPlaceOptionLabel(place).toLowerCase().includes(query)
  )
})

watch(
  () => props.selectedStartId,
  (nextId) => {
    const nextDisplayText = getDisplayTextById(nextId)
    startInputValue.value = nextDisplayText
    if (!nextDisplayText) {
      startInputFromSelection.value = false
      startBackspaceClearEligible.value = false
    }
  },
  { immediate: true }
)

watch(
  () => props.selectedEndId,
  (nextId) => {
    const nextDisplayText = getDisplayTextById(nextId)
    endInputValue.value = nextDisplayText
    if (!nextDisplayText) {
      endInputFromSelection.value = false
      endBackspaceClearEligible.value = false
    }
  },
  { immediate: true }
)

const getFloatingDropdownStyle = (anchorEl) => {
  if (!(anchorEl instanceof HTMLElement)) return {}
  const rect = anchorEl.getBoundingClientRect()
  const viewportWidth = window.innerWidth
  const width = Math.max(220, Math.round(rect.width))
  const maxLeft = Math.max(8, viewportWidth - width - 8)
  const left = Math.max(8, Math.min(Math.round(rect.left), maxLeft))
  const top = Math.round(rect.bottom + 6)
  return {
    top: `${top}px`,
    left: `${left}px`,
    width: `${width}px`
  }
}

const syncFloatingDropdownPosition = () => {
  if (startDropdownOpen.value) {
    startDropdownStyle.value = getFloatingDropdownStyle(startSelectWrapEl.value)
  }
  if (endDropdownOpen.value) {
    endDropdownStyle.value = getFloatingDropdownStyle(endSelectWrapEl.value)
  }
}

const refreshFloatingDropdownPosition = () => {
  if (!startDropdownOpen.value && !endDropdownOpen.value) return
  syncFloatingDropdownPosition()
}

const resolvePlaceIdFromInputText = (rawValue) => {
  const normalized = normalizeSearch(rawValue)
  if (!normalized) return null

  const exact = props.savedPlaces.find((place) => formatPlaceOptionLabel(place).toLowerCase() === normalized)
  if (exact) return exact.id

  const fuzzyMatches = props.savedPlaces.filter((place) =>
    formatPlaceOptionLabel(place).toLowerCase().includes(normalized)
  )
  if (fuzzyMatches.length === 1) {
    return fuzzyMatches[0].id
  }

  return null
}

const commitStartInput = () => {
  const normalized = normalizeSearch(startInputValue.value)
  if (!normalized) {
    startInputValue.value = ''
    startInputFromSelection.value = false
    startBackspaceClearEligible.value = false
    emit('select-start', null)
    startDropdownOpen.value = false
    return
  }

  const resolvedId = resolvePlaceIdFromInputText(startInputValue.value)
  if (!resolvedId) {
    const previousDisplayText = getDisplayTextById(props.selectedStartId)
    startInputValue.value = previousDisplayText
    startInputFromSelection.value = false
    startBackspaceClearEligible.value = false
    startDropdownOpen.value = false
    return
  }
  const nextDisplayText = getDisplayTextById(resolvedId)
  startInputValue.value = nextDisplayText
  startInputFromSelection.value = false
  startBackspaceClearEligible.value = false
  emit('select-start', resolvedId)
  startDropdownOpen.value = false
}

const commitEndInput = () => {
  const normalized = normalizeSearch(endInputValue.value)
  if (!normalized) {
    endInputValue.value = ''
    endInputFromSelection.value = false
    endBackspaceClearEligible.value = false
    emit('select-end', null)
    endDropdownOpen.value = false
    return
  }

  const resolvedId = resolvePlaceIdFromInputText(endInputValue.value)
  if (!resolvedId) {
    const previousDisplayText = getDisplayTextById(props.selectedEndId)
    endInputValue.value = previousDisplayText
    endInputFromSelection.value = false
    endBackspaceClearEligible.value = false
    endDropdownOpen.value = false
    return
  }
  const nextDisplayText = getDisplayTextById(resolvedId)
  endInputValue.value = nextDisplayText
  endInputFromSelection.value = false
  endBackspaceClearEligible.value = false
  emit('select-end', resolvedId)
  endDropdownOpen.value = false
}

const clearStartBlurTimer = () => {
  if (!startBlurTimer) return
  clearTimeout(startBlurTimer)
  startBlurTimer = null
}

const clearEndBlurTimer = () => {
  if (!endBlurTimer) return
  clearTimeout(endBlurTimer)
  endBlurTimer = null
}

const openStartDropdown = () => {
  clearStartBlurTimer()
  startDropdownOpen.value = true
  nextTick(() => {
    startDropdownStyle.value = getFloatingDropdownStyle(startSelectWrapEl.value)
  })
}

const openEndDropdown = () => {
  clearEndBlurTimer()
  endDropdownOpen.value = true
  nextTick(() => {
    endDropdownStyle.value = getFloatingDropdownStyle(endSelectWrapEl.value)
  })
}

const closeStartDropdown = () => {
  clearStartBlurTimer()
  startBlurTimer = setTimeout(() => {
    startDropdownOpen.value = false
    commitStartInput()
    startBlurTimer = null
  }, 110)
}

const closeEndDropdown = () => {
  clearEndBlurTimer()
  endBlurTimer = setTimeout(() => {
    endDropdownOpen.value = false
    commitEndInput()
    endBlurTimer = null
  }, 110)
}

const selectStartOption = (place) => {
  clearStartBlurTimer()
  if (!place) {
    startInputValue.value = ''
    startInputFromSelection.value = false
    startBackspaceClearEligible.value = false
    emit('select-start', null)
    startDropdownOpen.value = false
    return
  }
  startInputValue.value = formatPlaceOptionLabel(place)
  startInputFromSelection.value = true
  startBackspaceClearEligible.value = true
  emit('select-start', place.id)
  startDropdownOpen.value = false
}

const selectEndOption = (place) => {
  clearEndBlurTimer()
  if (!place) {
    endInputValue.value = ''
    endInputFromSelection.value = false
    endBackspaceClearEligible.value = false
    emit('select-end', null)
    endDropdownOpen.value = false
    return
  }
  endInputValue.value = formatPlaceOptionLabel(place)
  endInputFromSelection.value = true
  endBackspaceClearEligible.value = true
  emit('select-end', place.id)
  endDropdownOpen.value = false
}

const handleStartEscape = () => {
  startInputValue.value = getDisplayTextById(props.selectedStartId)
  startBackspaceClearEligible.value = false
  startDropdownOpen.value = false
}

const handleEndEscape = () => {
  endInputValue.value = getDisplayTextById(props.selectedEndId)
  endBackspaceClearEligible.value = false
  endDropdownOpen.value = false
}

const handleStartInput = () => {
  startInputFromSelection.value = false
  startBackspaceClearEligible.value = false
  openStartDropdown()
}

const handleEndInput = () => {
  endInputFromSelection.value = false
  endBackspaceClearEligible.value = false
  openEndDropdown()
}

const markStartCursorTouched = () => {
  if (!startInputFromSelection.value) return
  startBackspaceClearEligible.value = false
}

const markEndCursorTouched = () => {
  if (!endInputFromSelection.value) return
  endBackspaceClearEligible.value = false
}

const handleStartCursorMoveKey = (event) => {
  if (!startInputFromSelection.value) return
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
    return
  }
  startBackspaceClearEligible.value = false
}

const handleEndCursorMoveKey = (event) => {
  if (!endInputFromSelection.value) return
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
    return
  }
  endBackspaceClearEligible.value = false
}

const shouldClearSelectedInputOnBackspace = (event, fromSelectionFlag, inputValue) => {
  if (!fromSelectionFlag || !String(inputValue || '').length) return false
  if (!(event?.target instanceof HTMLInputElement)) return false
  const caretStart = event.target.selectionStart
  const caretEnd = event.target.selectionEnd
  return caretStart === caretEnd && caretEnd === event.target.value.length
}

const handleStartBackspace = (event) => {
  if (!startBackspaceClearEligible.value) return
  if (!shouldClearSelectedInputOnBackspace(event, startInputFromSelection.value, startInputValue.value)) return
  event.preventDefault()
  startInputValue.value = ''
  startInputFromSelection.value = false
  startBackspaceClearEligible.value = false
  emit('select-start', null)
  openStartDropdown()
}

const handleEndBackspace = (event) => {
  if (!endBackspaceClearEligible.value) return
  if (!shouldClearSelectedInputOnBackspace(event, endInputFromSelection.value, endInputValue.value)) return
  event.preventDefault()
  endInputValue.value = ''
  endInputFromSelection.value = false
  endBackspaceClearEligible.value = false
  emit('select-end', null)
  openEndDropdown()
}

const clearStartInput = () => {
  clearStartBlurTimer()
  startInputValue.value = ''
  startInputFromSelection.value = false
  startBackspaceClearEligible.value = false
  emit('select-start', null)
  startDropdownOpen.value = true
  nextTick(() => {
    startDropdownStyle.value = getFloatingDropdownStyle(startSelectWrapEl.value)
    startInputEl.value?.focus?.()
  })
}

const clearEndInput = () => {
  clearEndBlurTimer()
  endInputValue.value = ''
  endInputFromSelection.value = false
  endBackspaceClearEligible.value = false
  emit('select-end', null)
  endDropdownOpen.value = true
  nextTick(() => {
    endDropdownStyle.value = getFloatingDropdownStyle(endSelectWrapEl.value)
    endInputEl.value?.focus?.()
  })
}

watch([startDropdownOpen, endDropdownOpen], ([startOpen, endOpen]) => {
  if (!startOpen && !endOpen) return
  nextTick(syncFloatingDropdownPosition)
})

watch([startInputValue, endInputValue], () => {
  nextTick(refreshFloatingDropdownPosition)
})

onMounted(() => {
  if (typeof window === 'undefined') return
  window.addEventListener('resize', refreshFloatingDropdownPosition)
  window.addEventListener('scroll', refreshFloatingDropdownPosition, true)
})

onBeforeUnmount(() => {
  clearStartBlurTimer()
  clearEndBlurTimer()
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', refreshFloatingDropdownPosition)
    window.removeEventListener('scroll', refreshFloatingDropdownPosition, true)
  }
})
</script>

<template>
  <div class="route-summary">
    <div class="route-top">
      <div class="route-top-main">
        <div class="route-title">Planned route</div>
        <div v-if="routeSummary" class="route-top-actions">
          <div class="route-meta-inline">
            <div v-if="routeSummary.distanceText" class="route-chip">
              <span class="route-chip-label">Distance</span>
              <span class="route-chip-value">{{ routeSummary.distanceText }}</span>
            </div>
            <div v-if="routeSummary.durationText" class="route-chip">
              <span class="route-chip-label">Duration</span>
              <span class="route-chip-value">{{ routeSummary.durationText }}</span>
            </div>
            <div class="route-chip muted">
              <span class="route-chip-label">Stops</span>
              <span class="route-chip-value">{{ routeSummary.orderedLabels?.length || 0 }}</span>
            </div>
          </div>
          <button
            type="button"
            class="route-toggle-btn"
            @click="emit('show-route-details')"
          >
            Show details
          </button>
        </div>
      </div>
      <p class="route-caption">Route summary generated from your current locations.</p>
    </div>

    <div class="route-choice">
      <div class="route-choice-item">
        <div class="route-choice-label">Start</div>
        <div ref="startSelectWrapEl" class="route-select-wrap">
          <input
            ref="startInputEl"
            v-model="startInputValue"
            class="route-select route-select-input"
            type="text"
            placeholder="Auto"
            autocomplete="off"
            @focus="openStartDropdown"
            @input="handleStartInput"
            @blur="closeStartDropdown"
            @pointerdown="markStartCursorTouched"
            @select="markStartCursorTouched"
            @keydown="handleStartCursorMoveKey"
            @keydown.backspace="handleStartBackspace"
            @keydown.enter.prevent="commitStartInput"
            @keydown.esc.prevent="handleStartEscape"
          />
          <button
            v-if="startInputValue"
            type="button"
            class="route-clear-btn"
            aria-label="Clear start point"
            title="Clear"
            @pointerdown.prevent
            @click.stop="clearStartInput"
          >
            ×
          </button>
        </div>
      </div>

      <div class="route-choice-item">
        <div class="route-choice-label">End</div>
        <div ref="endSelectWrapEl" class="route-select-wrap">
          <input
            ref="endInputEl"
            v-model="endInputValue"
            class="route-select route-select-input"
            type="text"
            placeholder="Auto"
            autocomplete="off"
            @focus="openEndDropdown"
            @input="handleEndInput"
            @blur="closeEndDropdown"
            @pointerdown="markEndCursorTouched"
            @select="markEndCursorTouched"
            @keydown="handleEndCursorMoveKey"
            @keydown.backspace="handleEndBackspace"
            @keydown.enter.prevent="commitEndInput"
            @keydown.esc.prevent="handleEndEscape"
          />
          <button
            v-if="endInputValue"
            type="button"
            class="route-clear-btn"
            aria-label="Clear end point"
            title="Clear"
            @pointerdown.prevent
            @click.stop="clearEndInput"
          >
            ×
          </button>
        </div>
      </div>
    </div>

    <div class="optimize-btn-wrap">
      <button
        type="button"
        class="optimize-btn"
        :disabled="!canCalculateShortestRoute"
        :title="optimizeDisabledReason"
        @click="emit('calculate-shortest-route')"
      >
        {{ isOptimizingRoute ? 'Calculating recommended shortest route...' : 'Calculate recommended shortest route' }}
      </button>
      <p v-if="optimizeHelperText" class="optimize-helper-text">
        {{ optimizeHelperText }}
      </p>
    </div>

    <div v-if="optimizeError" class="route-note route-error">
      {{ optimizeError }}
    </div>

    <template v-if="routeSummary">
      <div class="route-order">
        {{ (routeSummary.orderedLabels || []).join(' → ') }}
      </div>

      <div v-if="routeSummary.note" class="route-note">
        {{ routeSummary.note }}
      </div>
    </template>

    <div v-else class="empty-state">
      Add at least two places to calculate the recommended shortest route.
    </div>
  </div>

  <Teleport to="body">
    <div
      v-if="startDropdownOpen"
      class="route-dropdown route-dropdown-floating"
      :style="startDropdownStyle"
    >
      <button
        type="button"
        class="route-option"
        :class="{ 'is-active': !selectedStartId }"
        @mousedown.prevent="selectStartOption(null)"
      >
        <span class="route-option-title">Auto</span>
        <span class="route-option-subtitle">Do not fix start point</span>
      </button>
      <button
        v-for="place in filteredStartPlaces"
        :key="`start-option-${String(place.id)}`"
        type="button"
        class="route-option"
        :class="{ 'is-active': String(selectedStartId || '') === String(place.id) }"
        @mousedown.prevent="selectStartOption(place)"
      >
        <span class="route-option-title">{{ place.label || 'Location' }}</span>
        <span class="route-option-subtitle">{{ place.address || 'Address not available' }}</span>
      </button>
      <div v-if="!filteredStartPlaces.length" class="route-empty">No matching location.</div>
    </div>
  </Teleport>

  <Teleport to="body">
    <div
      v-if="endDropdownOpen"
      class="route-dropdown route-dropdown-floating"
      :style="endDropdownStyle"
    >
      <button
        type="button"
        class="route-option"
        :class="{ 'is-active': !selectedEndId }"
        @mousedown.prevent="selectEndOption(null)"
      >
        <span class="route-option-title">Auto</span>
        <span class="route-option-subtitle">Do not fix end point</span>
      </button>
      <button
        v-for="place in filteredEndPlaces"
        :key="`end-option-${String(place.id)}`"
        type="button"
        class="route-option"
        :class="{ 'is-active': String(selectedEndId || '') === String(place.id) }"
        @mousedown.prevent="selectEndOption(place)"
      >
        <span class="route-option-title">{{ place.label || 'Location' }}</span>
        <span class="route-option-subtitle">{{ place.address || 'Address not available' }}</span>
      </button>
      <div v-if="!filteredEndPlaces.length" class="route-empty">No matching location.</div>
    </div>
  </Teleport>
</template>

<style scoped>
.route-summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  color: #111827;
}

.route-top {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.route-top-main {
  width: 100%;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}

.route-title {
  font-size: 16px;
  font-weight: 700;
  color: #111827;
  min-width: 0;
  flex: 1 1 auto;
}

.route-caption {
  margin: 0;
  font-size: 12px;
  line-height: 1.35;
  color: #6b7280;
}

.route-top-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex: 0 0 auto;
  min-width: 0;
  max-width: 100%;
}

.route-meta-inline {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
  max-width: 100%;
}

.route-toggle-btn {
  height: 30px;
  border: 1px solid #d1d5db;
  background: #ffffff;
  color: #111827;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  padding: 0 12px;
  cursor: pointer;
  flex: 0 0 auto;
  white-space: nowrap;
  max-width: 100%;
}

.route-toggle-btn:hover {
  background: #f3f4f6;
}

.route-choice {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  min-width: 0;
}

.route-choice-item {
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  background: #f8fafc;
  padding: 8px 10px;
  min-width: 0;
  display: grid;
  gap: 6px;
}

.route-choice-label {
  font-size: 11px;
  font-weight: 600;
  color: #6b7280;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.route-select-wrap {
  position: relative;
  isolation: isolate;
}

.route-select {
  width: 100%;
  border: 1px solid #d1d5db;
  border-radius: 10px;
  padding: 7px 34px 7px 12px;
  font-size: 12px;
  color: #111827;
  background: #ffffff;
  height: 34px;
  appearance: none;
  -webkit-appearance: none;
  -moz-appearance: none;
}

.route-select:focus {
  outline: none;
  border-color: #9ca3af;
  box-shadow: 0 0 0 3px rgba(17, 24, 39, 0.06);
}

.route-select-input {
  line-height: 1.2;
}

.route-clear-btn {
  position: absolute;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
  width: 18px;
  height: 18px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: #3b82f6;
  font-size: 18px;
  line-height: 1;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.route-clear-btn:hover {
  color: #1e3a8a;
}

.route-dropdown {
  position: fixed;
  background: #ffffff;
  border: 1px solid #d1d5db;
  border-radius: 12px;
  box-shadow: 0 12px 24px rgba(15, 23, 42, 0.15);
  max-height: 220px;
  overflow: auto;
  z-index: 240;
  padding: 4px;
}

.route-option {
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
  border-radius: 8px;
  padding: 8px 9px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  cursor: pointer;
}

.route-option:hover {
  background: #f3f4f6;
}

.route-option.is-active {
  background: #e5efff;
}

.route-option-title {
  font-size: 12px;
  font-weight: 600;
  color: #111827;
}

.route-option-subtitle {
  font-size: 11px;
  color: #6b7280;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.route-empty {
  padding: 10px;
  font-size: 12px;
  color: #6b7280;
}

.optimize-btn {
  width: 100%;
  height: 36px;
  border: 1px solid #d1d5db;
  background: #ffffff;
  color: #111827;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 700;
  padding: 0 14px;
  cursor: pointer;
}

.optimize-btn-wrap {
  display: block;
}

.optimize-helper-text {
  margin: 8px 2px 0;
  font-size: 12px;
  line-height: 1.45;
  color: #8a5a00;
}

.optimize-btn:hover:not(:disabled) {
  background: #f3f4f6;
}

.optimize-btn:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.route-chip {
  border-radius: 999px;
  border: 1px solid #e5e7eb;
  background: #ffffff;
  padding: 5px 10px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.route-chip.muted {
  background: #f8fafc;
}

.route-chip-label {
  font-size: 11px;
  color: #6b7280;
}

.route-chip-value {
  font-size: 12px;
  font-weight: 700;
  color: #111827;
}

.route-order {
  font-size: 12px;
  color: #374151;
  background: #f8fafc;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  padding: 8px 10px;
  line-height: 1.45;
}

.route-note {
  font-size: 12px;
  color: #8a5a00;
  background: #fff7e6;
  border-radius: 10px;
  border: 1px solid #fde0a8;
  padding: 8px 10px;
}

.route-error {
  color: #9f1239;
  border-color: #fecdd3;
  background: #fff1f2;
}

.empty-state {
  font-size: 13px;
  color: #6b7280;
  border: 1px dashed #d1d5db;
  border-radius: 12px;
  padding: 12px;
  background: #f9fafb;
}

@container trip-details (max-width: 520px) {
  .route-top {
    gap: 8px;
  }

  .route-top-main {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }

  .route-title {
    width: 100%;
  }

  .route-top-actions {
    width: 100%;
    justify-content: flex-start;
    align-items: stretch;
    flex-direction: column;
    gap: 8px;
  }

  .route-meta-inline {
    width: 100%;
    justify-content: flex-start;
    gap: 6px;
  }

  .route-toggle-btn {
    width: 100%;
    justify-content: center;
  }
}

@container trip-details (max-width: 340px) {
  .route-top {
    gap: 8px;
  }

  .route-top-main {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }

  .route-top-actions {
    width: 100%;
    justify-content: flex-start;
    align-items: stretch;
    flex-direction: column;
    gap: 8px;
  }

  .route-meta-inline {
    width: 100%;
    justify-content: flex-start;
    gap: 6px;
  }

  .route-toggle-btn {
    width: 100%;
  }

  .route-choice {
    grid-template-columns: 1fr;
  }
}

@container trip-details (max-width: 280px) {
  .route-chip {
    width: 100%;
    justify-content: space-between;
  }

  .route-choice-item,
  .route-order,
  .route-note,
  .empty-state {
    padding-left: 8px;
    padding-right: 8px;
  }
}

@media (max-width: 640px) {
  .route-summary {
    gap: 10px;
  }

  .route-top {
    gap: 8px;
  }

  .route-top-main {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  .route-title {
    line-height: 1.15;
  }

  .route-top-actions {
    width: 100%;
    justify-content: flex-start;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 10px;
  }

  .route-meta-inline {
    width: 100%;
    justify-content: flex-start;
    gap: 6px;
  }

  .route-toggle-btn {
    min-height: 32px;
  }

  .route-choice {
    grid-template-columns: 1fr;
  }
}
</style>
