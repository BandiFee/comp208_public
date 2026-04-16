const normalizeMultilineText = (value = '') => String(value || '').replace(/\r\n?/g, '\n')
const MARKDOWN_LINK_PATTERN = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g
const CJK_CHAR_PATTERN = /[\u3400-\u9fff\uf900-\ufaff]/
const WORD_CHAR_PATTERN = /[\p{L}\p{N}]/u
const APOSTROPHE_PATTERN = /['’‘`]/u
const QUOTE_PATTERN = /["“”]/u
const HYPHEN_PATTERN = /[-‐‑‒–—]/u

const normalizeCitations = (items = [], textLength = 0) =>
  (Array.isArray(items) ? items : [])
    .map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null

      const url = String(item.url || '').trim()
      const title = String(item.title || '').trim()
      const startIndex = Math.max(0, Math.trunc(Number(item.startIndex)))
      const endIndex = Math.min(Math.max(0, Math.trunc(Number(item.endIndex))), textLength)
      if (!url || endIndex <= startIndex) return null

      return {
        startIndex,
        endIndex,
        url,
        title
      }
    })
    .filter(Boolean)
    .sort((left, right) => left.startIndex - right.startIndex || left.endIndex - right.endIndex)

const buildSegments = (text = '', citations = []) => {
  const length = text.length
  if (!length) return []

  const normalizedCitations = normalizeCitations(citations, length)
  if (!normalizedCitations.length) {
    return [{ type: 'text', text }]
  }

  const segments = []
  let cursor = 0

  for (const citation of normalizedCitations) {
    const startIndex = Math.max(cursor, citation.startIndex)
    const endIndex = Math.max(startIndex, citation.endIndex)
    if (startIndex > cursor) {
      segments.push({
        type: 'text',
        text: text.slice(cursor, startIndex)
      })
    }

    if (endIndex > startIndex) {
      segments.push({
        type: 'citation',
        text: text.slice(startIndex, endIndex),
        url: citation.url,
        title: citation.title
      })
    }

    cursor = endIndex
    if (cursor >= length) break
  }

  if (cursor < length) {
    segments.push({
      type: 'text',
      text: text.slice(cursor)
    })
  }

  return segments.filter((segment) => String(segment.text || '').length > 0)
}

const splitSegmentMarkdownLinks = (segment = {}) => {
  const text = String(segment.text || '')
  if (!text) return []

  const segments = []
  let cursor = 0

  for (const match of text.matchAll(MARKDOWN_LINK_PATTERN)) {
    const matchText = String(match[0] || '')
    const label = String(match[1] || '').trim()
    const url = String(match[2] || '').trim()
    const startIndex = Number(match.index)
    if (!matchText || !label || !url || !Number.isFinite(startIndex)) continue

    if (startIndex > cursor) {
      segments.push({
        ...segment,
        type: 'text',
        text: text.slice(cursor, startIndex)
      })
    }

    segments.push({
      type: segment.type === 'citation' ? 'citation-link' : 'link',
      text: label,
      url,
      title: segment.title || label
    })

    cursor = startIndex + matchText.length
  }

  if (cursor < text.length) {
    segments.push({
      ...segment,
      type: segment.type,
      text: text.slice(cursor)
    })
  }

  return segments.length ? segments : [segment]
}

const expandMarkdownLinks = (segments = []) =>
  segments.flatMap((segment) => {
    if (!segment || typeof segment !== 'object') return []
    if (!String(segment.text || '').includes('](')) return [segment]
    return splitSegmentMarkdownLinks(segment)
  })

const escapeRegex = (value = '') => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const normalizeAliasText = (value = '') =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim()

const normalizeAliasScopeKey = (value = '') =>
  normalizeAliasText(value)
    .toLocaleLowerCase()

const stripWrappingPunctuation = (value = '') =>
  normalizeAliasText(value).replace(/^[('"“”‘’\[]+|[)"'“”‘’\]]+$/gu, '').trim()

const stripParentheticalSuffix = (value = '') =>
  normalizeAliasText(value).replace(/\s*\([^)]*\)\s*$/u, '').trim()

const stripLeadingArticle = (value = '') =>
  normalizeAliasText(value).replace(/^(the|a|an)\s+/iu, '').trim()

const tokenizeAliasWords = (value = '') =>
  normalizeAliasText(value).match(/[\p{L}\p{N}]+/gu) || []

const collectStringVariants = (value = '') => {
  const variants = new Set()
  const normalized = normalizeAliasText(value)
  if (!normalized) return []

  const addVariant = (candidate = '') => {
    const next = normalizeAliasText(candidate)
    if (!next) return
    variants.add(next)
  }

  addVariant(normalized)
  addVariant(stripWrappingPunctuation(normalized))
  addVariant(stripParentheticalSuffix(normalized))
  addVariant(stripLeadingArticle(normalized))
  addVariant(stripLeadingArticle(stripParentheticalSuffix(normalized)))

  for (const candidate of Array.from(variants)) {
    if (/\bSt\.(?=\s|$)/iu.test(candidate)) {
      addVariant(candidate.replace(/\bSt\.(?=\s|$)/giu, 'St'))
    }
    if (/\bSt(?=\s|$)/iu.test(candidate)) {
      addVariant(candidate.replace(/\bSt(?=\s|$)/giu, 'St.'))
    }
    if (/\s&\s/u.test(candidate)) {
      addVariant(candidate.replace(/\s*&\s*/gu, ' and '))
    }
    if (/\sand\s/iu.test(candidate)) {
      addVariant(candidate.replace(/\s+and\s+/giu, ' & '))
    }
  }

  return Array.from(variants)
}

const normalizeCompactAliasText = (value = '') => normalizeAliasText(value).replace(/\s+/g, '')

const isSingleTokenAlias = (value = '') => tokenizeAliasWords(value).length === 1

const matchesBaseAliasExactly = (place = {}, alias = '') => {
  const aliasKey = normalizeAliasScopeKey(alias)
  if (!aliasKey) return false

  return [place?.title, place?.name]
    .map((value) => normalizeAliasScopeKey(value))
    .some((value) => value && value === aliasKey)
}

const startsWithAliasToken = (label = '', alias = '') => {
  const normalizedLabel = normalizeAliasScopeKey(label)
  const normalizedAlias = normalizeAliasScopeKey(alias)
  if (!normalizedLabel || !normalizedAlias) return false
  return normalizedLabel === normalizedAlias || normalizedLabel.startsWith(`${normalizedAlias} `)
}

const shouldAcceptAliasVariant = (place = {}, alias = '', { source = '' } = {}) => {
  const normalized = normalizeAliasText(alias)
  if (!normalized) return false
  if (source === 'title' || source === 'name') return true
  if (CJK_CHAR_PATTERN.test(normalized)) return true
  if (!isSingleTokenAlias(normalized)) return true
  if (matchesBaseAliasExactly(place, normalized)) return true

  const baseLabels = [normalizeAliasText(place?.title), normalizeAliasText(place?.name)].filter(Boolean)
  if (!baseLabels.length) return true

  return baseLabels.some((label) => {
    const tokenCount = tokenizeAliasWords(label).length
    if (tokenCount <= 1) return true
    return startsWithAliasToken(label, normalized)
  })
}

const collectUniqueCjkPrefixOwners = (candidates = []) => {
  const ownersByPrefix = new Map()

  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const label = normalizeCompactAliasText(candidate?.label)
    const placeId = String(candidate?.place?.placeId || candidate?.place?.id || '').trim()
    if (!label || !placeId || !CJK_CHAR_PATTERN.test(label) || label.length < 3) continue

    for (let prefixLength = 2; prefixLength < label.length; prefixLength += 1) {
      const prefixKey = normalizeAliasScopeKey(label.slice(0, prefixLength))
      const owners = ownersByPrefix.get(prefixKey) || new Set()
      owners.add(placeId)
      ownersByPrefix.set(prefixKey, owners)
    }
  }

  return ownersByPrefix
}

const buildLocationSegments = (value = '') =>
  normalizeAliasText(value)
    .split(/\s*,\s*/u)
    .map((segment) => normalizeAliasText(segment))
    .filter((segment) => {
      if (!segment) return false
      if (CJK_CHAR_PATTERN.test(segment)) return segment.replace(/\s+/g, '').length >= 2
      return segment.length >= 3
    })

const deriveQueryAliases = (query = '', location = '') => {
  const normalizedQuery = normalizeAliasText(query)
  if (!normalizedQuery) return []

  const derived = new Set([normalizedQuery])
  const commaSegments = normalizedQuery
    .split(/\s*,\s*/u)
    .map((segment) => normalizeAliasText(segment))
    .filter(Boolean)

  if (commaSegments.length > 1) {
    derived.add(commaSegments[0])
  }

  const locationSegments = buildLocationSegments(location)
  if (locationSegments.length) {
    for (const locationSegment of locationSegments) {
      const locationPattern = new RegExp(`(?:,|\\s+)${escapeRegex(locationSegment)}$`, 'iu')
      if (locationPattern.test(normalizedQuery)) {
        derived.add(normalizedQuery.replace(locationPattern, '').trim())
      }
    }
  }

  const dashMatch = normalizedQuery.match(/^(.*?)(?:\s[-–—]\s)(.+)$/u)
  if (dashMatch) {
    const leftPart = normalizeAliasText(dashMatch[1])
    const rightPart = normalizeAliasText(dashMatch[2])
    if (
      leftPart &&
      rightPart &&
      locationSegments.some((segment) => segment.toLowerCase().includes(rightPart.toLowerCase()))
    ) {
      derived.add(leftPart)
    }
  }

  return Array.from(derived)
}

const buildPlaceAnchorCandidates = (places = []) => {
  const candidates = []
  const seen = new Set()
  const labelOwners = new Map()

  const addCandidate = (place, label, priority, { source = '' } = {}) => {
    const placeId = String(place?.placeId || place?.id || '').trim()
    if (!placeId) return

    for (const variant of collectStringVariants(label)) {
      if (!shouldAcceptAliasVariant(place, variant, { source })) continue

      const variantKey = normalizeAliasScopeKey(variant)
      const dedupeKey = `${placeId}:${variantKey}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)

      const owners = labelOwners.get(variantKey) || new Set()
      owners.add(placeId)
      labelOwners.set(variantKey, owners)

      candidates.push({
        label: variant,
        priority,
        place,
        usesDirectSubstring: CJK_CHAR_PATTERN.test(variant),
        source
      })
    }
  }

  for (const place of Array.isArray(places) ? places : []) {
    if (!place || typeof place !== 'object' || Array.isArray(place)) continue

    const title = normalizeAliasText(place.title)
    const name = normalizeAliasText(place.name)
    const query = normalizeAliasText(place.query)
    const location = normalizeAliasText(place.location)

    if (title) addCandidate(place, title, 320, { source: 'title' })
    if (name) addCandidate(place, name, 300, { source: 'name' })

    for (const alias of deriveQueryAliases(query, location)) {
      addCandidate(place, alias, alias === query ? 240 : 220, {
        source: alias === query ? 'query' : 'derived'
      })
    }
  }

  return candidates
    .filter((candidate) => {
      if (candidate.source === 'title' || candidate.source === 'name') return true
      if (!isSingleTokenAlias(candidate.label)) return true

      const owners = labelOwners.get(normalizeAliasScopeKey(candidate.label))
      return !(owners instanceof Set) || owners.size <= 1
    })
    .sort((left, right) => {
      if (right.priority !== left.priority) return right.priority - left.priority
      return right.label.length - left.label.length
    })
}

const hasWordBoundary = (text = '', index = -1) => {
  if (index < 0 || index >= text.length) return false
  return WORD_CHAR_PATTERN.test(text[index])
}

const isValidWordBoundaryMatch = (text = '', startIndex = 0, endIndex = 0) =>
  !hasWordBoundary(text, startIndex - 1) && !hasWordBoundary(text, endIndex)

const buildFlexibleAliasRegex = (value = '') => {
  const normalized = normalizeAliasText(value)
  if (!normalized) return null

  let pattern = ''
  for (const char of normalized) {
    if (/\s/u.test(char)) {
      pattern += '\\s+'
      continue
    }
    if (APOSTROPHE_PATTERN.test(char)) {
      pattern += "['’‘`]"
      continue
    }
    if (QUOTE_PATTERN.test(char)) {
      pattern += '["“”]'
      continue
    }
    if (HYPHEN_PATTERN.test(char)) {
      pattern += '[-‐‑‒–—]'
      continue
    }

    pattern += escapeRegex(char)
  }

  return pattern ? new RegExp(pattern, 'giu') : null
}

const collectMatchesForLabel = (text = '', candidate = null, label = '', priority = 0) => {
  if (!label || !text) return []
  const regex = buildFlexibleAliasRegex(label)
  if (!regex) return []
  const matches = []
  let result = regex.exec(text)
  while (result) {
    const matchedText = String(result[0] || '')
    if (!matchedText) {
      regex.lastIndex += 1
      result = regex.exec(text)
      continue
    }

    const startIndex = Number(result.index)
    const endIndex = startIndex + matchedText.length
    const isBoundaryMatch =
      candidate.usesDirectSubstring || isValidWordBoundaryMatch(text, startIndex, endIndex)

    if (isBoundaryMatch) {
      matches.push({
        startIndex,
        endIndex,
        place: candidate.place,
        priority
      })
    }

    result = regex.exec(text)
  }

  return matches
}

const collectCandidateMatches = (text = '', candidate = null, prefixOwners = new Map()) => {
  const label = String(candidate?.label || '')
  if (!label || !text) return []

  const candidatePriority = Number(candidate?.priority) || 0
  const matches = collectMatchesForLabel(text, candidate, label, candidatePriority)
  if (!candidate?.usesDirectSubstring) return matches

  const compactLabel = normalizeCompactAliasText(label)
  const placeId = String(candidate?.place?.placeId || candidate?.place?.id || '').trim()
  if (!compactLabel || compactLabel.length < 3 || !placeId) return matches

  for (let prefixLength = compactLabel.length - 1; prefixLength >= 2; prefixLength -= 1) {
    const prefix = compactLabel.slice(0, prefixLength)
    const owners = prefixOwners.get(normalizeAliasScopeKey(prefix))
    if (!(owners instanceof Set) || owners.size !== 1 || !owners.has(placeId)) continue

    matches.push(
      ...collectMatchesForLabel(
        text,
        candidate,
        prefix,
        Math.max(0, candidatePriority - ((compactLabel.length - prefixLength) * 40))
      )
    )
  }

  return matches
}

const splitSegmentPlaceAnchors = (segment = {}, candidates = [], prefixOwners = new Map()) => {
  const text = String(segment.text || '')
  if (segment.type !== 'text' || !text || !candidates.length) {
    return text ? [segment] : []
  }

  const potentialMatches = candidates
    .flatMap((candidate) => collectCandidateMatches(text, candidate, prefixOwners))
    .sort((left, right) => {
      if (left.startIndex !== right.startIndex) return left.startIndex - right.startIndex
      if (right.priority !== left.priority) return right.priority - left.priority
      return (right.endIndex - right.startIndex) - (left.endIndex - left.startIndex)
    })

  if (!potentialMatches.length) return [segment]

  const acceptedMatches = []
  const seenRanges = new Set()
  let occupiedUntil = 0

  for (const match of potentialMatches) {
    const rangeKey = `${match.startIndex}:${match.endIndex}:${String(match.place?.placeId || match.place?.id || '')}`
    if (seenRanges.has(rangeKey)) continue
    seenRanges.add(rangeKey)

    if (match.startIndex < occupiedUntil) continue
    acceptedMatches.push(match)
    occupiedUntil = match.endIndex
  }

  if (!acceptedMatches.length) return [segment]

  const segments = []
  let cursor = 0

  for (const match of acceptedMatches) {
    if (match.startIndex > cursor) {
      segments.push({
        ...segment,
        type: 'text',
        text: text.slice(cursor, match.startIndex)
      })
    }

    segments.push({
      type: 'place',
      text: text.slice(match.startIndex, match.endIndex),
      place: match.place
    })
    cursor = match.endIndex
  }

  if (cursor < text.length) {
    segments.push({
      ...segment,
      type: 'text',
      text: text.slice(cursor)
    })
  }

  return segments.filter((item) => String(item.text || '').length > 0)
}

const expandPlaceAnchors = (segments = [], places = []) => {
  const candidates = buildPlaceAnchorCandidates(places)
  if (!candidates.length) return segments
  const prefixOwners = collectUniqueCjkPrefixOwners(candidates)

  return segments.flatMap((segment) => {
    if (!segment || typeof segment !== 'object') return []
    return splitSegmentPlaceAnchors(segment, candidates, prefixOwners)
  })
}

export const buildInlineRecommendationLines = (text = '', places = [], citations = []) => {
  const normalizedText = normalizeMultilineText(text)
  const segments = expandPlaceAnchors(
    expandMarkdownLinks(buildSegments(normalizedText, citations)),
    places
  )

  if (!segments.length) return normalizedText.split('\n').map(() => [])

  const lines = []
  let currentLine = []

  for (const segment of segments) {
    const parts = String(segment.text || '').split('\n')

    parts.forEach((part, index) => {
      if (part.length) {
        currentLine.push({
          ...segment,
          text: part
        })
      }

      if (index < parts.length - 1) {
        lines.push(currentLine)
        currentLine = []
      }
    })
  }

  lines.push(currentLine)
  return lines
}
