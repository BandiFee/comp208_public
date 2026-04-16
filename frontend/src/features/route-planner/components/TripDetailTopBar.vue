<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({
  tripName: { type: String, default: '' }
})

const emit = defineEmits(['back', 'request-delete'])

const menuOpen = ref(false)
const menuTriggerEl = ref(null)
const menuWrapEl = ref(null)

const closeMenu = () => {
  menuOpen.value = false
}

const toggleMenu = () => {
  menuOpen.value = !menuOpen.value
}

const requestDelete = () => {
  emit('request-delete')
  closeMenu()
}

const handlePointerDown = (event) => {
  if (!menuOpen.value) return
  if (menuWrapEl.value instanceof HTMLElement && menuWrapEl.value.contains(event.target)) return
  closeMenu()
}

const handleEscape = (event) => {
  if (!menuOpen.value || event.key !== 'Escape') return
  closeMenu()
  menuTriggerEl.value?.focus?.()
}

watch(menuOpen, (open) => {
  if (open) {
    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleEscape)
    return
  }

  window.removeEventListener('pointerdown', handlePointerDown)
  window.removeEventListener('keydown', handleEscape)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', handlePointerDown)
  window.removeEventListener('keydown', handleEscape)
})
</script>

<template>
  <header class="trip-detail-topbar">
    <button type="button" class="icon-btn" aria-label="Back to trips" @click="emit('back')">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m14 5-7 7 7 7"></path>
      </svg>
    </button>

    <h1 class="trip-title">{{ props.tripName || 'Trip details' }}</h1>

    <div ref="menuWrapEl" class="menu-wrap">
      <button
        ref="menuTriggerEl"
        type="button"
        class="icon-btn dots-btn"
        :aria-expanded="menuOpen ? 'true' : 'false'"
        aria-label="Trip options"
        @click="toggleMenu"
      >
        <span></span><span></span><span></span>
      </button>

      <div v-if="menuOpen" class="menu-popover">
        <button type="button" class="menu-item danger" @click="requestDelete">Delete trip</button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.trip-detail-topbar {
  height: 50px;
  min-height: 50px;
  padding: 0 16px;
  position: relative;
  z-index: 40;
  display: flex;
  align-items: center;
  gap: 6px;
  border-bottom: 1px solid #e5e7eb;
  background: #ffffff;
}

.icon-btn {
  position: relative;
  width: 30px;
  height: 30px;
  border: 1px solid #e5e7eb;
  border-radius: 50%;
  background: #ffffff;
  color: #111827;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  overflow: hidden;
  transform: translateZ(0) scale(1);
  transition:
    transform 120ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 140ms ease,
    border-color 140ms ease,
    box-shadow 180ms ease;
}

.icon-btn::after {
  content: '';
  position: absolute;
  inset: 50%;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: radial-gradient(circle, rgba(17, 24, 39, 0.2) 0%, rgba(17, 24, 39, 0) 72%);
  transform: translate(-50%, -50%) scale(0.2);
  opacity: 0;
  pointer-events: none;
  transition:
    transform 220ms ease,
    opacity 220ms ease;
}

.icon-btn svg {
  position: relative;
  z-index: 1;
  width: 16px;
  height: 16px;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.icon-btn span {
  position: relative;
  z-index: 1;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}

.dots-btn {
  gap: 3px;
}

.icon-btn:hover {
  border-color: #cfd6df;
  background: #f3f6fa;
  box-shadow: 0 8px 18px rgba(15, 23, 42, 0.14);
  transform: translateY(-1px) scale(1.04);
}

.icon-btn:active {
  transform: scale(0.86);
  background: #e7edf5;
  box-shadow: inset 0 0 0 1px rgba(17, 24, 39, 0.08);
}

.icon-btn:active::after {
  transform: translate(-50%, -50%) scale(2.2);
  opacity: 1;
}

.trip-title {
  margin: 0;
  margin-left: 6px;
  flex: 1;
  min-width: 0;
  font-size: clamp(18px, 1.6vw, 24px);
  font-weight: 650;
  line-height: 1.1;
  letter-spacing: -0.02em;
  color: #0f172a;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.menu-wrap {
  position: relative;
  z-index: 1;
}

.menu-popover {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  min-width: 140px;
  border-radius: 12px;
  border: 1px solid #d9dde3;
  background: #fff;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.16);
  overflow: hidden;
  z-index: 60;
}

.menu-item {
  width: 100%;
  height: 40px;
  border: 0;
  background: #fff;
  text-align: left;
  padding: 0 12px;
  font-size: 14px;
  cursor: pointer;
}

.menu-item:hover {
  background: #f6f7f9;
}

.menu-item.danger {
  color: #c1121f;
}

@media (max-width: 640px) {
  .trip-detail-topbar {
    height: 46px;
    min-height: 46px;
    padding: 0 12px;
  }

  .icon-btn {
    width: 26px;
    height: 26px;
  }

  .trip-title {
    font-size: 16px;
  }
}
</style>
