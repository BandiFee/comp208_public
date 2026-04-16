<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMobileViewportState } from '../composables/useMobileViewportState'
import { fetchPlaceDetails } from '../services/mapsProxyApi'
import { fetchPlacesAutocomplete } from '../services/placesAutocompleteApi'
import { normalizePlaceId } from '../services/placeCoreUtils'
import { createRequestGate } from '../services/requestGate'
import {
  enrichRegionSuggestionsWithImages,
  mapRegionPredictions
} from '../composables/usePlaceSuggestionsWithImages'

const DESTINATION_SUGGEST_DEBOUNCE_MS = 280
const DESTINATION_IMAGE_CONCURRENCY = 1
const DESTINATION_IMAGE_SIZE = { maxWidth: 120, maxHeight: 120 }

const props = defineProps({
  open: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'submit'])

const tripName = ref('')
const destinationQuery = ref('')
const destinationPlaceId = ref('')
const destinationSuggestions = ref([])
const destinationLoading = ref(false)
const destinationOpen = ref(false)
const destinationError = ref('')
const tripNameInputEl = ref(null)
const destinationInputEl = ref(null)
const destinationFieldEl = ref(null)
const destinationSuggestionRequestGate = createRequestGate()
let suggestDebounceTimer = null
const {
  isMobileViewport,
  syncViewport,
  start: startMobileViewport,
  stop: stopMobileViewport
} = useMobileViewportState()

const destinationNeedsSelection = computed(
  () => destinationQuery.value.trim().length > 0 && destinationPlaceId.value.trim().length === 0
)
const canSubmit = computed(
  () => tripName.value.trim().length > 0 && !destinationNeedsSelection.value
)

const clearSuggestTimer = () => {
  if (!suggestDebounceTimer) return
  clearTimeout(suggestDebounceTimer)
  suggestDebounceTimer = null
}

const resetDestinationSuggestions = () => {
  destinationSuggestionRequestGate.invalidate()
  destinationSuggestions.value = []
  destinationLoading.value = false
  destinationError.value = ''
}

const resetForm = () => {
  tripName.value = ''
  destinationQuery.value = ''
  destinationPlaceId.value = ''
  destinationOpen.value = false
  clearSuggestTimer()
  resetDestinationSuggestions()
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      destinationOpen.value = false
      clearSuggestTimer()
      destinationSuggestionRequestGate.invalidate()
      return
    }

    resetForm()
    syncViewport()
    nextTick(() => {
      if (isMobileViewport.value) return
      tripNameInputEl.value?.focus()
    })
  }
)

const closeModal = () => {
  emit('close')
}

const submitCreate = () => {
  if (!canSubmit.value) return

  emit('submit', {
    tripName: tripName.value.trim(),
    destinationName: destinationQuery.value.trim(),
    destinationPlaceId: destinationPlaceId.value.trim()
  })
}

const handleWindowKeydown = (event) => {
  if (!props.open) return

  if (event.key === 'Escape') {
    if (destinationOpen.value) {
      destinationOpen.value = false
      return
    }

    closeModal()
  }
}

const handleWindowPointerDown = (event) => {
  if (!props.open || !destinationOpen.value) return

  if (destinationFieldEl.value instanceof HTMLElement && destinationFieldEl.value.contains(event.target)) {
    return
  }

  destinationOpen.value = false
}

const enrichDestinationSuggestionsWithImages = async (items, requestId) => {
  await enrichRegionSuggestionsWithImages({
    suggestions: items,
    requestId,
    isRequestActive: (activeRequestId) => destinationSuggestionRequestGate.isActive(activeRequestId),
    getSuggestions: () => destinationSuggestions.value,
    setSuggestions: (nextSuggestions) => {
      destinationSuggestions.value = nextSuggestions
    },
    fetchPlaceDetails: async (placeId, fields = []) => {
      const placeData = await fetchPlaceDetails({
        placeId,
        fields
      })
      return placeData?.place || null
    },
    suggestionImageSize: DESTINATION_IMAGE_SIZE,
    concurrency: DESTINATION_IMAGE_CONCURRENCY,
    warningLabel: 'Destination suggestion image load failed'
  })
}

const fetchDestinationSuggestions = async (query) => {
  const normalizedQuery = String(query || '').trim()
  if (!normalizedQuery) {
    destinationSuggestions.value = []
    destinationLoading.value = false
    destinationError.value = ''
    return
  }

  const requestId = destinationSuggestionRequestGate.issue()
  destinationLoading.value = true
  destinationError.value = ''

  try {
    const autocompleteData = await fetchPlacesAutocomplete({
      input: normalizedQuery,
      types: ['(regions)']
    })

    if (!destinationSuggestionRequestGate.isActive(requestId)) return

    const predictions = Array.isArray(autocompleteData?.predictions)
      ? autocompleteData.predictions
      : []
    const mapped = mapRegionPredictions(predictions).map((item) => ({
      placeId: item.placeId,
      title: item.title,
      subtitle: item.subtitle,
      image: item.image
    }))

    destinationSuggestions.value = mapped
    destinationOpen.value = true

    if (mapped.length) {
      void enrichDestinationSuggestionsWithImages(mapped, requestId)
    }
  } catch (error) {
    if (!destinationSuggestionRequestGate.isActive(requestId)) return

    destinationSuggestions.value = []
    destinationError.value = 'Could not load destination suggestions.'
    console.warn('Destination suggestion error:', error)
  } finally {
    if (destinationSuggestionRequestGate.isActive(requestId)) {
      destinationLoading.value = false
    }
  }
}

const scheduleDestinationSuggestions = (query) => {
  clearSuggestTimer()
  destinationSuggestionRequestGate.invalidate()

  suggestDebounceTimer = setTimeout(() => {
    suggestDebounceTimer = null
    void fetchDestinationSuggestions(query)
  }, DESTINATION_SUGGEST_DEBOUNCE_MS)
}

const onDestinationInput = (event) => {
  const nextValue = String(event?.target?.value || '')

  destinationQuery.value = nextValue
  destinationPlaceId.value = ''

  const normalizedQuery = nextValue.trim()
  if (!normalizedQuery) {
    destinationOpen.value = false
    clearSuggestTimer()
    resetDestinationSuggestions()
    return
  }

  destinationOpen.value = true
  scheduleDestinationSuggestions(normalizedQuery)
}

const onDestinationFocus = () => {
  if (!destinationQuery.value.trim()) return

  destinationOpen.value = true

  if (!destinationLoading.value && !destinationSuggestions.value.length) {
    scheduleDestinationSuggestions(destinationQuery.value.trim())
  }
}

const clearDestination = () => {
  destinationQuery.value = ''
  destinationPlaceId.value = ''
  destinationOpen.value = false
  clearSuggestTimer()
  resetDestinationSuggestions()
  nextTick(() => {
    if (isMobileViewport.value) return
    destinationInputEl.value?.focus()
  })
}

const selectDestination = (item) => {
  const nextPlaceId = normalizePlaceId(item?.placeId)
  if (!nextPlaceId) return

  destinationQuery.value = String(item?.title || '').trim()
  destinationPlaceId.value = nextPlaceId
  destinationOpen.value = false
  destinationError.value = ''
}

onMounted(() => {
  startMobileViewport()
  window.addEventListener('keydown', handleWindowKeydown)
  window.addEventListener('pointerdown', handleWindowPointerDown)
})

onBeforeUnmount(() => {
  stopMobileViewport()
  window.removeEventListener('keydown', handleWindowKeydown)
  window.removeEventListener('pointerdown', handleWindowPointerDown)
  clearSuggestTimer()
  destinationSuggestionRequestGate.invalidate()
})
</script>

<template>
  <transition name="trip-modal-fade">
    <div v-if="props.open" class="trip-modal-overlay" @click.self="closeModal">
      <section class="trip-modal-shell" role="dialog" aria-modal="true" aria-label="Create trip">
        <div class="visual-panel">
          <button type="button" class="close-btn" aria-label="Close modal" @click="closeModal">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m7 7 10 10"></path>
              <path d="m17 7-10 10"></path>
            </svg>
          </button>

          <img
            class="visual-photo"
            src="https://images.pexels.com/photos/3155666/pexels-photo-3155666.jpeg?auto=compress&cs=tinysrgb&w=1200"
            alt=""
            aria-hidden="true"
          />
          <div class="visual-photo-overlay" aria-hidden="true"></div>
        </div>

        <div class="form-panel">
          <div class="form-header">
            <h2>Create Trip</h2>
            <p>Start with a name and, if you want, pin a destination to shape the trip cover and saved places.</p>
          </div>

          <div class="form-fields">
            <label class="field-label" for="trip-name">Trip name</label>
            <input
              id="trip-name"
              ref="tripNameInputEl"
              v-model="tripName"
              type="text"
              class="text-input"
              placeholder="Weekend in Kyoto"
            />

            <label class="field-label" for="trip-destination">Destination</label>
            <div ref="destinationFieldEl" class="destination-wrap">
              <input
                id="trip-destination"
                ref="destinationInputEl"
                v-model="destinationQuery"
                type="text"
                class="text-input destination-input"
                placeholder="Search city, region, or country (optional)"
                autocomplete="off"
                @input="onDestinationInput"
                @focus="onDestinationFocus"
              />

              <button
                v-if="destinationQuery"
                type="button"
                class="destination-clear-btn"
                aria-label="Clear destination"
                @click="clearDestination"
              >
                ×
              </button>

              <div v-if="destinationOpen" class="destination-popover">
                <div v-if="destinationLoading" class="destination-state">Loading destinations...</div>

                <div v-else-if="destinationError" class="destination-state">
                  {{ destinationError }}
                </div>

                <div v-else-if="!destinationSuggestions.length && destinationQuery.trim()" class="destination-state">
                  No matching destination found.
                </div>

                <div v-else class="destination-list">
                  <button
                    v-for="(item, index) in destinationSuggestions"
                    :key="`${item.placeId}-${index}`"
                    type="button"
                    class="destination-item"
                    @click="selectDestination(item)"
                  >
                    <span class="destination-item-thumb" aria-hidden="true">
                      <img v-if="item.image" :src="item.image" alt="" />
                      <span v-else class="destination-item-fallback"></span>
                    </span>
                    <span class="destination-item-text">
                      <span class="destination-item-title">{{ item.title }}</span>
                      <span class="destination-item-subtitle">{{ item.subtitle || 'Destination' }}</span>
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <div class="field-hint" :class="{ visible: destinationNeedsSelection }" aria-live="polite">
              Please select a destination from suggestions.
            </div>
          </div>

          <div class="form-actions">
            <button type="button" class="cancel-btn" @click="closeModal">Cancel</button>
            <button type="button" class="create-btn" :disabled="!canSubmit" @click="submitCreate">
              Create trip
            </button>
          </div>
        </div>
      </section>
    </div>
  </transition>
</template>

<style scoped>
.trip-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(17, 19, 24, 0.48);
  backdrop-filter: blur(2px);
  display: grid;
  place-items: center;
  z-index: 120;
  padding: 24px;
}

.trip-modal-shell {
  width: min(860px, calc(100vw - 48px));
  max-width: calc(100vw - 48px);
  min-height: 540px;
  border-radius: 18px;
  overflow: hidden;
  background: #ffffff;
  display: grid;
  grid-template-columns: 39% 61%;
  box-shadow: 0 26px 64px rgba(0, 0, 0, 0.26);
}

.visual-panel {
  position: relative;
  overflow: hidden;
  background: #0f5f8f;
}

.close-btn {
  position: absolute;
  top: 14px;
  left: 14px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 0;
  background: rgba(255, 255, 255, 0.85);
  color: #1a1f25;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 3;
  transition: background-color 120ms ease, transform 120ms ease, box-shadow 120ms ease;
}

.close-btn svg {
  width: 18px;
  height: 18px;
  stroke: currentColor;
  stroke-width: 2.1;
  fill: none;
  stroke-linecap: round;
}

.close-btn:hover,
.close-btn:focus-visible {
  background: rgba(255, 255, 255, 0.98);
  box-shadow: 0 10px 22px rgba(15, 23, 42, 0.14);
  transform: translateY(-1px);
}

.close-btn:active {
  transform: scale(0.96);
}

.visual-photo {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.visual-photo-overlay {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(180deg, rgba(10, 18, 28, 0.08) 0%, rgba(10, 18, 28, 0.44) 100%),
    radial-gradient(circle at 82% 18%, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0) 34%);
}

.form-panel {
  min-width: 0;
  padding: 34px 32px 28px;
  display: flex;
  flex-direction: column;
  gap: 22px;
  overflow-x: hidden;
}

.form-header {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.form-panel h2 {
  margin: 0;
  font-size: 44px;
  line-height: 1.04;
  letter-spacing: -0.02em;
  color: #111316;
  font-family: 'Nunito', 'Avenir Next Rounded', 'Segoe UI Rounded', sans-serif;
}

.form-header p {
  margin: 0;
  max-width: 36ch;
  font-size: 15px;
  line-height: 1.5;
  color: #616874;
}

.form-fields {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.field-label {
  font-size: 15px;
  font-weight: 700;
  color: #191d22;
}

.text-input {
  width: 100%;
  min-width: 0;
  height: 47px;
  border-radius: 999px;
  border: 1.5px solid #2a2f37;
  padding: 0 16px;
  box-sizing: border-box;
  font-size: 16px;
  color: #111318;
  outline: none;
  transition: border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
}

.text-input::placeholder {
  color: #9aa0a8;
}

.text-input:focus {
  border-color: rgba(17, 24, 39, 0.28);
  box-shadow: 0 0 0 4px rgba(15, 23, 42, 0.08);
  background: #ffffff;
}

.destination-wrap {
  position: relative;
  width: 100%;
  min-width: 0;
}

.destination-input {
  padding-right: 44px;
}

.destination-clear-btn {
  position: absolute;
  top: 10px;
  right: 14px;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 50%;
  background: #e7ebf1;
  color: #23282f;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 120ms ease, transform 120ms ease;
}

.destination-clear-btn:hover,
.destination-clear-btn:focus-visible {
  background: #dce3eb;
  transform: scale(1.04);
}

.destination-popover {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  width: 100%;
  max-width: 100%;
  max-height: 270px;
  box-sizing: border-box;
  border-radius: 14px;
  border: 1px solid #d6dbe2;
  background: #ffffff;
  box-shadow: 0 16px 40px rgba(16, 21, 28, 0.18);
  overflow-y: auto;
  z-index: 8;
}

.destination-state {
  padding: 12px 14px;
  font-size: 14px;
  color: #636a74;
}

.destination-list {
  display: flex;
  flex-direction: column;
}

.destination-item {
  width: 100%;
  min-width: 0;
  border: 0;
  background: #fff;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease;
}

.destination-item:hover {
  background: #f5f7fa;
}

.destination-item-thumb {
  width: 44px;
  height: 44px;
  border-radius: 10px;
  overflow: hidden;
  background: #d8dee5;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.destination-item-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.destination-item-fallback {
  width: 100%;
  height: 100%;
  background:
    radial-gradient(circle at 28% 24%, rgba(255, 255, 255, 0.7) 0%, rgba(255, 255, 255, 0) 45%),
    linear-gradient(145deg, #66a6f5 0%, #77c8c8 60%, #8bd677 100%);
}

.destination-item-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.destination-item-title {
  font-size: 14px;
  line-height: 1.25;
  font-weight: 700;
  color: #111318;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.destination-item-subtitle {
  font-size: 13px;
  line-height: 1.25;
  color: #666e79;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.field-hint {
  min-height: 18px;
  font-size: 13px;
  color: #cc2d34;
  visibility: hidden;
}

.field-hint.visible {
  visibility: visible;
}

.form-actions {
  margin-top: auto;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.cancel-btn,
.create-btn {
  height: 52px;
  border-radius: 999px;
  padding: 0 20px;
  font-size: 16px;
  font-weight: 700;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    color 120ms ease,
    border-color 120ms ease,
    transform 120ms ease,
    box-shadow 120ms ease;
}

.cancel-btn {
  border: 1px solid #d5dae1;
  background: #ffffff;
  color: #111315;
}

.cancel-btn:hover,
.cancel-btn:focus-visible {
  background: #f4f6f8;
  border-color: #c6ccd5;
}

.create-btn {
  border: 0;
  background: #111315;
  color: #fff;
  box-shadow: 0 12px 26px rgba(17, 19, 21, 0.16);
}

.create-btn:hover:not(:disabled),
.create-btn:focus-visible:not(:disabled) {
  background: #000000;
  transform: translateY(-1px);
  box-shadow: 0 16px 32px rgba(17, 19, 21, 0.22);
}

.cancel-btn:active,
.create-btn:active:not(:disabled) {
  transform: scale(0.98);
}

.create-btn:disabled {
  background: #babec4;
  color: #f5f5f6;
  cursor: not-allowed;
}

.trip-modal-fade-enter-active,
.trip-modal-fade-leave-active {
  transition: opacity 180ms ease;
}

.trip-modal-fade-enter-from,
.trip-modal-fade-leave-to {
  opacity: 0;
}

@media (max-width: 980px) {
  .trip-modal-shell {
    width: min(560px, calc(100vw - 24px));
    min-height: 0;
    grid-template-columns: 1fr;
  }

  .visual-panel {
    min-height: 180px;
  }

  .form-panel {
    padding: 22px 16px 16px;
    gap: 18px;
  }

  .form-panel h2 {
    font-size: 34px;
  }

  .form-header p {
    max-width: none;
    font-size: 14px;
  }

  .text-input {
    font-size: 18px;
  }

  .form-actions {
    flex-direction: column-reverse;
  }

  .cancel-btn,
  .create-btn {
    height: 46px;
    font-size: 18px;
  }
}
</style>
