<script setup>
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { MAX_TRIP_PLACES } from '../services/tripsStorageService'

const props = defineProps({
  open: { type: Boolean, default: false },
  trips: { type: Array, default: () => [] },
  addedTripIds: { type: Array, default: () => [] },
  activeTripId: { type: String, default: '' }
})

const emit = defineEmits([
  'close',
  'select-trip',
  'trip-limit',
  'create-trip',
  'view-trip',
  'remove-from-trip',
  'toggle-trip-actions'
])

const addedTripIdSet = computed(() =>
  new Set((Array.isArray(props.addedTripIds) ? props.addedTripIds : []).map((value) => String(value || '')))
)

const isTripAdded = (tripId) => addedTripIdSet.value.has(String(tripId || ''))

const getTripPlaceCount = (trip) => {
  const parsed = Number(trip?.placeCount)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.trunc(parsed)
}

const isTripFull = (trip) => Boolean(trip?.isFull)

const getTripCountText = (trip) => `${getTripPlaceCount(trip)}/${MAX_TRIP_PLACES}`

const closeActiveActions = () => {
  if (!props.activeTripId) return
  emit('toggle-trip-actions', '')
}

const handleTripClick = (tripId) => {
  const normalizedTripId = String(tripId || '').trim()
  if (!normalizedTripId) return

  const trip = (Array.isArray(props.trips) ? props.trips : []).find((item) => String(item?.id || '') === normalizedTripId)
  if (trip && isTripFull(trip) && !isTripAdded(normalizedTripId)) {
    emit('trip-limit', normalizedTripId)
    return
  }

  if (!isTripAdded(normalizedTripId)) {
    emit('select-trip', normalizedTripId)
    return
  }

  if (props.activeTripId === normalizedTripId) {
    emit('toggle-trip-actions', '')
    return
  }

  emit('toggle-trip-actions', normalizedTripId)
}

const handleWindowKeydown = (event) => {
  if (!props.open || event.key !== 'Escape') return
  if (props.activeTripId) {
    emit('toggle-trip-actions', '')
    return
  }
  emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', handleWindowKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleWindowKeydown)
})
</script>

<template>
  <transition name="save-trip-fade">
    <div v-if="props.open" class="save-trip-overlay" @click.self="emit('close')">
      <section class="save-trip-shell" role="dialog" aria-modal="true" aria-label="Save to trip">
        <header class="save-trip-head">
          <button type="button" class="close-btn" aria-label="Close" @click="emit('close')">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6.5 6.5 11 11"></path>
              <path d="m17.5 6.5-11 11"></path>
            </svg>
          </button>
          <h2>Save to trip</h2>
        </header>

        <div class="save-trip-content" @click="closeActiveActions">
          <div
            v-for="trip in props.trips"
            :key="trip.id"
            class="trip-row-wrap"
            :class="{ 'menu-open': props.activeTripId === trip.id }"
          >
            <button
              type="button"
              class="trip-option"
              :class="{ 'is-added': isTripAdded(trip.id), 'is-full': isTripFull(trip) && !isTripAdded(trip.id) }"
              @click.stop="handleTripClick(trip.id)"
            >
              <span class="thumb" aria-hidden="true">
                <img v-if="trip.coverUrl" :src="trip.coverUrl" alt="" />
                <span v-else class="thumb-fallback"></span>
              </span>
              <span class="text">
                <span class="title-row">
                  <span class="title">{{ trip.name }}</span>
                  <span class="count-chip" :class="{ 'is-full': isTripFull(trip) && !isTripAdded(trip.id) }">
                    {{ getTripCountText(trip) }}
                  </span>
                </span>
                <span v-if="trip.destinationName || isTripFull(trip)" class="subtitle-row">
                  <span v-if="trip.destinationName" class="subtitle">{{ trip.destinationName }}</span>
                  <span v-if="isTripFull(trip) && !isTripAdded(trip.id)" class="limit-label">Limit reached</span>
                </span>
              </span>
              <span class="status-action" aria-hidden="true">
                <svg v-if="isTripAdded(trip.id)" class="check-icon" viewBox="0 0 24 24">
                  <path d="m5.2 12.6 4.4 4.2 9.2-10"></path>
                </svg>
                <svg v-else class="plus-icon" viewBox="0 0 24 24">
                  <path d="M12 5v14"></path>
                  <path d="M5 12h14"></path>
                </svg>
              </span>
            </button>

            <div v-if="props.activeTripId === trip.id && isTripAdded(trip.id)" class="trip-actions-menu" @click.stop>
              <button type="button" class="trip-action-item" @click="emit('view-trip', trip.id)">
                View on itinerary
              </button>
              <button
                type="button"
                class="trip-action-item danger"
                @click="emit('remove-from-trip', trip.id)"
              >
                Remove from trip
              </button>
            </div>
          </div>

          <button type="button" class="trip-option create-option" @click.stop="emit('create-trip')">
            <span class="create-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M12 5v14"></path>
                <path d="M5 12h14"></path>
              </svg>
            </span>
            <span class="text">
              <span class="title">Create a trip</span>
            </span>
          </button>
        </div>
      </section>
    </div>
  </transition>
</template>

<style scoped>
.save-trip-overlay {
  position: fixed;
  inset: 0;
  z-index: 120;
  background: rgba(15, 18, 24, 0.44);
  display: grid;
  place-items: center;
  padding: 16px;
}

.save-trip-shell {
  width: min(558px, calc(100vw - 28px));
  max-height: min(470px, calc(100vh - 28px));
  border-radius: 20px;
  overflow: hidden;
  background: #f5f6f8;
  box-shadow: 0 24px 56px rgba(0, 0, 0, 0.22);
  display: flex;
  flex-direction: column;
}

.save-trip-head {
  min-height: 60px;
  padding: 0 12px;
  border-bottom: 1px solid #e2e5e9;
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) 48px;
  align-items: center;
}

.save-trip-head h2 {
  margin: 0;
  text-align: center;
  font-size: clamp(20px, 1.6vw, 28px);
  line-height: 1;
  font-weight: 700;
  color: #07090d;
}

.close-btn {
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: #111827;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.close-btn svg {
  width: 18px;
  height: 18px;
  stroke: currentColor;
  stroke-width: 2.3;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.save-trip-content {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 10px 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.trip-row-wrap {
  position: relative;
}

.trip-option {
  width: 100%;
  border: 0;
  background: #eff1f4;
  border-radius: 14px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  text-align: left;
  cursor: pointer;
  transition: background 120ms ease;
}

.trip-option:hover {
  background: #e8ebef;
}

.trip-row-wrap.menu-open .trip-option {
  background: #e8ebef;
}

.thumb {
  width: 52px;
  height: 52px;
  border-radius: 10px;
  overflow: hidden;
  flex-shrink: 0;
  background: #d9dee5;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.thumb-fallback {
  width: 100%;
  height: 100%;
  background:
    radial-gradient(circle at 26% 24%, rgba(255, 255, 255, 0.65) 0%, rgba(255, 255, 255, 0) 42%),
    linear-gradient(145deg, #66a6f5 0%, #77c8c8 60%, #8bd677 100%);
}

.text {
  min-width: 0;
  flex: 1;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.title {
  display: block;
  min-width: 0;
  flex: 1;
  font-size: clamp(16px, 1.2vw, 21px);
  line-height: 1.2;
  font-weight: 650;
  color: #0f1115;
}

.count-chip {
  border-radius: 999px;
  border: 1px solid #cfd6df;
  background: #ffffff;
  color: #334155;
  padding: 3px 8px;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  flex: 0 0 auto;
}

.count-chip.is-full {
  border-color: #f2c3c3;
  background: #fff3f3;
  color: #c53030;
}

.subtitle-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  min-width: 0;
}

.subtitle {
  display: block;
  font-size: 12px;
  line-height: 1.2;
  font-weight: 500;
  color: #171b24;
}

.limit-label {
  color: #c53030;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.2;
  flex: 0 0 auto;
}

.status-action {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1.8px solid #111827;
  color: #111827;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: #ffffff;
}

.trip-option.is-added .status-action {
  border-color: #1d8be8;
  background: #1d8be8;
  color: #ffffff;
}

.trip-option.is-full {
  background: #f5f0f0;
}

.trip-option.is-full:hover {
  background: #efe6e6;
}

.trip-option.is-full .status-action {
  border-color: #d9b1b1;
  color: #b45353;
  background: #fff7f7;
}

.status-action svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.status-action svg.plus-icon {
  stroke-width: 3;
}

.trip-actions-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 10px;
  width: min(250px, calc(100% - 14px));
  border-radius: 18px;
  border: 1px solid #d8dde5;
  background: #ffffff;
  box-shadow: 0 16px 36px rgba(15, 23, 42, 0.2);
  overflow: hidden;
  z-index: 12;
}

.trip-action-item {
  width: 100%;
  height: 42px;
  border: 0;
  background: #ffffff;
  text-align: left;
  padding: 0 12px;
  font-size: 14px;
  font-weight: 500;
  color: #0f1115;
  cursor: pointer;
}

.trip-action-item + .trip-action-item {
  border-top: 1px solid #e5e8ee;
}

.trip-action-item:hover {
  background: #f5f7fa;
}

.trip-action-item.danger {
  color: #e13c3c;
}

.create-option {
  margin-top: 6px;
  background: transparent;
  border-radius: 16px;
}

.create-option:hover {
  background: rgba(255, 255, 255, 0.72);
}

.create-icon {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  background: #0a0c10;
  color: #ffffff;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.create-icon svg {
  width: 18px;
  height: 18px;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.save-trip-fade-enter-active,
.save-trip-fade-leave-active {
  transition: opacity 160ms ease;
}

.save-trip-fade-enter-from,
.save-trip-fade-leave-to {
  opacity: 0;
}

@media (max-width: 980px) {
  .save-trip-head {
    min-height: 56px;
    padding: 0 10px;
    grid-template-columns: 40px minmax(0, 1fr) 40px;
  }

  .save-trip-head h2 {
    font-size: 24px;
  }

  .save-trip-content {
    padding: 10px 10px 14px;
  }

  .thumb {
    width: 46px;
    height: 46px;
    border-radius: 10px;
  }

  .status-action {
    width: 22px;
    height: 22px;
    border-width: 1.8px;
  }

  .status-action svg {
    width: 13px;
    height: 13px;
  }

  .subtitle {
    font-size: 12px;
  }

  .trip-actions-menu {
    right: 8px;
    width: min(228px, calc(100% - 14px));
  }

  .trip-action-item {
    height: 40px;
    padding: 0 12px;
    font-size: 13px;
  }

  .create-icon {
    width: 42px;
    height: 42px;
  }

  .create-icon svg {
    width: 17px;
    height: 17px;
  }

  .title {
    font-size: 16px;
  }
}
</style>
