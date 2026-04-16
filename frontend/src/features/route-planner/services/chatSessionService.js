import { normalizePlaceId } from './placeCoreUtils'
import {
  buildChatMessage,
  buildEmptyChatSession,
  buildMessageId,
  isEmptyUntitledChat,
  MAX_AI_MODEL_TEXT,
  MAX_AI_PROVIDER_TEXT,
  MAX_CHAT_TITLE_LENGTH,
  normalizeChatTitle,
  normalizeMessageRecommendationPlaces,
  normalizeMessageText,
  normalizeRecommendedPlaces,
  normalizeScrollTop,
  normalizeText,
  nowIso
} from './chatStateModel'

const LEGACY_FALLBACK_ASSISTANT_MESSAGE =
  'The assistant is temporarily unavailable. Please try again in a moment.'
export { buildChatMessage, buildEmptyChatSession }

export const getActiveChat = (workspace = {}) => {
  const chats = Array.isArray(workspace?.chats) ? workspace.chats : []
  const activeChatId = String(workspace?.activeChatId || '').trim()
  if (activeChatId) {
    const found = chats.find((chat) => chat.id === activeChatId)
    if (found) return found
  }
  return chats[0] || null
}

const updateChatById = (workspace = {}, chatId, updater) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId || typeof updater !== 'function') return workspace

  const chats = Array.isArray(workspace?.chats) ? workspace.chats : []
  const index = chats.findIndex((chat) => chat.id === normalizedChatId)
  if (index === -1) return workspace

  const current = chats[index]
  const nextChat = updater(current)
  if (!nextChat || nextChat === current) return workspace

  const nextChats = [...chats]
  nextChats[index] = nextChat

  return {
    ...workspace,
    chats: nextChats
  }
}

export const setSidebarOpen = (workspace = {}, sidebarOpen) => ({
  ...workspace,
  sidebarOpen: Boolean(sidebarOpen)
})

export const setSearchQuery = (workspace = {}, searchQuery = '') => ({
  ...workspace,
  searchQuery: normalizeText(searchQuery, 120)
})

export const createChatSession = (workspace = {}, { title = 'Untitled', activate = true } = {}) => {
  const chats = Array.isArray(workspace?.chats) ? workspace.chats : []
  const existingEmptyUntitled = chats.find((chat) => isEmptyUntitledChat(chat))
  if (existingEmptyUntitled) {
    if (!activate) {
      return {
        workspace,
        chat: existingEmptyUntitled
      }
    }

    return {
      workspace: {
        ...workspace,
        activeChatId: existingEmptyUntitled.id
      },
      chat: existingEmptyUntitled
    }
  }

  const nextChat = buildEmptyChatSession({ title })
  const nextWorkspace = {
    ...workspace,
    chats: [nextChat, ...chats]
  }

  if (!activate) return { workspace: nextWorkspace, chat: nextChat }

  return {
    workspace: {
      ...nextWorkspace,
      activeChatId: nextChat.id
    },
    chat: nextChat
  }
}

export const selectChatSession = (workspace = {}, chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return workspace
  const chats = Array.isArray(workspace?.chats) ? workspace.chats : []
  if (!chats.some((chat) => chat.id === normalizedChatId)) return workspace

  return {
    ...workspace,
    activeChatId: normalizedChatId
  }
}

export const renameChatSession = (workspace = {}, chatId, title) => {
  const normalizedTitle = normalizeChatTitle(title)
  if (!normalizedTitle) return workspace

  return updateChatById(workspace, chatId, (chat) => ({
    ...chat,
    title: normalizedTitle,
    updatedAt: nowIso()
  }))
}

export const deleteChatSession = (workspace = {}, chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return workspace

  const chats = Array.isArray(workspace?.chats) ? workspace.chats : []
  const targetIndex = chats.findIndex((chat) => chat.id === normalizedChatId)
  if (targetIndex === -1) return workspace

  const nextChats = chats.filter((chat) => chat.id !== normalizedChatId)
  if (!nextChats.length) {
    return {
      ...workspace,
      activeChatId: '',
      chats: []
    }
  }

  const activeChatId = String(workspace?.activeChatId || '').trim()
  if (activeChatId !== normalizedChatId) {
    return {
      ...workspace,
      chats: nextChats
    }
  }

  const nextActive = nextChats[Math.max(0, targetIndex - 1)]?.id || nextChats[0]?.id || ''
  return {
    ...workspace,
    activeChatId: nextActive,
    chats: nextChats
  }
}

const deriveAutoTitleFromFirstUserMessage = (text = '') => {
  const normalized = normalizeText(text, 300)
  if (!normalized) return 'Untitled'
  const firstSentence =
    normalized
      .split(/(?<=[.!?])\s+|\n+/)
      .map((item) => item.trim())
      .find(Boolean) || normalized

  return normalizeText(firstSentence, MAX_CHAT_TITLE_LENGTH) || 'Untitled'
}

const hasExistingUserMessage = (chat = {}) =>
  (Array.isArray(chat?.messages) ? chat.messages : []).some((message) => message?.role === 'user')

export const appendMessageToChat = (workspace = {}, chatId, message, { autoTitle = true } = {}) => {
  if (!message || typeof message !== 'object') return workspace
  const normalizedRole = message.role === 'assistant' ? 'assistant' : 'user'
  const messageToSave = buildChatMessage({
    ...message,
    role: normalizedRole,
    id: normalizeText(message.id, 120) || buildMessageId(normalizedRole),
    createdAt: normalizeText(message.createdAt, 64) || nowIso()
  })
  if (!messageToSave) return workspace

  return updateChatById(workspace, chatId, (chat) => {
    const hadUserMessage = hasExistingUserMessage(chat)
    const nextMessages = [...(Array.isArray(chat.messages) ? chat.messages : []), messageToSave]
    const shouldAutoTitle =
      autoTitle &&
      normalizedRole === 'user' &&
      !hadUserMessage &&
      String(chat.title || '').trim().toLowerCase() === 'untitled'

    return {
      ...chat,
      title: shouldAutoTitle ? deriveAutoTitleFromFirstUserMessage(messageToSave.text) : chat.title,
      messages: nextMessages,
      updatedAt: nowIso()
    }
  })
}

export const updateChatRecommendations = (workspace = {}, chatId, { recommendedPlaces = [], activePlaceId = '' } = {}) =>
  updateChatById(workspace, chatId, (chat) => ({
    ...chat,
    recommendedPlaces: normalizeRecommendedPlaces(recommendedPlaces),
    activePlaceId: normalizePlaceId(activePlaceId || ''),
    updatedAt: nowIso()
  }))

export const updateChatPanelScroll = (workspace = {}, chatId, panelScrollTop = 0) =>
  updateChatById(workspace, chatId, (chat) => ({
    ...chat,
    panelScrollTop: normalizeScrollTop(panelScrollTop)
  }))

export const updateChatAiSettings = (
  workspace = {},
  chatId,
  {
    aiProvider,
    aiModel,
    webSearchEnabled
  } = {}
) =>
  updateChatById(workspace, chatId, (chat) => ({
    ...chat,
    ...(aiProvider !== undefined
      ? { aiProvider: normalizeText(aiProvider, MAX_AI_PROVIDER_TEXT) }
      : {}),
    ...(aiModel !== undefined
      ? { aiModel: normalizeText(aiModel, MAX_AI_MODEL_TEXT) }
      : {}),
    ...(webSearchEnabled !== undefined
      ? { webSearchEnabled: Boolean(webSearchEnabled) }
      : {}),
    updatedAt: nowIso()
  }))

export const buildAggregatedRecommendationsFromMessages = (messages = [], { limit = 24 } = {}) => {
  const maxCount = Math.max(1, Math.trunc(Number(limit) || 24))
  const deduped = new Map()

  for (const message of Array.isArray(messages) ? messages : []) {
    const recommendationPlaces = normalizeMessageRecommendationPlaces(message?.recommendationPlaces)
    if (!recommendationPlaces.length) continue

    for (const place of recommendationPlaces) {
      const placeId = normalizePlaceId(place?.placeId || place?.id || '')
      if (!placeId) continue

      if (deduped.has(placeId)) {
        deduped.delete(placeId)
      }
      deduped.set(placeId, {
        ...place,
        id: placeId,
        placeId
      })

      if (deduped.size > maxCount) {
        const oldestKey = deduped.keys().next().value
        if (oldestKey) {
          deduped.delete(oldestKey)
        }
      }
    }
  }

  return Array.from(deduped.values())
}

export const buildApiHistoryMessages = (chat = {}, { limit = 16 } = {}) => {
  const maxCount = Math.max(1, Math.trunc(Number(limit) || 16))
  const messages = Array.isArray(chat?.messages) ? chat.messages : []
  return messages
    .filter((item) => {
      const role = item?.role === 'assistant' ? 'assistant' : item?.role === 'user' ? 'user' : ''
      if (!role) return false
      if (
        role === 'assistant' &&
        String(item?.text || '').trim() === LEGACY_FALLBACK_ASSISTANT_MESSAGE
      ) {
        return false
      }

      return true
    })
    .map((item) => ({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      text: normalizeMessageText(item.text, 2000)
    }))
    .filter((item) => Boolean(item.text))
    .slice(-maxCount)
}
