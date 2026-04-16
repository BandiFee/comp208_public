<script setup>
import { ref } from 'vue'
import PlacesSidebar from './PlacesSidebar.vue'
import TopSearchBar from './TopSearchBar.vue'

const collapsed = defineModel('collapsed', { type: Boolean, default: false })
const searchQuery = defineModel('searchQuery', { type: String, default: '' })
defineProps({
  savedPlaces: { type: Array, default: () => [] },
  routeSegments: { type: Array, default: () => [] },
  selectedStartId: { type: [String, Number], default: null },
  selectedEndId: { type: [String, Number], default: null },
  hoveredPlaceId: { type: [String, Number], default: '' },
  globalSuggestions: { type: Array, default: () => [] }
})

const emit = defineEmits([
  'clear-places',
  'remove-place',
  'segment-mode-change',
  'segment-duration-change',
  'reorder-places',
  'place-hover-enter',
  'place-hover-leave',
  'search-input',
  'search-focus',
  'search-blur',
  'select-suggestion',
  'clear-search'
])

const placesSidebarEl = ref(null)

const scrollToPlace = (placeId) => {
  placesSidebarEl.value?.scrollToPlace?.(placeId)
}

defineExpose({
  scrollToPlace
})
</script>

<template>
  <div class="panel panel-floating" :class="{ 'is-collapsed': collapsed }">
    <header class="panel-header panel-search-header">
      <TopSearchBar
        v-model:search-query="searchQuery"
        :global-suggestions="globalSuggestions"
        inline
        @search-input="emit('search-input')"
        @search-focus="emit('search-focus')"
        @search-blur="emit('search-blur')"
        @select-suggestion="emit('select-suggestion', $event)"
        @clear-search="emit('clear-search')"
      />
    </header>

    <div class="panel-body">
      <section class="panel-section places-section">
        <PlacesSidebar
          ref="placesSidebarEl"
          :saved-places="savedPlaces"
          :selected-start-id="selectedStartId"
          :selected-end-id="selectedEndId"
          :hovered-place-id="hoveredPlaceId"
          :route-segments="routeSegments"
          @clear-places="emit('clear-places')"
          @remove-place="emit('remove-place', $event)"
          @segment-mode-change="emit('segment-mode-change', $event)"
          @segment-duration-change="emit('segment-duration-change', $event)"
          @reorder-places="emit('reorder-places', $event)"
          @place-hover-enter="emit('place-hover-enter', $event)"
          @place-hover-leave="emit('place-hover-leave', $event)"
        />
      </section>

    </div>
  </div>
</template>

<style scoped>
.panel {
  background: #f6f7f9;
  box-sizing: border-box;
  height: 100%;
  width: 100%;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: #111827;
  position: relative;
}

.panel-header {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  border-radius: 20px;
  border: 1px solid #e5e7eb;
  background: #ffffff;
  padding: 14px 16px;
  box-shadow: 0 8px 18px rgba(15, 23, 42, 0.08);
  opacity: 1;
  transition: opacity 0.2s ease;
}

.panel-search-header {
  padding: 10px;
  border-radius: 16px;
}

.panel-search-header :deep(.top-search-bar.inline) {
  width: 100%;
}

.panel-search-header :deep(.top-bar-inner) {
  box-shadow: none;
  border-radius: 14px;
}

.panel-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  opacity: 1;
  transition: opacity 0.2s ease;
}

.panel-floating {
  position: relative;
  top: auto;
  left: auto;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 0;
  box-shadow: none;
  z-index: auto;
  transition: background-color 0.25s ease, padding 0.2s ease;
}

.panel-floating.is-collapsed {
  left: auto;
  right: auto;
  width: 100%;
  transform: none;
  overflow: hidden;
  box-shadow: none;
  background: transparent;
  padding: 0;
}

.panel-floating.is-collapsed .panel-body {
  opacity: 0;
  pointer-events: none;
}

.panel-floating.is-collapsed .panel-header {
  opacity: 0;
  pointer-events: none;
}

.panel-section {
  border-radius: 18px;
  border: 1px solid #e5e7eb;
  background: #ffffff;
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.08);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.places-section {
  flex: 1;
  min-height: 0;
}

.section-header {
  display: flex;
  align-items: center;
}

.section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: #111827;
}

.places-section :deep(button) {
  height: 34px;
  border: 1px solid #111827;
  background: #111827;
  color: white;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  padding: 0 12px;
}

.places-section :deep(button.secondary) {
  background: white;
  color: #ef4444;
  border-color: #d1d5db;
}

.places-section :deep(button.secondary:hover),
.places-section :deep(button.secondary:focus-visible) {
  background: #ef4444;
  border-color: #ef4444;
  color: #ffffff;
}

.places-section :deep(.mini) {
  height: 30px;
  font-size: 12px;
  padding: 0 10px;
}

.places-section :deep(button:disabled) {
  opacity: 0.45;
  cursor: not-allowed;
}
@media (max-width: 640px) {
  .panel {
    padding: 10px;
    gap: 10px;
  }

  .panel-header {
    border-radius: 16px;
    padding: 12px;
  }

  .panel-section {
    border-radius: 14px;
    padding: 12px;
  }
}
</style>
