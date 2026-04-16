const resolveStorage = () => {
  if (typeof window === 'undefined') return null

  try {
    return window.localStorage || null
  } catch {
    return null
  }
}

export const canUseStorage = () => Boolean(resolveStorage())

export const readTextStorage = (key, fallback = '', { errorLabel = key } = {}) => {
  const storage = resolveStorage()
  if (!storage) return fallback

  try {
    const raw = storage.getItem(key)
    return raw == null ? fallback : String(raw)
  } catch (error) {
    console.warn(`Failed to read localStorage key: ${errorLabel}`, error)
    return fallback
  }
}

export const writeTextStorage = (key, value, { errorLabel = key } = {}) => {
  const storage = resolveStorage()
  if (!storage) return false

  try {
    storage.setItem(key, String(value))
    return true
  } catch (error) {
    console.warn(`Failed to write localStorage key: ${errorLabel}`, error)
    return false
  }
}

export const hasStorageKey = (key, { errorLabel = key } = {}) => {
  const storage = resolveStorage()
  if (!storage) return false

  try {
    return storage.getItem(key) !== null
  } catch (error) {
    console.warn(`Failed to inspect localStorage key: ${errorLabel}`, error)
    return false
  }
}

export const readJsonStorage = (key, fallback, { errorLabel = key } = {}) => {
  const storage = resolveStorage()
  if (!storage) return fallback

  try {
    const raw = storage.getItem(key)
    if (!raw) return fallback

    const parsed = JSON.parse(raw)
    return parsed == null ? fallback : parsed
  } catch (error) {
    console.warn(`Failed to read localStorage key: ${errorLabel}`, error)
    return fallback
  }
}

export const writeJsonStorage = (key, payload, { errorLabel = key } = {}) => {
  const storage = resolveStorage()
  if (!storage) return false

  try {
    storage.setItem(key, JSON.stringify(payload))
    return true
  } catch (error) {
    console.warn(`Failed to write localStorage key: ${errorLabel}`, error)
    return false
  }
}

export const removeStorageKey = (key, { errorLabel = key } = {}) => {
  const storage = resolveStorage()
  if (!storage) return false

  try {
    storage.removeItem(key)
    return true
  } catch (error) {
    console.warn(`Failed to clear localStorage key: ${errorLabel}`, error)
    return false
  }
}
