const resolveSiteUrl = () => {
  const configuredValue = String(import.meta.env.VITE_SITE_URL || '').trim()
  if (!configuredValue) {
    throw new Error('Missing required frontend env var: VITE_SITE_URL')
  }

  let normalizedUrl = configuredValue
  while (normalizedUrl.endsWith('/')) {
    normalizedUrl = normalizedUrl.slice(0, -1)
  }

  try {
    return new URL(normalizedUrl).toString().replace(/\/$/, '')
  } catch {
    throw new Error(`Invalid VITE_SITE_URL value: ${configuredValue}`)
  }
}

export const SITE_NAME = 'SíTrip'
export const SITE_CREATOR = 'BandiFee'
export const SITE_URL = resolveSiteUrl()
export const SITE_SOCIAL_IMAGE_URL = `${SITE_URL}/favicon-full.png`
export const SITE_ALTERNATE_NAMES = Object.freeze(['SiTrip', 'Sí Trip', 'Si Trip'])
export const SITE_ALIASES_COPY = 'SiTrip, Sí Trip, and Si Trip'
export const SITE_TAGLINE = 'AI travel planner'
export const SITE_DEFAULT_TITLE = `${SITE_NAME} | AI Travel Planner`
export const SITE_DEFAULT_DESCRIPTION =
  `${SITE_NAME}, also searched as ${SITE_ALIASES_COPY}, is an AI travel planner from ` +
  `${SITE_CREATOR} for exploring destinations, building itineraries, and organizing smarter travel days.`
export const SITE_DEFAULT_KEYWORDS = Object.freeze([
  SITE_NAME,
  ...SITE_ALTERNATE_NAMES,
  SITE_CREATOR,
  'AI travel planner',
  'trip planner',
  'itinerary planner',
  'route planner',
  'travel itinerary',
  'route optimization',
  'map planner',
  'travel chat'
])
