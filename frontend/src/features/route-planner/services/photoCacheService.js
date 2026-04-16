import { buildPhotoProxyUrl } from './mapsProxyApi'
import { canUseStorage, readJsonStorage, writeJsonStorage } from './storage/jsonStorage'

const PHOTO_URL_MEMO_MAX_ENTRIES = 400
const PLACE_PHOTO_REF_MEMO_MAX_ENTRIES = 400
const PLACE_PHOTO_REF_TTL_MS = 30 * 60 * 1000

const PERSISTENT_CACHE_NAME = 'maps-photo-v1'
const PERSISTENT_INDEX_KEY = 'maps-photo-index-v1'
const PERSISTENT_CACHE_MAX_ENTRIES = 1200
const PREFETCH_CONCURRENCY = 3

const photoUrlMemo = new Map()
const placePhotoRefMemo = new Map()
const inflightPhotoLoads = new Map()

let persistentIndexLoaded = false
let persistentIndexState = { entries: {} }

const canUseBrowserApis = () => typeof window !== 'undefined'

const supportsCacheStorage = () => canUseBrowserApis() && Boolean(window.caches)

const supportsLocalStorage = () => canUseStorage()

const normalizePlaceId = (value) => String(value || '').replace(/^places\//, '').trim()

const normalizePhotoRef = (value) => String(value || '').trim()

const normalizePhotoSize = (size = {}) => {
  const maxWidthRaw = Number(size?.maxWidth)
  const maxHeightRaw = Number(size?.maxHeight)
  const maxWidth = Number.isFinite(maxWidthRaw) && maxWidthRaw > 0 ? Math.trunc(maxWidthRaw) : 0
  const maxHeight = Number.isFinite(maxHeightRaw) && maxHeightRaw > 0 ? Math.trunc(maxHeightRaw) : 0

  return {
    maxWidth,
    maxHeight
  }
}

const buildPhotoUrlMemoKey = (photoRef, size = {}) => {
  const normalizedSize = normalizePhotoSize(size)
  return `${normalizePhotoRef(photoRef)}|${normalizedSize.maxWidth}|${normalizedSize.maxHeight}`
}

const withInflight = (key, task) => {
  if (!key || typeof task !== 'function') {
    return Promise.resolve(task?.())
  }

  const existing = inflightPhotoLoads.get(key)
  if (existing) return existing

  const pending = Promise.resolve()
    .then(task)
    .finally(() => {
      inflightPhotoLoads.delete(key)
    })
  inflightPhotoLoads.set(key, pending)
  return pending
}

const setMapEntryWithLimit = (map, key, value, maxEntries) => {
  if (map.has(key)) {
    map.delete(key)
  }
  map.set(key, value)

  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value
    if (!oldestKey) break
    map.delete(oldestKey)
  }
}

const touchMapEntry = (map, key) => {
  if (!map.has(key)) return null
  const value = map.get(key)
  map.delete(key)
  map.set(key, value)
  return value
}

const isPhotoProxyUrl = (value) => {
  const normalized = String(value || '').trim()
  if (!normalized) return false

  try {
    const parsed = new URL(normalized, canUseBrowserApis() ? window.location.origin : 'http://localhost')
    return parsed.pathname.includes('/api/v1/maps/place-photo') && parsed.searchParams.has('photoRef')
  } catch {
    return normalized.includes('/api/v1/maps/place-photo')
  }
}

const normalizePhotoUrl = (value) => {
  const normalized = String(value || '').trim()
  if (!normalized || !isPhotoProxyUrl(normalized)) return ''

  try {
    const parsed = new URL(normalized, canUseBrowserApis() ? window.location.origin : 'http://localhost')
    return parsed.toString()
  } catch {
    return normalized
  }
}

const ensurePersistentIndexLoaded = () => {
  if (persistentIndexLoaded) return
  persistentIndexLoaded = true

  if (!supportsLocalStorage()) return

  const parsed = readJsonStorage(PERSISTENT_INDEX_KEY, {}, {
    errorLabel: 'Maps photo persistent index'
  })
  const entries = parsed?.entries
  if (!entries || typeof entries !== 'object') {
    persistentIndexState = { entries: {} }
    return
  }

  const sanitized = {}
  for (const [url, entry] of Object.entries(entries)) {
    if (!isPhotoProxyUrl(url) || !entry || typeof entry !== 'object') continue
    const lastAccess = Number(entry.lastAccess)
    const createdAt = Number(entry.createdAt)
    sanitized[url] = {
      lastAccess: Number.isFinite(lastAccess) ? Math.trunc(lastAccess) : Date.now(),
      createdAt: Number.isFinite(createdAt) ? Math.trunc(createdAt) : Date.now()
    }
  }

  persistentIndexState = { entries: sanitized }
}

const persistPersistentIndex = () => {
  if (!supportsLocalStorage()) return
  writeJsonStorage(PERSISTENT_INDEX_KEY, persistentIndexState, {
    errorLabel: 'Maps photo persistent index'
  })
}

const touchPersistentIndex = (url, { createIfMissing = false } = {}) => {
  const normalizedUrl = normalizePhotoUrl(url)
  if (!normalizedUrl) return false

  ensurePersistentIndexLoaded()
  const existing = persistentIndexState.entries[normalizedUrl]
  if (!existing && !createIfMissing) return false

  const now = Date.now()
  persistentIndexState.entries[normalizedUrl] = {
    createdAt: existing?.createdAt || now,
    lastAccess: now
  }
  persistPersistentIndex()
  return true
}

const openPersistentCache = async () => {
  if (!supportsCacheStorage()) return null
  try {
    return await window.caches.open(PERSISTENT_CACHE_NAME)
  } catch {
    return null
  }
}

const prunePersistentCache = async (cache) => {
  if (!cache) return
  ensurePersistentIndexLoaded()

  const entries = Object.entries(persistentIndexState.entries)
  if (entries.length <= PERSISTENT_CACHE_MAX_ENTRIES) return

  entries.sort((left, right) => {
    const leftAccess = Number(left?.[1]?.lastAccess) || 0
    const rightAccess = Number(right?.[1]?.lastAccess) || 0
    return leftAccess - rightAccess
  })

  const removeCount = entries.length - PERSISTENT_CACHE_MAX_ENTRIES
  for (let index = 0; index < removeCount; index += 1) {
    const [url] = entries[index]
    delete persistentIndexState.entries[url]
    try {
      await cache.delete(url)
    } catch {
      // Ignore individual delete failures.
    }
  }

  persistPersistentIndex()
}

const resolveCachedPhotoRefByPlaceId = (placeId) => {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return ''

  const entry = touchMapEntry(placePhotoRefMemo, normalizedPlaceId)
  if (!entry) return ''

  if (Number(entry.expiresAt) <= Date.now()) {
    placePhotoRefMemo.delete(normalizedPlaceId)
    return ''
  }

  return normalizePhotoRef(entry.photoRef)
}

export function getPhotoUrl(photoRef, size = {}) {
  const normalizedPhotoRef = normalizePhotoRef(photoRef)
  if (!normalizedPhotoRef) return ''

  const normalizedSize = normalizePhotoSize(size)
  const memoKey = buildPhotoUrlMemoKey(normalizedPhotoRef, normalizedSize)
  const cachedUrl = touchMapEntry(photoUrlMemo, memoKey)
  if (typeof cachedUrl === 'string' && cachedUrl) {
    return cachedUrl
  }

  try {
    const url = buildPhotoProxyUrl(normalizedPhotoRef, normalizedSize)
    if (!url) return ''
    setMapEntryWithLimit(photoUrlMemo, memoKey, url, PHOTO_URL_MEMO_MAX_ENTRIES)
    return url
  } catch {
    return ''
  }
}

export function rememberPlacePhotoRef(placeId, photoRef) {
  const normalizedPlaceId = normalizePlaceId(placeId)
  const normalizedPhotoRef = normalizePhotoRef(photoRef)
  if (!normalizedPlaceId || !normalizedPhotoRef) return ''

  setMapEntryWithLimit(
    placePhotoRefMemo,
    normalizedPlaceId,
    {
      photoRef: normalizedPhotoRef,
      expiresAt: Date.now() + PLACE_PHOTO_REF_TTL_MS
    },
    PLACE_PHOTO_REF_MEMO_MAX_ENTRIES
  )

  return normalizedPhotoRef
}

export async function resolvePhotoUrlByPlaceId({ placeId, size = {}, loadPhotoRef } = {}) {
  const normalizedPlaceId = normalizePlaceId(placeId)
  if (!normalizedPlaceId) return ''

  const normalizedSize = normalizePhotoSize(size)
  const inflightKey = `resolve:${normalizedPlaceId}:${normalizedSize.maxWidth}:${normalizedSize.maxHeight}`

  return withInflight(inflightKey, async () => {
    let photoRef = resolveCachedPhotoRefByPlaceId(normalizedPlaceId)
    if (!photoRef && typeof loadPhotoRef === 'function') {
      const loadedPhotoRef = await loadPhotoRef(normalizedPlaceId)
      photoRef = rememberPlacePhotoRef(normalizedPlaceId, loadedPhotoRef)
    }

    const url = getPhotoUrl(photoRef, normalizedSize)
    if (!url) return ''

    void prefetchPhotoUrl(url)
    return url
  })
}

export async function prefetchPhotoUrl(url) {
  const normalizedUrl = normalizePhotoUrl(url)
  if (!normalizedUrl) return false

  const inflightKey = `prefetch:${normalizedUrl}`
  return withInflight(inflightKey, async () => {
    const cache = await openPersistentCache()
    if (!cache) return false

    try {
      const hit = await cache.match(normalizedUrl)
      if (hit) {
        touchPersistentIndex(normalizedUrl, { createIfMissing: true })
        return true
      }
    } catch {
      // Continue and attempt fetch.
    }

    let response
    try {
      response = await fetch(normalizedUrl, { method: 'GET', mode: 'cors' })
    } catch {
      return false
    }

    if (!response?.ok) return false

    try {
      await cache.put(normalizedUrl, response.clone())
    } catch {
      return false
    }

    touchPersistentIndex(normalizedUrl, { createIfMissing: true })
    await prunePersistentCache(cache)
    return true
  })
}

export async function prefetchPhotoUrls(urls = []) {
  const queue = [...new Set(
    (Array.isArray(urls) ? urls : [])
      .map((item) => normalizePhotoUrl(item))
      .filter(Boolean)
  )]

  if (!queue.length) {
    return { requested: 0, prefetched: 0 }
  }

  const requested = queue.length
  let prefetched = 0
  const workerCount = Math.min(PREFETCH_CONCURRENCY, queue.length)
  const workers = Array.from({ length: workerCount }, async () => {
    while (queue.length) {
      const nextUrl = queue.shift()
      if (!nextUrl) continue
      if (await prefetchPhotoUrl(nextUrl)) {
        prefetched += 1
      }
    }
  })

  await Promise.all(workers)
  return {
    requested,
    prefetched
  }
}

export async function getPhotoCacheStats() {
  ensurePersistentIndexLoaded()

  let persistentCachedRequests = null
  if (supportsCacheStorage()) {
    try {
      const cache = await window.caches.open(PERSISTENT_CACHE_NAME)
      const keys = await cache.keys()
      persistentCachedRequests = keys.length
    } catch {
      persistentCachedRequests = null
    }
  }

  return {
    photoUrlMemoEntries: photoUrlMemo.size,
    placePhotoRefMemoEntries: placePhotoRefMemo.size,
    inflightEntries: inflightPhotoLoads.size,
    placePhotoRefTtlMs: PLACE_PHOTO_REF_TTL_MS,
    persistentCacheSupported: supportsCacheStorage(),
    persistentIndexEntries: Object.keys(persistentIndexState.entries || {}).length,
    persistentCacheLimit: PERSISTENT_CACHE_MAX_ENTRIES,
    persistentCachedRequests
  }
}
