<script setup>
import { onBeforeUnmount, ref } from 'vue'

defineProps({
  isLiveLocationTracking: { type: Boolean, default: false },
  isLiveLocationPending: { type: Boolean, default: false },
  locationControlTitle: { type: String, default: 'Start live location tracking' },
  controlsStyle: { type: [Object, Array, String], default: null },
  showControls: { type: Boolean, default: true }
})

const emit = defineEmits(['toggle-live-location', 'zoom-in', 'zoom-out'])

const mapEl = ref(null)
const previewMarkerEl = ref(null)
const mapLocatePulseEl = ref(null)
const locateFlashActive = ref(false)
let locateFlashTimer = null

const handleLocateClick = () => {
  emit('toggle-live-location')
  locateFlashActive.value = true
  if (locateFlashTimer) {
    clearTimeout(locateFlashTimer)
  }
  locateFlashTimer = setTimeout(() => {
    locateFlashActive.value = false
    locateFlashTimer = null
  }, 260)
}

onBeforeUnmount(() => {
  if (locateFlashTimer) {
    clearTimeout(locateFlashTimer)
    locateFlashTimer = null
  }
})

const getMapElement = () => mapEl.value
const getPreviewMarkerElement = () => previewMarkerEl.value
const getLocatePulseElement = () => mapLocatePulseEl.value

defineExpose({
  getMapElement,
  getPreviewMarkerElement,
  getLocatePulseElement
})
</script>

<template>
  <div class="map-frame">
    <gmp-map ref="mapEl" class="map-element">
    </gmp-map>
    <slot name="overlay"></slot>
    <div
      v-if="showControls"
      class="map-custom-controls"
      :style="controlsStyle"
      role="group"
      aria-label="Map controls"
    >
      <button
        type="button"
        class="map-control-btn map-locate-btn"
        :class="{
          'is-active': isLiveLocationTracking,
          'is-pending': isLiveLocationPending,
          'is-flash': locateFlashActive
        }"
        :title="locationControlTitle"
        :aria-label="locationControlTitle"
        @click="handleLocateClick"
      >
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <circle
            ref="mapLocatePulseEl"
            class="locate-pulse-ring"
            cx="10"
            cy="10"
            r="5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            opacity="0"
          />
          <circle cx="10" cy="10" r="5" fill="none" stroke="currentColor" stroke-width="1.8" />
          <circle class="locate-center-dot" cx="10" cy="10" r="1.9" fill="currentColor" />
          <path
            d="M10 1.8v3.2M10 15v3.2M1.8 10h3.2M15 10h3.2"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
        </svg>
      </button>
      <div class="map-zoom-controls" role="group" aria-label="Zoom controls">
        <button
          type="button"
          class="map-control-btn map-zoom-btn map-zoom-btn-in"
          title="Zoom in"
          aria-label="Zoom in"
          @click="emit('zoom-in')"
        >
          <svg width="22" height="22" viewBox="0 -960 960 960" aria-hidden="true">
            <path d="M440-440H200v-80h240v-240h80v240h240v80H520v240h-80v-240Z" fill="currentColor" />
          </svg>
        </button>
        <div class="map-zoom-divider" aria-hidden="true"></div>
        <button
          type="button"
          class="map-control-btn map-zoom-btn map-zoom-btn-out"
          title="Zoom out"
          aria-label="Zoom out"
          @click="emit('zoom-out')"
        >
          <svg width="22" height="22" viewBox="0 -960 960 960" aria-hidden="true">
            <path d="M200-440v-80h560v80H200Z" fill="currentColor" />
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.map-frame {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.map-element {
  width: 100%;
  height: 100%;
  display: block;
}

.map-custom-controls {
  position: absolute;
  right: 12px;
  bottom: 16px;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
  pointer-events: none;
}

.map-custom-controls > * {
  pointer-events: auto;
}

.map-control-btn {
  width: 40px;
  height: 40px;
  border: 0;
  margin: 0;
  padding: 0;
  color: #5f6368;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: transform 120ms ease, background-color 120ms ease, color 120ms ease, opacity 120ms ease;
}

.map-control-btn:hover {
  background: #f8f9fa;
}

.map-control-btn:active {
  transform: scale(0.95);
}

.map-control-btn:focus-visible {
  outline: 2px solid #1a73e8;
  outline-offset: 2px;
}

.map-locate-btn {
  border-radius: 12px;
}

.map-locate-btn.is-active {
  color: #1a73e8;
}

.map-locate-btn.is-flash {
  color: #1a73e8;
  background: #eef4ff;
}

.map-locate-btn.is-pending {
  opacity: 0.78;
  cursor: progress;
}

.map-locate-btn .locate-pulse-ring {
  transform-box: fill-box;
  transform-origin: 10px 10px;
}

.map-locate-btn .locate-center-dot {
  opacity: 0;
  transition: opacity 120ms ease;
}

.map-locate-btn:hover .locate-center-dot,
.map-locate-btn.is-active .locate-center-dot {
  opacity: 1;
}

.map-zoom-controls {
  width: 40px;
  border-radius: 999px;
  overflow: hidden;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
  display: flex;
  flex-direction: column;
}

.map-zoom-btn {
  border-radius: 0;
  box-shadow: none;
}

.map-zoom-btn-in {
  border-radius: 999px 999px 0 0;
}

.map-zoom-btn-out {
  border-radius: 0 0 999px 999px;
}

.map-zoom-divider {
  width: 24px;
  height: 1px;
  margin: 0 auto;
  background: #e6e6e6;
}

@media (max-width: 640px) {
  .map-custom-controls {
    right: 8px;
    bottom: 12px;
    gap: 8px;
  }
}
</style>
