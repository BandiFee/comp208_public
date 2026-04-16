<script setup>
const props = defineProps({
  activeItem: { type: String, default: 'explore' }
})

const emit = defineEmits(['open-chat', 'open-trips', 'open-explore'])

const navItems = [
  {
    id: 'chat',
    label: 'Chats',
    eventName: 'open-chat'
  },
  {
    id: 'trips',
    label: 'Trips',
    eventName: 'open-trips'
  },
  {
    id: 'explore',
    label: 'Explore',
    eventName: 'open-explore'
  }
]

const onNavItemClick = (item) => {
  if (!item?.eventName) return
  emit(item.eventName)
}
</script>

<template>
  <nav class="explore-mobile-nav" aria-label="Explore mobile navigation">
    <button
      v-for="item in navItems"
      :key="item.id"
      type="button"
      class="mobile-nav-btn"
      :class="{ 'is-active': props.activeItem === item.id }"
      :aria-current="props.activeItem === item.id ? 'page' : null"
      :aria-label="item.label"
      @click="onNavItemClick(item)"
    >
      <span class="mobile-nav-icon" aria-hidden="true">
        <svg v-if="item.id === 'chat'" viewBox="0 0 24 24">
          <path d="M5 6h14v9H9l-4 3z"></path>
        </svg>
        <svg v-else-if="item.id === 'trips'" viewBox="0 0 24 24">
          <path d="M4 7h16v11H4z"></path>
          <path d="M8 7V5h8v2"></path>
        </svg>
        <svg v-else viewBox="0 0 24 24">
          <circle cx="11" cy="11" r="6"></circle>
          <path d="m16 16 5 5"></path>
        </svg>
      </span>
      <span class="mobile-nav-label">{{ item.label }}</span>
    </button>
  </nav>
</template>

<style scoped>
.explore-mobile-nav {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  padding: 10px 14px calc(10px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid rgba(229, 231, 235, 0.92);
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 -12px 28px rgba(15, 23, 42, 0.12);
  backdrop-filter: blur(14px);
}

.mobile-nav-btn {
  min-width: 0;
  border: 0;
  border-radius: 18px;
  background: transparent;
  color: #6b7280;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 4px;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, transform 140ms ease;
}

.mobile-nav-btn:active {
  transform: scale(0.97);
}

.mobile-nav-btn.is-active {
  background: #111827;
  color: #ffffff;
}

.mobile-nav-icon {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.mobile-nav-icon svg {
  width: 100%;
  height: 100%;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.mobile-nav-label {
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}
</style>
