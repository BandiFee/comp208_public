import {
  SITE_CREATOR,
  SITE_DEFAULT_DESCRIPTION,
  SITE_DEFAULT_KEYWORDS,
  SITE_DEFAULT_TITLE,
  SITE_NAME,
  SITE_SOCIAL_IMAGE_URL,
  SITE_URL
} from './siteMetadata'

const ensureMetaTag = (attribute, value) => {
  let tag = document.head.querySelector(`meta[${attribute}="${value}"]`)
  if (tag) return tag

  tag = document.createElement('meta')
  tag.setAttribute(attribute, value)
  document.head.appendChild(tag)
  return tag
}

const ensureLinkTag = (rel) => {
  let tag = document.head.querySelector(`link[rel="${rel}"]`)
  if (tag) return tag

  tag = document.createElement('link')
  tag.setAttribute('rel', rel)
  document.head.appendChild(tag)
  return tag
}

const setMetaContent = (attribute, value, content) => {
  ensureMetaTag(attribute, value).setAttribute('content', content)
}

const normalizePath = (path = '/') => {
  const normalized = String(path || '/').trim()
  if (!normalized) return '/'
  return normalized.startsWith('/') ? normalized : `/${normalized}`
}

const toAbsoluteUrl = (path = '/') => new URL(normalizePath(path), SITE_URL).toString()

export const applyRouteSeo = (route) => {
  if (typeof document === 'undefined') return

  const routeSeo = route?.meta?.seo || {}
  const title = routeSeo.title || SITE_DEFAULT_TITLE
  const description = routeSeo.description || SITE_DEFAULT_DESCRIPTION
  const keywords = Array.isArray(routeSeo.keywords) && routeSeo.keywords.length
    ? routeSeo.keywords
    : SITE_DEFAULT_KEYWORDS
  const canonicalUrl = toAbsoluteUrl(routeSeo.canonicalPath || route?.path || '/')
  const robots = routeSeo.robots || 'index,follow'

  document.title = title

  setMetaContent('name', 'description', description)
  setMetaContent('name', 'keywords', keywords.join(', '))
  setMetaContent('name', 'robots', robots)
  setMetaContent('name', 'author', SITE_CREATOR)
  setMetaContent('name', 'application-name', SITE_NAME)

  setMetaContent('property', 'og:type', 'website')
  setMetaContent('property', 'og:site_name', SITE_NAME)
  setMetaContent('property', 'og:title', title)
  setMetaContent('property', 'og:description', description)
  setMetaContent('property', 'og:url', canonicalUrl)
  setMetaContent('property', 'og:image', SITE_SOCIAL_IMAGE_URL)
  setMetaContent('property', 'og:locale', 'en_GB')

  setMetaContent('name', 'twitter:card', 'summary_large_image')
  setMetaContent('name', 'twitter:title', title)
  setMetaContent('name', 'twitter:description', description)
  setMetaContent('name', 'twitter:image', SITE_SOCIAL_IMAGE_URL)

  ensureLinkTag('canonical').setAttribute('href', canonicalUrl)
}
