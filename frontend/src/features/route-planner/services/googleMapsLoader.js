const EXTENDED_COMPONENT_LIBRARY_URL =
  'https://ajax.googleapis.com/ajax/libs/@googlemaps/extended-component-library/0.6.11/index.min.js'

let extendedApiLoaderPromise = null

export const configureGoogleMapsApiLoader = (
  apiLoaderElement,
  { apiKey = '', libraries = '' } = {}
) => {
  const normalizedApiKey = String(apiKey || '').trim()
  if (!apiLoaderElement || !normalizedApiKey) {
    return false
  }

  apiLoaderElement.setAttribute('key', normalizedApiKey)
  if (libraries) {
    apiLoaderElement.setAttribute('libraries', String(libraries))
  }

  return true
}

export const loadGoogleMapsExtendedApiLoader = async () => {
  if (!extendedApiLoaderPromise) {
    extendedApiLoaderPromise = import(
      /* @vite-ignore */ EXTENDED_COMPONENT_LIBRARY_URL
    ).then((module) => module.APILoader)
  }

  return extendedApiLoaderPromise
}
