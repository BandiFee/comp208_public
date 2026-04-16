<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({
  trip: {
    type: Object,
    required: true
  }
})

const emit = defineEmits(['request-delete', 'open'])

const cardEl = ref(null)
const triggerEl = ref(null)
const menuOpen = ref(false)
const imageFailed = ref(false)

watch(
  () => props.trip?.coverUrl,
  () => {
    imageFailed.value = false
  }
)

const closeMenu = () => {
  menuOpen.value = false
}

const toggleMenu = () => {
  menuOpen.value = !menuOpen.value
}

const handleDeleteClick = () => {
  emit('request-delete', String(props.trip?.id || ''))
  closeMenu()
}

const handleOpenCard = () => {
  emit('open', String(props.trip?.id || ''))
}

const handleImageError = () => {
  imageFailed.value = true
}

const handlePointerDown = (event) => {
  if (!menuOpen.value) return
  if (cardEl.value instanceof HTMLElement && cardEl.value.contains(event.target)) return
  closeMenu()
}

const handleEscape = (event) => {
  if (!menuOpen.value || event.key !== 'Escape') return
  closeMenu()
  triggerEl.value?.focus?.()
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
  <article
    ref="cardEl"
    class="trip-card"
    role="button"
    tabindex="0"
    @click="handleOpenCard"
    @keydown.enter.self.prevent="handleOpenCard"
    @keydown.space.self.prevent="handleOpenCard"
  >
    <img
      v-if="props.trip?.coverUrl && !imageFailed"
      :src="props.trip.coverUrl"
      :alt="props.trip?.name || 'Trip cover'"
      class="trip-image"
      loading="lazy"
      @error="handleImageError"
    />
    <div v-else class="trip-image trip-image-fallback" aria-hidden="true"></div>
    <div class="trip-overlay" aria-hidden="true"></div>

    <button
      ref="triggerEl"
      type="button"
      class="menu-trigger"
      :class="{ visible: menuOpen }"
      :aria-expanded="menuOpen ? 'true' : 'false'"
      aria-label="Trip actions"
      @click.stop="toggleMenu"
    >
      <span></span><span></span><span></span>
    </button>

    <div v-if="menuOpen" class="menu-popover">
      <button type="button" class="menu-item danger" @click.stop="handleDeleteClick">Delete trip</button>
    </div>

    <div class="trip-text">
      <h3>{{ props.trip?.name || 'Untitled trip' }}</h3>
    </div>
  </article>
</template>

<style scoped>
.trip-card {
  position: relative;
  border-radius: 24px;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  background: #d5dae1;
  cursor: pointer;
}

.trip-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.trip-image-fallback {
  background:
    radial-gradient(circle at 20% 20%, #8ec5ff 0%, #8ec5ff00 45%),
    linear-gradient(145deg, #76adc8 0%, #678f9c 52%, #5e727d 100%);
}

.trip-overlay {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(9, 13, 18, 0.02) 45%, rgba(9, 13, 18, 0.72) 100%);
  pointer-events: none;
}

.trip-text {
  position: absolute;
  left: 20px;
  right: 68px;
  bottom: 16px;
  color: #ffffff;
  z-index: 2;
}

.trip-text h3 {
  margin: 0;
  font-size: 40px;
  line-height: 1.2;
  letter-spacing: -0.01em;
  text-shadow: 0 2px 12px rgba(0, 0, 0, 0.35);
}

.menu-trigger {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 0;
  background: rgba(255, 255, 255, 0.9);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  z-index: 3;
  opacity: 0;
  transform: translateY(-4px) scale(1);
  pointer-events: none;
  overflow: hidden;
  transition:
    opacity 120ms ease,
    transform 120ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 140ms ease,
    box-shadow 180ms ease;
}

.menu-trigger::after {
  content: '';
  position: absolute;
  inset: 50%;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: radial-gradient(circle, rgba(17, 24, 39, 0.22) 0%, rgba(17, 24, 39, 0) 72%);
  transform: translate(-50%, -50%) scale(0.2);
  opacity: 0;
  pointer-events: none;
  transition:
    transform 220ms ease,
    opacity 220ms ease;
}

.trip-card:hover .menu-trigger,
.trip-card:focus-within .menu-trigger,
.menu-trigger.visible {
  opacity: 1;
  transform: translateY(0) scale(1);
  pointer-events: auto;
}

.menu-trigger span {
  position: relative;
  z-index: 1;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #13161a;
}

.menu-trigger:hover {
  background: #ffffff;
  box-shadow: 0 10px 22px rgba(15, 23, 42, 0.24);
  transform: translateY(0) scale(1.06);
}

.menu-trigger:active {
  transform: translateY(0) scale(0.84);
}

.menu-trigger:active::after {
  transform: translate(-50%, -50%) scale(2.2);
  opacity: 1;
}

.menu-popover {
  position: absolute;
  top: 50px;
  right: 12px;
  z-index: 4;
  min-width: 140px;
  border-radius: 12px;
  border: 1px solid #d9dde3;
  background: #fff;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.16);
  overflow: hidden;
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

@media (max-width: 980px) {
  .trip-card {
    border-radius: 18px;
  }

  .trip-text h3 {
    font-size: 28px;
  }
}

@media (max-width: 768px) {
  .trip-card {
    border-radius: 20px;
  }

  .trip-text {
    left: 18px;
    right: 66px;
    bottom: 14px;
  }

  .trip-text h3 {
    font-size: 22px;
    line-height: 1.18;
  }

  .menu-trigger {
    top: 14px;
    right: 14px;
    width: 38px;
    height: 38px;
    opacity: 1;
    transform: translateY(0) scale(1);
    pointer-events: auto;
  }

  .menu-popover {
    top: 58px;
    right: 14px;
  }
}

@media (hover: none), (pointer: coarse) {
  .menu-trigger {
    opacity: 1;
    transform: translateY(0) scale(1);
    pointer-events: auto;
  }
}
</style>
