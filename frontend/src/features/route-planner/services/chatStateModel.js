import { normalizePlaceId } from './placeCoreUtils'
import { toLatLngLiteral } from './placesShared'

export const MAX_CHAT_TITLE_LENGTH = 120
export const MAX_MESSAGES = 180
export const MAX_MESSAGE_TEXT = 2200
export const MAX_RECOMMENDED_PLACES = 24
export const MAX_MESSAGE_RECOMMENDATIONS = 20
export const MAX_PLACE_TEXT = 240
export const MAX_AI_PROVIDER_TEXT = 80
export const MAX_AI_MODEL_TEXT = 120
export const MAX_MESSAGE_CITATIONS = 32
export const MAX_MESSAGE_SOURCES = 32

export const nowIso = () => new Date().toISOString()

export const buildChatId = () => `chat-${Date.now()}-${Math.trunc(Math.random() * 10000)}`

export const buildMessageId = (role = 'assistant') =>
  `${role === 'assistant' ? 'assistant' : 'user'}-${Date.now()}-${Math.trunc(Math.random() * 10000)}`

export const normalizeText = (value, maxLength = MAX_MESSAGE_TEXT) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, Math.max(1, Math.trunc(Number(maxLength) || MAX_MESSAGE_TEXT)))

export const normalizeMessageText = (value, maxLength = MAX_MESSAGE_TEXT) => {
  const normalized = String(value || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return normalized.slice(0, Math.max(1, Math.trunc(Number(maxLength) || MAX_MESSAGE_TEXT)))
}

export const normalizeNumberOrNull = (value) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return null
  return parsed
}

export const normalizeInteger = (value, fallback = 0) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(0, Math.trunc(parsed))
}

export const normalizeScrollTop = (value) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return 0
  return Math.max(0, Math.trunc(parsed))
}

export const normalizeChatTitle = (value) =>
  normalizeText(value || 'Untitled', MAX_CHAT_TITLE_LENGTH) || 'Untitled'

export const normalizeMessageCitation = (item) => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null

  const url = normalizeText(item.url, 2048)
  const title = normalizeText(item.title, MAX_PLACE_TEXT)
  const startIndex = Math.max(0, Math.trunc(Number(item.startIndex)))
  const endIndex = Math.max(0, Math.trunc(Number(item.endIndex)))
  if (!url || endIndex <= startIndex) return null

  return {
    startIndex,
    endIndex,
    url,
    title
  }
}

export const normalizeMessageCitations = (items = []) =>
  (Array.isArray(items) ? items : [])
    .map((item) => normalizeMessageCitation(item))
    .filter(Boolean)
    .slice(0, MAX_MESSAGE_CITATIONS)

export const normalizeMessageSource = (item) => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null

  const url = normalizeText(item.url, 2048)
  if (!url) return null

  return {
    url,
    title: normalizeText(item.title, MAX_PLACE_TEXT)
  }
}

export const normalizeMessageSources = (items = []) => {
  const normalized = []
  const seen = new Set()

  for (const item of Array.isArray(items) ? items : []) {
    const source = normalizeMessageSource(item)
    if (!source || seen.has(source.url)) continue
    seen.add(source.url)
    normalized.push(source)
    if (normalized.length >= MAX_MESSAGE_SOURCES) break
  }

  return normalized
}

export const normalizeRecommendationPlace = (item) => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null
  const placeId = normalizePlaceId(item.placeId || item.id || '')
  const position = toLatLngLiteral(item.position)
  if (!placeId || !position) return null

  const rating = normalizeNumberOrNull(item.rating)
  const reviews = normalizeInteger(item.reviews, 0)

  return {
    id: placeId,
    placeId,
    title: normalizeText(item.title || 'Recommended place', MAX_PLACE_TEXT) || 'Recommended place',
    name:
      normalizeText(item.name || item.title || 'Recommended place', MAX_PLACE_TEXT) ||
      'Recommended place',
    reason: normalizeText(item.reason, MAX_PLACE_TEXT),
    query: normalizeText(item.query, MAX_PLACE_TEXT),
    rating: rating === null ? null : Math.max(0, Math.min(5, rating)),
    reviews,
    type: normalizeText(item.type || 'Attraction', 80) || 'Attraction',
    location: normalizeText(item.location, MAX_PLACE_TEXT),
    image: normalizeText(item.image, 2048),
    position
  }
}

export const normalizeRecommendedPlaces = (items = [], { limit = MAX_RECOMMENDED_PLACES } = {}) =>
  (Array.isArray(items) ? items : [])
    .map((item) => normalizeRecommendationPlace(item))
    .filter(Boolean)
    .slice(0, Math.max(1, Math.trunc(Number(limit) || MAX_RECOMMENDED_PLACES)))

export const normalizeMessageRecommendationPlaces = (items = []) =>
  normalizeRecommendedPlaces(items, { limit: MAX_MESSAGE_RECOMMENDATIONS })

export const normalizeStoredMessage = (item, index = 0) => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null

  const role = item.role === 'assistant' ? 'assistant' : 'user'
  const text = normalizeMessageText(item.text, MAX_MESSAGE_TEXT)
  if (!text) return null

  const id = normalizeText(item.id, 128) || `${role}-${index}`
  const createdAt = normalizeText(item.createdAt, 64) || new Date(0).toISOString()
  const recommendationPlaces =
    role === 'assistant' ? normalizeMessageRecommendationPlaces(item.recommendationPlaces) : []
  const citations = role === 'assistant' ? normalizeMessageCitations(item.citations) : []
  const sources = role === 'assistant' ? normalizeMessageSources(item.sources) : []

  return {
    id,
    role,
    text,
    createdAt,
    ...(recommendationPlaces.length ? { recommendationPlaces } : {}),
    ...(citations.length ? { citations } : {}),
    ...(sources.length ? { sources } : {})
  }
}

export const normalizeStoredMessages = (items = []) =>
  (Array.isArray(items) ? items : [])
    .map((item, index) => normalizeStoredMessage(item, index))
    .filter(Boolean)
    .slice(-MAX_MESSAGES)

export const normalizeStoredChat = (item, index = 0) => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null

  const id = normalizeText(item.id, 80) || `chat-${index}`
  const createdAt = normalizeText(item.createdAt, 64) || new Date(0).toISOString()
  const updatedAt = normalizeText(item.updatedAt, 64) || createdAt

  return {
    id,
    title: normalizeChatTitle(item.title),
    createdAt,
    updatedAt,
    messages: normalizeStoredMessages(item.messages),
    recommendedPlaces: normalizeRecommendedPlaces(item.recommendedPlaces),
    activePlaceId: normalizePlaceId(item.activePlaceId || ''),
    panelScrollTop: normalizeScrollTop(item.panelScrollTop),
    aiProvider: normalizeText(item.aiProvider, MAX_AI_PROVIDER_TEXT),
    aiModel: normalizeText(item.aiModel, MAX_AI_MODEL_TEXT),
    webSearchEnabled: Boolean(item.webSearchEnabled)
  }
}

export const buildEmptyChatSession = ({ title = 'Untitled' } = {}) => {
  const createdAt = nowIso()
  return {
    id: buildChatId(),
    title: normalizeChatTitle(title),
    createdAt,
    updatedAt: createdAt,
    messages: [],
    recommendedPlaces: [],
    activePlaceId: '',
    panelScrollTop: 0,
    aiProvider: '',
    aiModel: '',
    webSearchEnabled: false
  }
}

export const isEmptyUntitledChat = (chat = {}) => {
  const normalizedTitle = String(chat?.title || '').trim().toLowerCase()
  const hasMessages = Array.isArray(chat?.messages) && chat.messages.length > 0
  const hasRecommendations =
    Array.isArray(chat?.recommendedPlaces) && chat.recommendedPlaces.length > 0

  return normalizedTitle === 'untitled' && !hasMessages && !hasRecommendations
}

export const buildChatMessage = ({
  role = 'assistant',
  text = '',
  recommendationPlaces = [],
  citations = [],
  sources = [],
  id = '',
  createdAt = ''
} = {}) => {
  const normalizedRole = role === 'assistant' ? 'assistant' : 'user'
  const normalizedText = normalizeMessageText(text, MAX_MESSAGE_TEXT)
  if (!normalizedText) return null

  const normalizedRecommendationPlaces =
    normalizedRole === 'assistant' ? normalizeMessageRecommendationPlaces(recommendationPlaces) : []
  const normalizedCitations =
    normalizedRole === 'assistant' ? normalizeMessageCitations(citations) : []
  const normalizedSources =
    normalizedRole === 'assistant' ? normalizeMessageSources(sources) : []

  return {
    id: normalizeText(id, 120) || buildMessageId(normalizedRole),
    role: normalizedRole,
    text: normalizedText,
    createdAt: normalizeText(createdAt, 64) || nowIso(),
    ...(normalizedRecommendationPlaces.length
      ? { recommendationPlaces: normalizedRecommendationPlaces }
      : {}),
    ...(normalizedCitations.length ? { citations: normalizedCitations } : {}),
    ...(normalizedSources.length ? { sources: normalizedSources } : {})
  }
}
