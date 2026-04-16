import { ref } from 'vue'
import { readTextStorage, writeTextStorage } from '../services/storage/jsonStorage'

const DOCK_STORAGE_KEY = 'route-planner-ui-dock-expanded-v1'
const CHAT_MAP_PANEL_COLLAPSED_STORAGE_KEY = 'route-planner-ui-chat-map-panel-collapsed-v1'
const EXPLORE_MAP_PANEL_COLLAPSED_STORAGE_KEY = 'route-planner-ui-explore-map-panel-collapsed-v1'

const dockExpanded = ref(true)
const chatMapPanelCollapsed = ref(false)
const exploreMapPanelCollapsed = ref(false)
let initialized = false

const readFlag = (rawValue, fallbackValue) => {
  if (rawValue === '1') return true
  if (rawValue === '0') return false
  return fallbackValue
}

const readPersistedState = () => {
  dockExpanded.value = readFlag(
    readTextStorage(DOCK_STORAGE_KEY, '', { errorLabel: 'Route planner UI state' }),
    true
  )
  chatMapPanelCollapsed.value = readFlag(
    readTextStorage(CHAT_MAP_PANEL_COLLAPSED_STORAGE_KEY, '', { errorLabel: 'Route planner UI state' }),
    false
  )
  exploreMapPanelCollapsed.value = readFlag(
    readTextStorage(EXPLORE_MAP_PANEL_COLLAPSED_STORAGE_KEY, '', { errorLabel: 'Route planner UI state' }),
    false
  )
}

const persistFlag = (storageKey, value, errorLabel) => {
  writeTextStorage(storageKey, value ? '1' : '0', { errorLabel })
}

const persistDockState = () => {
  persistFlag(DOCK_STORAGE_KEY, dockExpanded.value, 'Failed to persist sidebar state')
}

const persistChatMapPanelState = () => {
  persistFlag(
    CHAT_MAP_PANEL_COLLAPSED_STORAGE_KEY,
    chatMapPanelCollapsed.value,
    'Failed to persist chat map panel state'
  )
}

const persistExploreMapPanelState = () => {
  persistFlag(
    EXPLORE_MAP_PANEL_COLLAPSED_STORAGE_KEY,
    exploreMapPanelCollapsed.value,
    'Failed to persist explore map panel state'
  )
}

export const useRoutePlannerUiState = () => {
  if (!initialized) {
    initialized = true
    readPersistedState()
  }

  const setDockExpanded = (value) => {
    dockExpanded.value = Boolean(value)
    persistDockState()
  }

  const setChatMapPanelCollapsed = (value) => {
    chatMapPanelCollapsed.value = Boolean(value)
    persistChatMapPanelState()
  }

  const setExploreMapPanelCollapsed = (value) => {
    exploreMapPanelCollapsed.value = Boolean(value)
    persistExploreMapPanelState()
  }

  const toggleDock = () => {
    setDockExpanded(!dockExpanded.value)
  }

  return {
    dockExpanded,
    chatMapPanelCollapsed,
    exploreMapPanelCollapsed,
    setDockExpanded,
    setChatMapPanelCollapsed,
    setExploreMapPanelCollapsed,
    toggleDock
  }
}
