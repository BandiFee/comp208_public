import { canUseStorage, readJsonStorage, removeStorageKey, writeJsonStorage } from './storage/jsonStorage'
import {
  buildChatId,
  buildEmptyChatSession,
  isEmptyUntitledChat,
  normalizeStoredChat,
  normalizeText
} from './chatStateModel'

export const CHAT_STATE_STORAGE_KEY = 'mlm-chat-state-v3'
const LEGACY_CHAT_STATE_STORAGE_KEY_V2 = 'mlm-chat-state-v2'
const LEGACY_CHAT_STATE_STORAGE_KEY_V1 = 'mlm-chat-state-v1'
const CHAT_STATE_STORAGE_VERSION = 3
const MAX_CHATS = 80

const buildDefaultChat = () => buildEmptyChatSession()

const normalizeChats = (items = [], { allowEmpty = false } = {}) => {
  const normalized = (Array.isArray(items) ? items : [])
    .map((item, index) => normalizeStoredChat(item, index))
    .filter(Boolean)
    .slice(0, MAX_CHATS)

  if (normalized.length || allowEmpty) return normalized
  return [buildDefaultChat()]
}

const toTimestamp = (value) => {
  const parsed = Date.parse(String(value || ''))
  if (!Number.isFinite(parsed)) return 0
  return parsed
}

const dedupeEmptyUntitledChats = (chats = [], preferredActiveId = '') => {
  const normalizedActiveId = normalizeText(preferredActiveId, 80)
  const emptyUntitledChats = chats.filter((chat) => isEmptyUntitledChat(chat))
  if (emptyUntitledChats.length <= 1) return chats

  let keepId = ''
  if (
    normalizedActiveId &&
    chats.some((chat) => chat.id === normalizedActiveId && isEmptyUntitledChat(chat))
  ) {
    keepId = normalizedActiveId
  } else {
    let bestChat = emptyUntitledChats[0] || null
    let bestTimestamp = toTimestamp(bestChat?.updatedAt || bestChat?.createdAt)
    for (let index = 1; index < emptyUntitledChats.length; index += 1) {
      const candidate = emptyUntitledChats[index]
      const candidateTimestamp = toTimestamp(candidate?.updatedAt || candidate?.createdAt)
      if (candidateTimestamp > bestTimestamp) {
        bestChat = candidate
        bestTimestamp = candidateTimestamp
      }
    }
    keepId = String(bestChat?.id || '').trim()
  }

  return chats.filter((chat) => !isEmptyUntitledChat(chat) || chat.id === keepId)
}

const normalizeChatWorkspace = (payload) => {
  const source = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  const sourceHasChatsArray = Array.isArray(source.chats)
  const preferredActiveId = normalizeText(source.activeChatId, 80)
  const chats = dedupeEmptyUntitledChats(
    normalizeChats(source.chats, { allowEmpty: sourceHasChatsArray }),
    preferredActiveId
  )
  const activeChatId =
    chats.find((chat) => chat.id === preferredActiveId)?.id || chats[0]?.id || ''

  return {
    activeChatId,
    sidebarOpen: source.sidebarOpen !== false,
    searchQuery: normalizeText(source.searchQuery, 120),
    chats
  }
}

const migrateLegacyV1State = () => {
  const legacy = readJsonStorage(LEGACY_CHAT_STATE_STORAGE_KEY_V1, null, {
    errorLabel: 'Legacy chat state'
  })
  if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) return null

  const now = new Date().toISOString()
  const migratedChat = normalizeStoredChat({
    id: buildChatId(),
    title: 'Untitled',
    createdAt: now,
    updatedAt: now,
    messages: legacy.messages,
    recommendedPlaces: legacy.recommendedPlaces,
    activePlaceId: legacy.activePlaceId,
    panelScrollTop: legacy.panelScrollTop
  })
  if (!migratedChat) return null

  return normalizeChatWorkspace({
    activeChatId: migratedChat.id,
    sidebarOpen: true,
    searchQuery: '',
    chats: [migratedChat]
  })
}

const migrateLegacyV2State = () => {
  const legacy = readJsonStorage(LEGACY_CHAT_STATE_STORAGE_KEY_V2, null, {
    errorLabel: 'Legacy chat workspace'
  })
  if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) return null
  return normalizeChatWorkspace(legacy)
}

const clearLegacyStorageKeys = () => {
  removeStorageKey(LEGACY_CHAT_STATE_STORAGE_KEY_V2, {
    errorLabel: 'Legacy chat workspace'
  })
  removeStorageKey(LEGACY_CHAT_STATE_STORAGE_KEY_V1, {
    errorLabel: 'Legacy chat state'
  })
}

export const readChatWorkspace = () => {
  const fallback = normalizeChatWorkspace({})
  if (!canUseStorage()) return fallback

  const parsed = readJsonStorage(CHAT_STATE_STORAGE_KEY, null, {
    errorLabel: 'Chat workspace'
  })
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return normalizeChatWorkspace(parsed)
  }

  const migratedV2 = migrateLegacyV2State()
  if (migratedV2) {
    writeJsonStorage(
      CHAT_STATE_STORAGE_KEY,
      {
        version: CHAT_STATE_STORAGE_VERSION,
        ...migratedV2
      },
      { errorLabel: 'Chat workspace migration' }
    )
    clearLegacyStorageKeys()
    return migratedV2
  }

  const migratedV1 = migrateLegacyV1State()
  if (!migratedV1) return fallback

  writeJsonStorage(
    CHAT_STATE_STORAGE_KEY,
    {
      version: CHAT_STATE_STORAGE_VERSION,
      ...migratedV1
    },
    { errorLabel: 'Chat workspace migration' }
  )
  clearLegacyStorageKeys()
  return migratedV1
}

export const writeChatWorkspace = (payload = {}) => {
  if (!canUseStorage()) return false
  const normalized = normalizeChatWorkspace(payload)

  return writeJsonStorage(
    CHAT_STATE_STORAGE_KEY,
    {
      version: CHAT_STATE_STORAGE_VERSION,
      ...normalized
    },
    { errorLabel: 'Chat workspace' }
  )
}

export const clearChatWorkspace = () => {
  const clearedPrimary = removeStorageKey(CHAT_STATE_STORAGE_KEY, {
    errorLabel: 'Chat workspace'
  })
  clearLegacyStorageKeys()
  return clearedPrimary
}
