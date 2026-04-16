import { canUseStorage, readJsonStorage, writeJsonStorage } from './storage/jsonStorage'

export const PRIVACY_NOTICE_STORAGE_KEY = 'mlm-privacy-notice-v1'
export const NON_ESSENTIAL_CONSENT_STORAGE_KEY = 'mlm-consent-preferences-v1'

const PRIVACY_NOTICE_STORAGE_VERSION = 1
const NON_ESSENTIAL_CONSENT_VERSION = 1

const normalizePrivacyNoticeState = (value) => {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const acknowledged = Boolean(source.acknowledged)
  const acknowledgedAt = acknowledged ? String(source.acknowledgedAt || '').trim() : ''

  return {
    version: PRIVACY_NOTICE_STORAGE_VERSION,
    acknowledged,
    acknowledgedAt
  }
}

const normalizeNonEssentialConsentState = (value) => {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}

  return {
    version: NON_ESSENTIAL_CONSENT_VERSION,
    analytics: Boolean(source.analytics),
    ads: Boolean(source.ads),
    sessionReplay: Boolean(source.sessionReplay)
  }
}

export const readPrivacyNoticeState = () => {
  const fallback = normalizePrivacyNoticeState(null)
  if (!canUseStorage()) return fallback

  const parsed = readJsonStorage(PRIVACY_NOTICE_STORAGE_KEY, fallback, {
    errorLabel: PRIVACY_NOTICE_STORAGE_KEY
  })

  return normalizePrivacyNoticeState(parsed)
}

export const hasAcknowledgedPrivacyNotice = () => readPrivacyNoticeState().acknowledged

export const acknowledgePrivacyNotice = () =>
  writeJsonStorage(
    PRIVACY_NOTICE_STORAGE_KEY,
    {
      version: PRIVACY_NOTICE_STORAGE_VERSION,
      acknowledged: true,
      acknowledgedAt: new Date().toISOString()
    },
    {
      errorLabel: PRIVACY_NOTICE_STORAGE_KEY
    }
  )

export const readNonEssentialConsentState = () => {
  const fallback = normalizeNonEssentialConsentState(null)
  if (!canUseStorage()) return fallback

  const parsed = readJsonStorage(NON_ESSENTIAL_CONSENT_STORAGE_KEY, fallback, {
    errorLabel: NON_ESSENTIAL_CONSENT_STORAGE_KEY
  })

  return normalizeNonEssentialConsentState(parsed)
}

// Future analytics, ads, and session replay initializers should check this gate first.
export const canInitializeNonEssentialServices = () => {
  const consent = readNonEssentialConsentState()
  return Boolean(consent.analytics || consent.ads || consent.sessionReplay)
}
