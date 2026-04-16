const API_BASE_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'
const AI_PROVIDERS_ENDPOINT = `${API_BASE_URL}/api/v1/ai/providers`
const AI_CHAT_STREAM_ENDPOINT = `${API_BASE_URL}/api/v1/ai/chat/stream`

const isAiProvider = (value) => value !== null

const normalizeProvider = (provider) => {
  if (!provider || typeof provider !== 'object') {
    return null
  }

  const id = String(provider.id || '').trim()
  if (!id) {
    return null
  }

  const parsedModelOptions = Array.from(
    new Map(
      (Array.isArray(provider.modelOptions) ? provider.modelOptions : [])
        .map((option) => {
          if (!option || typeof option !== 'object' || Array.isArray(option)) {
            return null
          }

          const modelId = String(option.id || '').trim()
          if (!modelId) return null

          return [
            modelId,
            {
              id: modelId,
              webSearchSupported: Boolean(option.webSearchSupported)
            }
          ]
        })
        .filter(Boolean)
    ).values()
  )

  const models = parsedModelOptions.map((option) => option.id)
  const defaultModel = String(provider.defaultModel || provider.model || models[0] || '').trim()
  if (defaultModel && !models.includes(defaultModel)) {
    models.unshift(defaultModel)
    parsedModelOptions.unshift({
      id: defaultModel,
      webSearchSupported: false
    })
  }

  const webSearchSupportByModel = parsedModelOptions.reduce((accumulator, option) => {
    accumulator[option.id] = Boolean(option.webSearchSupported)
    return accumulator
  }, {})

  return {
    id,
    name: String(provider.name || id).trim() || id,
    type: String(provider.type || '').trim(),
    default: Boolean(provider.default),
    defaultModel: defaultModel || models[0] || '',
    models,
    modelOptions: parsedModelOptions,
    webSearchSupportByModel
  }
}

export async function fetchAiProviders() {
  try {
    const response = await fetch(AI_PROVIDERS_ENDPOINT, {
      method: 'GET'
    })

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }

    const data = await response.json()
    if (!data.success) {
      throw new Error(data.message || 'AI provider list failed')
    }

    const providers = Array.isArray(data.data?.providers)
      ? data.data.providers.map(normalizeProvider).filter(isAiProvider)
      : []

    const defaultProvider =
      providers.find((provider) => provider.id === String(data.data?.defaultProvider || '').trim()) ||
      providers.find((provider) => provider.default) ||
      providers[0] ||
      null
    const defaultModel = String(
      data.data?.defaultModel || defaultProvider?.defaultModel || defaultProvider?.models?.[0] || ''
    ).trim()

    return {
      defaultProvider: String(defaultProvider?.id || '').trim(),
      defaultModel,
      providers
    }
  } catch (error) {
    console.error('AI providers error:', error)
    throw error
  }
}

const normalizeChatHistory = (history = []) =>
  (Array.isArray(history) ? history : [])
    .map((item) => ({
      role: item?.role === 'assistant' ? 'assistant' : 'user',
      text: String(item?.text || '').trim()
    }))
    .filter((item) => Boolean(item.text))
    .slice(-16)

const parseSseEvent = (rawEvent = '') => {
  const normalized = String(rawEvent || '').replace(/\r/g, '')
  if (!normalized.trim()) return null

  const lines = normalized.split('\n')
  let event = 'message'
  const dataLines = []

  for (const line of lines) {
    if (!line) continue
    if (line.startsWith(':')) continue
    if (line.startsWith('event:')) {
      event = line.slice(6).trim() || 'message'
      continue
    }
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart())
    }
  }

  if (!dataLines.length) return null

  const rawData = dataLines.join('\n')
  try {
    return {
      event,
      data: JSON.parse(rawData)
    }
  } catch {
    return {
      event,
      data: rawData
    }
  }
}

const readSseStream = async (stream, { onEvent } = {}) => {
  const reader = stream?.getReader?.()
  if (!reader) {
    throw new Error('Streaming is not supported in this browser')
  }

  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { value, done } = await reader.read()
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done })
    buffer = buffer.replace(/\r\n/g, '\n')

    let separatorIndex = buffer.indexOf('\n\n')
    while (separatorIndex !== -1) {
      const rawEvent = buffer.slice(0, separatorIndex)
      buffer = buffer.slice(separatorIndex + 2)
      const parsed = parseSseEvent(rawEvent)
      if (parsed && typeof onEvent === 'function') {
        onEvent(parsed)
      }
      separatorIndex = buffer.indexOf('\n\n')
    }

    if (done) {
      const trailing = parseSseEvent(buffer)
      if (trailing && typeof onEvent === 'function') {
        onEvent(trailing)
      }
      break
    }
  }
}

export async function streamAiChatResponse({
  message = '',
  history = [],
  provider = '',
  model = '',
  webSearch,
  signal,
  onMeta,
  onStatus,
  onReplyDelta,
  onRecommendationItem,
  onComplete,
  onError
} = {}) {
  try {
    const payload = {
      message: String(message || '').trim()
    }
    const providerValue = typeof provider === 'string' ? provider.trim() : ''
    const modelValue = typeof model === 'string' ? model.trim() : ''
    const normalizedHistory = normalizeChatHistory(history)

    if (!payload.message) {
      throw new Error('Message is required')
    }
    if (providerValue) {
      payload.provider = providerValue
    }
    if (modelValue) {
      payload.model = modelValue
    }
    if (normalizedHistory.length) {
      payload.history = normalizedHistory
    }
    if (typeof webSearch === 'boolean') {
      payload.webSearch = webSearch
    }

    const response = await fetch(AI_CHAT_STREAM_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream'
      },
      body: JSON.stringify(payload),
      signal
    })

    if (!response.ok) {
      throw new Error(await extractApiError(response))
    }
    if (!response.body) {
      throw new Error('Streaming response body is unavailable')
    }

    let completePayload = null
    let streamError = null

    await readSseStream(response.body, {
      onEvent: ({ event, data }) => {
        if (event === 'meta') {
          onMeta?.(data)
          return
        }
        if (event === 'status') {
          onStatus?.(data)
          return
        }
        if (event === 'reply-delta') {
          onReplyDelta?.(String(data?.text || ''))
          return
        }
        if (event === 'recommendation-item') {
          onRecommendationItem?.(data)
          return
        }
        if (event === 'complete') {
          completePayload = data
          onComplete?.(data)
          return
        }
        if (event === 'error') {
          const messageText = String(data?.message || 'Assistant request failed')
          streamError = new Error(messageText)
          onError?.(streamError)
        }
      }
    })

    if (streamError) {
      throw streamError
    }
    if (!completePayload || typeof completePayload !== 'object') {
      throw new Error('Streaming response completed without a final payload')
    }

    return completePayload
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw error
    }

    console.error('AI chat stream error:', error)
    throw error
  }
}

async function extractApiError(response) {
  const contentType = String(response.headers.get('content-type') || '').toLowerCase()
  if (contentType.includes('application/json')) {
    const data = await response.json().catch(() => null)
    const message = String(data?.message || data?.error?.message || '').trim()
    if (message) {
      return message
    }
  }

  const text = String(await response.text().catch(() => '') || '').trim()
  return text || `HTTP ${response.status}`
}
