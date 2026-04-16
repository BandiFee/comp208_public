<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { SITE_CREATOR, SITE_NAME } from '../../../seo/siteMetadata'
import AiModeButton from './AiModeButton.vue'

const props = defineProps({
  dockExpanded: { type: Boolean, default: true },
  deferExpandedExtras: { type: Boolean, default: false },
  expandedExtrasDelayMs: { type: Number, default: 240 },
  activeItemOverride: { type: String, default: '' }
})

const emit = defineEmits([
  'toggle-dock',
  'open-chat',
  'new-chat',
  'open-trips',
  'open-explore'
])

const navItems = [
  {
    id: 'chats',
    label: 'Chats',
    meta: 'Ask AI for itinerary ideas',
    ariaLabel: 'Chats'
  },
  {
    id: 'trips',
    label: 'Trips',
    meta: 'Manage saved route stops',
    ariaLabel: 'Trips'
  },
  {
    id: 'explore',
    label: 'Explore',
    meta: 'Find places on the map',
    ariaLabel: 'Explore'
  }
]

const currentYear = new Date().getFullYear()
const route = useRoute()

const activeRouteView = computed(() => {
  const path = route.path || ''
  if (path.startsWith('/chat')) return 'chat'
  if (path.startsWith('/explore')) return 'explore'
  if (path.startsWith('/trips') || path.startsWith('/trip/')) return 'trips'
  return ''
})

const resolvedActiveView = computed(() => {
  const override = String(props.activeItemOverride || '').trim().toLowerCase()
  if (!override) return activeRouteView.value
  if (override === 'chat' || override === 'chats') return 'chat'
  if (override === 'trips') return 'trips'
  if (override === 'explore') return 'explore'
  return activeRouteView.value
})

const isItemActive = (id) => {
  if (id === 'chats') return resolvedActiveView.value === 'chat'
  if (id === 'trips') return resolvedActiveView.value === 'trips'
  if (id === 'explore') return resolvedActiveView.value === 'explore'
  return false
}

const onNavItemClick = (id) => {
  if (id === 'chats') {
    emit('open-chat')
    return
  }
  if (id === 'trips') {
    emit('open-trips')
    return
  }
  if (id === 'explore') {
    emit('open-explore')
  }
}

const showExpandedExtras = ref(Boolean(props.dockExpanded))
let expandedExtrasTimer = null

const clearExpandedExtrasTimer = () => {
  if (expandedExtrasTimer === null) return
  clearTimeout(expandedExtrasTimer)
  expandedExtrasTimer = null
}

const getExpandedExtrasDelayMs = () => {
  const value = Number(props.expandedExtrasDelayMs)
  if (!Number.isFinite(value) || value < 0) return 0
  return Math.trunc(value)
}

watch(
  () => props.dockExpanded,
  (isExpanded) => {
    clearExpandedExtrasTimer()

    if (!isExpanded) {
      showExpandedExtras.value = false
      return
    }

    if (!props.deferExpandedExtras) {
      showExpandedExtras.value = true
      return
    }

    const delayMs = getExpandedExtrasDelayMs()
    if (delayMs <= 0) {
      showExpandedExtras.value = true
      return
    }

    showExpandedExtras.value = false
    expandedExtrasTimer = setTimeout(() => {
      expandedExtrasTimer = null
      if (props.dockExpanded) {
        showExpandedExtras.value = true
      }
    }, delayMs)
  }
)

watch(
  () => props.deferExpandedExtras,
  (deferExpandedExtras) => {
    if (!props.dockExpanded) return
    if (!deferExpandedExtras) {
      clearExpandedExtrasTimer()
      showExpandedExtras.value = true
    }
  }
)

onBeforeUnmount(() => {
  clearExpandedExtrasTimer()
})
</script>

<template>
  <nav class="dock-shell" :class="{ collapsed: !dockExpanded }" aria-label="Main sidebar">
    <header class="dock-head">
      <RouterLink to="/" class="brand-block" aria-label="SíTrip home">
        <img class="brand-mark" src="/favicon-256.ico" alt="" />
        <div class="brand-copy">
          <span class="brand-title">{{ SITE_NAME }}</span>
          <span class="brand-subtitle">Plan better travel days</span>
        </div>
      </RouterLink>

      <button
        type="button"
        class="collapse-btn"
        :aria-label="dockExpanded ? 'Collapse sidebar' : 'Expand sidebar'"
        @click="emit('toggle-dock')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path v-if="dockExpanded" d="m14 6-6 6 6 6"></path>
          <path v-else d="m10 6 6 6-6 6"></path>
        </svg>
      </button>
    </header>

    <div class="dock-scroll">
      <button
        v-for="item in navItems"
        :key="item.id"
        type="button"
        class="nav-btn"
        :class="{ active: isItemActive(item.id) }"
        :aria-label="item.ariaLabel"
        :title="!dockExpanded ? item.label : null"
        @click="onNavItemClick(item.id)"
      >
        <span class="nav-icon" aria-hidden="true">
          <svg v-if="item.id === 'chats'" viewBox="0 0 24 24">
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

        <span class="nav-copy">
          <span class="nav-label">{{ item.label }}</span>
          <span class="nav-meta">{{ item.meta }}</span>
        </span>
      </button>

      <AiModeButton
        class="new-chat-btn dock-ai-mode-btn"
        :icon-only="!dockExpanded"
        label="New Chat"
        aria-label="New Chat"
        :title="!dockExpanded ? 'New Chat' : ''"
        @click="emit('new-chat')"
      />

      <section v-if="showExpandedExtras" class="hint-card" aria-hidden="true">
        <div class="hint-title">Quick tip</div>
        <p class="hint-body">Search in Explore, then add places into Trips to build your plan faster.</p>
      </section>
    </div>

    <footer class="dock-foot">
      <RouterLink
        to="/privacy"
        class="dock-privacy-link"
        aria-label="Privacy policy"
        :title="!dockExpanded ? 'Privacy' : null"
      >
        <span class="dock-privacy-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M12 3 5 6v5c0 5 3.4 8.6 7 10 3.6-1.4 7-5 7-10V6z"></path>
            <path d="M9.5 12.5 11 14l3.5-4"></path>
          </svg>
        </span>
        <span v-if="showExpandedExtras" class="dock-privacy-copy">Privacy</span>
      </RouterLink>

      <template v-if="showExpandedExtras">
        <div class="dock-copyright">{{ currentYear }} {{ SITE_NAME }}.</div>
        <div class="dock-copyright-note">Built by COMP208-Group5 <br/> University of Liverpool Year 25-26</div>
      </template>
    </footer>
  </nav>
</template>

<style scoped>
.dock-shell {
  --pad-inline: 10px;
  --rail-size: 24px;
  --rail-chip-size: 48px;
  --toggle-size: 42px;
  --item-radius: 16px;
  --collapsed-available-size: calc(100% - (var(--pad-inline) * 2));
  --collapsed-slot-size: clamp(32px, var(--collapsed-available-size), var(--rail-chip-size));
  --collapsed-icon-size: clamp(18px, calc(var(--collapsed-slot-size) * 0.46), var(--rail-size));
  --collapsed-toggle-size: clamp(28px, calc(var(--collapsed-available-size) - 4px), var(--toggle-size));
  --collapsed-item-radius: clamp(12px, calc(var(--collapsed-slot-size) * 0.3), 14px);

  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 10px var(--pad-inline) 12px;
  display: flex;
  flex-direction: column;
  font-family: 'Google Sans', Roboto, 'Noto Sans', sans-serif;
  background: linear-gradient(180deg, #ffffff 0%, #f8fbff 100%);
  color: #111827;
  overflow: hidden;
}

.dock-head {
  min-height: 46px;
  padding: 2px 0 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid #edf1f4;
}

.brand-block {
  min-width: 0;
  flex: 1;
  display: flex;
  align-items: center;
  gap: 10px;
  overflow: hidden;
  color: inherit;
  text-decoration: none;
  transition: opacity 140ms ease;
}

.brand-block:hover,
.brand-block:focus-visible {
  opacity: 0.82;
}

.brand-mark {
  width: 22px;
  height: 22px;
  flex: 0 0 22px;
  object-fit: contain;
  display: block;
}

.brand-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.brand-title {
  font-size: 18px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.01em;
  color: #111827;
  white-space: nowrap;
}

.brand-subtitle {
  font-size: 12px;
  font-weight: 500;
  line-height: 1.2;
  color: #64748b;
  white-space: nowrap;
}

.collapse-btn {
  margin-left: auto;
  width: var(--toggle-size);
  height: var(--toggle-size);
  flex: 0 0 var(--toggle-size);
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: #4b5563;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 140ms ease;
}

.collapse-btn:hover {
  background: #f4f6f8;
}

.collapse-btn svg {
  width: 20px;
  height: 20px;
  stroke: currentColor;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.dock-scroll {
  flex: 1;
  min-height: 0;
  padding: 12px 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.dock-scroll::-webkit-scrollbar {
  display: none;
}

.nav-btn {
  width: 100%;
  min-height: 58px;
  border: 0;
  border-radius: var(--item-radius);
  background: transparent;
  color: #111827;
  cursor: pointer;
  padding: 0 var(--pad-inline);
  position: relative;

  display: grid;
  grid-template-columns: var(--rail-size) minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 12px;
  transition: background-color 140ms ease, color 140ms ease;
}

.nav-btn:hover {
  background: #f3f7fb;
}

.nav-btn.active {
  background: #eaf1fa;
  box-shadow: inset 0 0 0 1px #d7e3f2;
}

.nav-icon {
  width: var(--rail-size);
  height: var(--rail-size);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  position: relative;
  z-index: 1;
}

.nav-icon svg {
  width: 100%;
  height: 100%;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.nav-copy {
  min-width: 0;
  max-width: 170px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  opacity: 1;
  transform: translateX(0);
  transition: max-width 220ms ease, opacity 160ms ease, transform 220ms ease;
}

.nav-label,
.nav-meta {
  width: 100%;
  overflow: hidden;
  white-space: nowrap;
}

.nav-label {
  font-size: 16px;
  font-weight: 600;
  line-height: 1;
  color: #111827;
}

.nav-meta {
  font-size: 12px;
  font-weight: 500;
  line-height: 1.2;
  color: #64748b;
}

.new-chat-btn {
  width: 100%;
  min-height: 52px;
  margin-top: 2px;
  position: relative;
}

.hint-card {
  margin-top: auto;
  border: 1px solid #e2eaf3;
  border-radius: 14px;
  padding: 12px;
  background: linear-gradient(160deg, #f8fbff 0%, #eef5ff 100%);
}

.hint-title {
  margin-bottom: 6px;
  font-size: 12px;
  font-weight: 700;
  color: #334155;
}

.hint-body {
  margin: 0;
  font-size: 12px;
  line-height: 1.35;
  color: #475569;
}

.dock-foot {
  min-height: 68px;
  padding: 14px 0 10px;
  border-top: 1px solid #edf1f4;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 10px;
}

.dock-privacy-link {
  min-height: 40px;
  border-radius: 14px;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 0 12px;
  color: #111827;
  text-decoration: none;
  background: #ffffff;
  border: 1px solid #e5e7eb;
  box-shadow: 0 10px 24px rgba(17, 24, 39, 0.06);
  transition: transform 140ms ease, border-color 140ms ease, background-color 140ms ease;
}

.dock-privacy-link:hover,
.dock-privacy-link:focus-visible {
  transform: translateY(-1px);
  border-color: #d1d5db;
  background: #f9fafb;
}

.dock-privacy-icon {
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #111827;
}

.dock-privacy-icon svg {
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.85;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.dock-privacy-copy {
  font-size: 13px;
  font-weight: 700;
}

.dock-copyright,
.dock-copyright-note {
  font-size: 11px;
  line-height: 1.3;
  color: #64748b;
  overflow-wrap: anywhere;
}

.dock-copyright {
  font-weight: 600;
  color: #475569;
}

.dock-shell.collapsed .dock-head {
  justify-content: flex-start;
  gap: 0;
}

.dock-shell.collapsed .brand-block {
  display: none;
}

.dock-shell.collapsed .collapse-btn {
  margin-left: auto;
  margin-right: auto;
  width: var(--collapsed-toggle-size);
  height: var(--collapsed-toggle-size);
  flex: 0 0 var(--collapsed-toggle-size);
  border-radius: clamp(10px, calc(var(--collapsed-toggle-size) * 0.3), 12px);
}

.dock-shell.collapsed .collapse-btn svg {
  width: clamp(16px, calc(var(--collapsed-toggle-size) * 0.48), 20px);
  height: clamp(16px, calc(var(--collapsed-toggle-size) * 0.48), 20px);
}

.dock-shell.collapsed .nav-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  grid-template-columns: none;
  column-gap: 0;
  padding: 0;
  min-height: calc(var(--collapsed-slot-size) + 10px);
  border-radius: var(--collapsed-item-radius);
}

.dock-shell.collapsed .nav-btn::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  width: var(--collapsed-slot-size);
  height: var(--collapsed-slot-size);
  border-radius: var(--collapsed-item-radius);
  transform: translate(-50%, -50%);
  background: transparent;
  border: 1px solid transparent;
  pointer-events: none;
  transition: background-color 140ms ease, border-color 140ms ease;
}

.dock-shell.collapsed .nav-btn:hover {
  background: transparent;
}

.dock-shell.collapsed .nav-btn:hover::before {
  background: #f3f7fb;
}

.dock-shell.collapsed .nav-btn.active {
  background: transparent;
  box-shadow: none;
}

.dock-shell.collapsed .nav-btn.active::before {
  background: #eaf1fa;
  border-color: #d7e3f2;
}

.dock-shell.collapsed .nav-icon {
  width: var(--collapsed-icon-size);
  height: var(--collapsed-icon-size);
  flex: 0 0 var(--collapsed-icon-size);
}

.dock-shell.collapsed .nav-copy {
  max-width: 0;
  opacity: 0;
  transform: translateX(-6px);
  pointer-events: none;
}

.dock-shell.collapsed .new-chat-btn {
  width: 100%;
  min-width: 0;
  padding: 0;
  background: transparent;
}

.dock-ai-mode-btn {
  width: 100%;
  min-height: 52px;
  justify-content: center;
  display: inline-flex;
}

.dock-shell.collapsed .dock-ai-mode-btn {
  width: var(--collapsed-slot-size);
  min-width: var(--collapsed-slot-size);
  min-height: var(--collapsed-slot-size);
  margin: 0 auto;
  --ai-mode-icon-only-size: var(--collapsed-slot-size);
  --ai-mode-ring-gap: clamp(1px, calc(var(--collapsed-slot-size) * 0.05), 2px);
  --ai-mode-icon-only-font-size: clamp(15px, calc(var(--collapsed-slot-size) * 0.42), 18px);
}

.dock-shell.collapsed .dock-ai-mode-btn.icon-only {
  border-radius: 999px;
}

.dock-shell.collapsed .dock-foot {
  align-items: center;
}

.dock-shell.collapsed .dock-privacy-link {
  width: 40px;
  min-width: 40px;
  padding: 0;
  justify-content: center;
}

@media (max-width: 920px) {
  .dock-shell {
    --pad-inline: 8px;
    --rail-size: 22px;
    --rail-chip-size: 44px;
    --toggle-size: 38px;
    padding-top: 8px;
    padding-bottom: 10px;
  }

  .nav-btn {
    min-height: 52px;
    border-radius: 14px;
  }

  .nav-label {
    font-size: 15px;
  }

  .nav-meta,
  .brand-subtitle {
    font-size: 11px;
  }

  .hint-card {
    display: none;
  }

  .new-chat-btn {
    min-height: 48px;
  }

  .dock-ai-mode-btn {
    min-height: 48px;
  }

  .dock-foot {
    min-height: 60px;
    padding-top: 12px;
    padding-bottom: 8px;
  }
}

@media (max-width: 640px) {
  .dock-shell {
    --pad-inline: 7px;
    --rail-size: 20px;
    --rail-chip-size: 40px;
    --toggle-size: 34px;
    padding-top: 6px;
    padding-bottom: 8px;
  }

  .dock-head {
    min-height: 42px;
    padding-bottom: 8px;
  }

  .nav-btn {
    min-height: 44px;
    border-radius: 12px;
  }

  .nav-label {
    font-size: 14px;
  }

  .nav-meta,
  .brand-subtitle {
    display: none;
  }

  .new-chat-btn {
    min-height: 40px;
  }

  .dock-ai-mode-btn {
    min-height: 40px;
  }

  .dock-copyright,
  .dock-copyright-note {
    font-size: 10px;
  }
}
</style>
