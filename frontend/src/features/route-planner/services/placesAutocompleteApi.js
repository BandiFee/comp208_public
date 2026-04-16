import {
  configureGoogleMapsApiLoader,
  loadGoogleMapsExtendedApiLoader
} from './googleMapsLoader.js'
import { getPlacesStatusName } from './placesShared'

const DEFAULT_GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''

const LOADER_DATA_ATTRIBUTE = 'data-places-autocomplete-loader'
const LOADER_SOLUTION_CHANNEL = 'GMP_QB_addressselection_v4_cABC'

let placesLibraryPromise = null
let autocompleteService = null

const getOrCreateLoaderElement = () => {
  if (typeof document === 'undefined') {
    return null
  }

  const existing = document.querySelector(`gmpx-api-loader[${LOADER_DATA_ATTRIBUTE}="1"]`)
  if (existing) {
    return existing
  }

  const nextLoaderElement = document.createElement('gmpx-api-loader')
  nextLoaderElement.setAttribute(LOADER_DATA_ATTRIBUTE, '1')
  nextLoaderElement.setAttribute('solution-channel', LOADER_SOLUTION_CHANNEL)
  nextLoaderElement.style.display = 'none'
  document.body.appendChild(nextLoaderElement)
  return nextLoaderElement
}

const ensurePlacesLibraryLoaded = async () => {
  if (window.google?.maps?.places) {
    return
  }

  if (!placesLibraryPromise) {
    placesLibraryPromise = (async () => {
      const apiKey = String(DEFAULT_GOOGLE_MAPS_API_KEY || '').trim()
      if (!apiKey) {
        throw new Error('Google Maps API key is missing. Set VITE_GOOGLE_MAPS_API_KEY.')
      }

      const loaderElement = getOrCreateLoaderElement()
      if (!loaderElement) {
        throw new Error('Cannot initialize Google Maps loader outside the browser.')
      }

      const configured = configureGoogleMapsApiLoader(loaderElement, {
        apiKey,
        libraries: 'places'
      })
      if (!configured) {
        throw new Error('Failed to configure Google Maps API loader.')
      }

      const APILoader = await loadGoogleMapsExtendedApiLoader()
      await APILoader.importLibrary('places')
    })()
      .catch((error) => {
        placesLibraryPromise = null
        throw error
      })
  }

  await placesLibraryPromise
}

const createAutocompleteRequest = ({ input = '', types = [], sessionToken = null, locationBias = null } = {}) => {
  const normalizedInput = String(input || '').trim()
  if (!normalizedInput) {
    throw new Error('Autocomplete input is required')
  }

  const request = { input: normalizedInput }

  if (sessionToken) {
    request.sessionToken = sessionToken
  }

  if (Array.isArray(types) && types.length) {
    request.types = types
  }

  const center = locationBias?.center
  const radius = Number(locationBias?.radius)
  if (center && Number.isFinite(center.lat) && Number.isFinite(center.lng)) {
    request.location = new window.google.maps.LatLng(center.lat, center.lng)
    if (Number.isFinite(radius) && radius > 0) {
      request.radius = Math.trunc(radius)
    }
  }

  return request
}

const getAutocompleteService = async () => {
  await ensurePlacesLibraryLoaded()

  if (!autocompleteService) {
    const Service = window.google?.maps?.places?.AutocompleteService
    if (!Service) {
      throw new Error('Google Places AutocompleteService is unavailable.')
    }
    autocompleteService = new Service()
  }

  return autocompleteService
}

export async function createPlacesSessionToken() {
  await ensurePlacesLibraryLoaded()

  const SessionToken = window.google?.maps?.places?.AutocompleteSessionToken
  if (!SessionToken) return null
  return new SessionToken()
}

export async function fetchPlacesAutocomplete(payload = {}) {
  const service = await getAutocompleteService()
  const request = createAutocompleteRequest(payload)

  const predictions = await new Promise((resolve, reject) => {
    service.getPlacePredictions(request, (items, status) => {
      const placesStatus = window.google?.maps?.places?.PlacesServiceStatus
      if (status === placesStatus?.OK) {
        resolve(items || [])
        return
      }
      if (status === placesStatus?.ZERO_RESULTS) {
        resolve([])
        return
      }
      reject(new Error(`Autocomplete failed (${getPlacesStatusName(status)})`))
    })
  })

  return {
    predictions
  }
}
