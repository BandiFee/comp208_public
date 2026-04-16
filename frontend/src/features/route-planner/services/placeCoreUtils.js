export const normalizePlaceId = (value) => String(value || '').replace(/^places\//, '').trim()
