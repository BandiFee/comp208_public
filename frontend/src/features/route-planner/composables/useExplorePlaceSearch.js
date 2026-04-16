import { ref } from 'vue'
import {
  createPlacesSessionToken,
  fetchPlacesAutocomplete
} from '../services/placesAutocompleteApi'
import { createRequestGate } from '../services/requestGate'
import {
  enrichRegionSuggestionsWithImages,
  mapRegionPredictions
} from './usePlaceSuggestionsWithImages'

export const useExplorePlaceSearch = ({
  previewMarkerEl,
  mapEl,
  resolvedCenter,
  setMapViewport,
  getMapSearchOrigin,
  hideExploreAreaButton,
  scheduleNearbyPlacesRefresh,
  scheduleCityRefresh,
  notifySearchQueryNormalizedChange,
  invalidateNearbySearch,
  buildSearchQueryFromSuggestion,
  normalizeLabelText,
  getDefaultZoom,
  mapSharedPlaceDetailsFields,
  fetchProxyPlaceDetails,
  mapPredictions,
  dedupeSuggestions,
  normalizePlaceId,
  toLatLngLiteral,
  constants = {}
} = {}) => {
  const searchQuery = ref('')
  const globalSuggestions = ref([])
  const citySuggestions = ref([])
  const citySuggestionLoading = ref(false)

  let autocompleteSessionToken = null
  let suggestTimer = null
  const suggestionRequestGate = createRequestGate()
  let citySuggestTimer = null
  const citySuggestionRequestGate = createRequestGate()
  let cityImageEnrichTimer = null

  const {
    searchRefreshDelayMs = 300,
    mapIdleRefreshDelayMs = 500,
    citySearchDelayMs = 250,
    cityImageEnrichDelayMs = 400,
    autocompleteRadiusMeters = 8000,
    citySuggestionPhotoMaxWidth = 200,
    citySuggestionPhotoMaxHeight = 200,
    citySuggestionImageConcurrency = 1
  } = constants

  const clearSuggestTimer = () => {
    if (!suggestTimer) return
    clearTimeout(suggestTimer)
    suggestTimer = null
  }

  const invalidateSuggestionSearch = () => {
    clearSuggestTimer()
    suggestionRequestGate.invalidate()
  }

  const clearCitySuggestTimer = () => {
    if (!citySuggestTimer) return
    clearTimeout(citySuggestTimer)
    citySuggestTimer = null
  }

  const clearCityImageEnrichTimer = () => {
    if (!cityImageEnrichTimer) return
    clearTimeout(cityImageEnrichTimer)
    cityImageEnrichTimer = null
  }

  const resetAutocompleteSession = () => {
    autocompleteSessionToken = null
  }

  const ensureAutocompleteSessionToken = async () => {
    if (autocompleteSessionToken) {
      return autocompleteSessionToken
    }
    autocompleteSessionToken = await createPlacesSessionToken()
    return autocompleteSessionToken
  }

  const mapPlaceDetailsFields = (fields = []) =>
    mapSharedPlaceDetailsFields(fields, {
      defaultFields: ['place_id', 'name', 'formatted_address', 'geometry']
    })

  const fetchPlaceDetails = async (placeId, fields = []) => {
    const normalizedPlaceId = normalizePlaceId(placeId)
    if (!normalizedPlaceId) {
      throw new Error('Place ID is required')
    }

    const data = await fetchProxyPlaceDetails({
      placeId: normalizedPlaceId,
      fields: mapPlaceDetailsFields(fields)
    })

    if (!data?.place) {
      throw new Error('No place details found')
    }

    return data.place
  }

  const fetchSuggestions = async (query) => {
    const requestId = suggestionRequestGate.issue()
    const origin = getMapSearchOrigin()
    const locationBias = origin
      ? {
          center: origin,
          radius: autocompleteRadiusMeters
        }
      : null

    try {
      const sessionToken = await ensureAutocompleteSessionToken()
      const autocompleteData = await fetchPlacesAutocomplete({
        input: query,
        ...(locationBias ? { locationBias } : {}),
        ...(sessionToken ? { sessionToken } : {})
      })
      const predictions = Array.isArray(autocompleteData?.predictions) ? autocompleteData.predictions : []
      if (!suggestionRequestGate.isActive(requestId)) return
      const list = dedupeSuggestions(mapPredictions(predictions))
      globalSuggestions.value = list
    } catch (error) {
      if (!suggestionRequestGate.isActive(requestId)) return
      globalSuggestions.value = []
      console.error('Fetch suggestions error:', error)
    }
  }

  const onSearchInput = () => {
    hideExploreAreaButton()
    if (previewMarkerEl.value) {
      previewMarkerEl.value.position = null
    }
    const query = searchQuery.value.trim()
    const normalizedQuery = normalizeLabelText(query).toLowerCase()

    if (typeof notifySearchQueryNormalizedChange === 'function') {
      notifySearchQueryNormalizedChange(normalizedQuery)
    }

    if (!query) {
      invalidateSuggestionSearch()
      globalSuggestions.value = []
      return
    }

    clearSuggestTimer()
    suggestionRequestGate.invalidate()
    suggestTimer = setTimeout(() => void fetchSuggestions(query), searchRefreshDelayMs)
    if (normalizedQuery.length < 2) {
      if (typeof invalidateNearbySearch === 'function') {
        invalidateNearbySearch()
      }
      return
    }
    scheduleNearbyPlacesRefresh(searchRefreshDelayMs)
  }

  const onSearchFocus = () => {
    const query = searchQuery.value.trim()
    if (query && !globalSuggestions.value.length) {
      fetchSuggestions(query)
    }
  }

  const onSearchBlur = () => {
    setTimeout(() => {
      globalSuggestions.value = []
    }, 150)
  }

  const clearSearch = () => {
    hideExploreAreaButton()
    invalidateSuggestionSearch()
    searchQuery.value = ''
    globalSuggestions.value = []
    if (typeof invalidateNearbySearch === 'function') {
      invalidateNearbySearch()
    }
    resetAutocompleteSession()
    if (previewMarkerEl.value) {
      previewMarkerEl.value.position = null
    }
  }

  const selectSuggestion = async (suggestion) => {
    try {
      hideExploreAreaButton()
      const place = await fetchPlaceDetails(suggestion.id)
      const location = toLatLngLiteral(place?.geometry?.location)
      if (!location) return

      resetAutocompleteSession()
      const nextQuery = buildSearchQueryFromSuggestion(suggestion, place)
      searchQuery.value = nextQuery
      globalSuggestions.value = []

      if (previewMarkerEl.value) {
        previewMarkerEl.value.position = location
      }
      if (mapEl.value) {
        mapEl.value.center = location
        const zoom = Math.max(mapEl.value.zoom || getDefaultZoom(), 14)
        mapEl.value.zoom = zoom
        setMapViewport({ center: location, zoom })
      }
      resolvedCenter.value = location

      scheduleNearbyPlacesRefresh(mapIdleRefreshDelayMs, { force: true })
      scheduleCityRefresh(mapIdleRefreshDelayMs)
    } catch (error) {
      console.error('Select suggestion error:', error)
    }
  }

  const resolveCityAutocompleteRequest = (query) => ({
    input: query,
    types: ['(regions)']
  })

  const enrichCitySuggestionsWithImages = async (items, requestId) =>
    enrichRegionSuggestionsWithImages({
      suggestions: items,
      requestId,
      isRequestActive: (activeRequestId) => citySuggestionRequestGate.isActive(activeRequestId),
      getSuggestions: () => citySuggestions.value,
      setSuggestions: (nextSuggestions) => {
        citySuggestions.value = nextSuggestions
      },
      fetchPlaceDetails,
      suggestionImageSize: {
        maxWidth: citySuggestionPhotoMaxWidth,
        maxHeight: citySuggestionPhotoMaxHeight
      },
      concurrency: citySuggestionImageConcurrency,
      warningLabel: 'Location suggestion photo load failed'
    })

  const fetchCitySuggestions = async (query) => {
    const normalized = String(query || '').trim()
    if (!normalized) {
      clearCityImageEnrichTimer()
      citySuggestions.value = []
      citySuggestionLoading.value = false
      return
    }

    const requestId = citySuggestionRequestGate.issue()
    citySuggestionLoading.value = true
    try {
      const autocompleteData = await fetchPlacesAutocomplete(resolveCityAutocompleteRequest(normalized))
      const predictions = Array.isArray(autocompleteData?.predictions) ? autocompleteData.predictions : []
      if (!citySuggestionRequestGate.isActive(requestId)) return
      const mapped = mapRegionPredictions(predictions)
      citySuggestions.value = mapped
      if (mapped.length) {
        clearCityImageEnrichTimer()
        cityImageEnrichTimer = setTimeout(() => {
          cityImageEnrichTimer = null
          void enrichCitySuggestionsWithImages(mapped, requestId)
        }, cityImageEnrichDelayMs)
      }
    } catch (error) {
      if (!citySuggestionRequestGate.isActive(requestId)) return
      citySuggestions.value = []
      console.error('Location suggestions error:', error)
    } finally {
      if (citySuggestionRequestGate.isActive(requestId)) {
        citySuggestionLoading.value = false
      }
    }
  }

  const onCityQueryInput = (query) => {
    clearCitySuggestTimer()
    clearCityImageEnrichTimer()
    const normalized = String(query || '').trim()
    if (!normalized) {
      citySuggestionRequestGate.invalidate()
      citySuggestions.value = []
      citySuggestionLoading.value = false
      return
    }
    citySuggestionRequestGate.invalidate()
    citySuggestTimer = setTimeout(() => {
      citySuggestTimer = null
      void fetchCitySuggestions(normalized)
    }, citySearchDelayMs)
  }

  const disposeSearch = () => {
    invalidateSuggestionSearch()
    clearCitySuggestTimer()
    clearCityImageEnrichTimer()
    citySuggestionRequestGate.invalidate()
  }

  return {
    searchQuery,
    globalSuggestions,
    citySuggestions,
    citySuggestionLoading,
    onCityQueryInput,
    onSearchInput,
    onSearchFocus,
    onSearchBlur,
    clearSearch,
    selectSuggestion,
    fetchPlaceDetails,
    disposeSearch
  }
}
