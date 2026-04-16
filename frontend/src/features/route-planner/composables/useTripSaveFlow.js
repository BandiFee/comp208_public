import { computed, ref } from 'vue'
import { createTripFromDraft } from '../services/createTripWorkflowService'
import { normalizePlaceId } from '../services/placesShared'
import {
  appendTrip,
  getTripsWithPlannerMeta,
  readTripsGallery,
  removePlaceFromTripPlanner,
  upsertPlaceIntoTripPlanner
} from '../services/tripsStorageService'

const normalizeTripId = (value) => String(value || '').trim()

export const useTripSaveFlow = ({
  resolveTripCover,
  showToast = () => {},
  onTripLimit = () => {},
  onPlaceSaved = () => {},
  onPlaceRemoved = () => {},
  onTripCreated = () => {},
  invalidPlaceMessage = 'This place could not be added.',
  createTripFailureMessage = 'Trip could not be created.'
} = {}) => {
  const showSaveToTripModal = ref(false)
  const showCreateTripModal = ref(false)
  const createTripRequestInFlight = ref(false)
  const pendingPlaceCard = ref(null)
  const activeTripIdInSaveModal = ref('')
  const galleryTrips = ref([])

  const pendingPlaceId = computed(() =>
    normalizePlaceId(String(pendingPlaceCard.value?.placeId || pendingPlaceCard.value?.id || '').trim())
  )

  const addedTripIdsForPendingCard = computed(() => {
    const placeId = pendingPlaceId.value
    if (!placeId) return []

    return galleryTrips.value
      .filter((trip) => Array.isArray(trip?.plannerPlaceIds) && trip.plannerPlaceIds.includes(placeId))
      .map((trip) => String(trip.id))
  })

  const syncTripsGallery = () => {
    galleryTrips.value = getTripsWithPlannerMeta(readTripsGallery())
    return galleryTrips.value
  }

  const closeSaveToTripModal = ({ clearPending = true } = {}) => {
    showSaveToTripModal.value = false
    activeTripIdInSaveModal.value = ''
    if (clearPending) {
      pendingPlaceCard.value = null
    }
  }

  const openSaveToTripModalForPlace = (place) => {
    const placeId = normalizePlaceId(place?.placeId || place?.id || '')
    if (!placeId) {
      showToast(invalidPlaceMessage)
      return false
    }

    pendingPlaceCard.value = place
    activeTripIdInSaveModal.value = ''
    syncTripsGallery()
    showSaveToTripModal.value = true
    return true
  }

  const openCreateTripFromSave = () => {
    closeSaveToTripModal({ clearPending: false })
    showCreateTripModal.value = true
  }

  const openCreateTripModal = () => {
    pendingPlaceCard.value = null
    activeTripIdInSaveModal.value = ''
    showCreateTripModal.value = true
  }

  const closeCreateTripModal = () => {
    showCreateTripModal.value = false
    pendingPlaceCard.value = null
    activeTripIdInSaveModal.value = ''
  }

  const toggleTripActionsInSaveModal = (tripId) => {
    activeTripIdInSaveModal.value = normalizeTripId(tripId)
  }

  const savePendingPlaceToTrip = (tripId) => {
    const normalizedTripId = normalizeTripId(tripId)
    const placeCard = pendingPlaceCard.value
    if (!normalizedTripId || !placeCard) {
      closeSaveToTripModal()
      return null
    }

    const targetTrip = galleryTrips.value.find((trip) => trip.id === normalizedTripId) || null
    const result = upsertPlaceIntoTripPlanner(normalizedTripId, placeCard)
    syncTripsGallery()
    onPlaceSaved({
      tripId: normalizedTripId,
      targetTrip,
      placeCard,
      result,
      galleryTrips: galleryTrips.value
    })

    if (result.added) {
      showToast(`Saved to ${targetTrip?.name || 'trip'}.`)
    } else if (result.reason === 'exists' && result.imageUpdated) {
      showToast(`Already in ${targetTrip?.name || 'trip'}, thumbnail updated.`)
    } else if (result.reason === 'exists') {
      showToast(`Already in ${targetTrip?.name || 'trip'}.`)
    } else if (result.reason === 'limit-reached') {
      onTripLimit({
        tripId: normalizedTripId,
        targetTrip
      })
      return result
    } else {
      showToast('This place could not be added.')
    }

    closeSaveToTripModal()
    return result
  }

  const removePlaceFromTripInSaveModal = (tripId) => {
    const normalizedTripId = normalizeTripId(tripId)
    const placeId = pendingPlaceId.value
    if (!normalizedTripId || !placeId) return null

    const targetTrip = galleryTrips.value.find((trip) => trip.id === normalizedTripId) || null
    const result = removePlaceFromTripPlanner(normalizedTripId, placeId)
    syncTripsGallery()
    activeTripIdInSaveModal.value = ''
    onPlaceRemoved({
      tripId: normalizedTripId,
      targetTrip,
      placeId,
      result,
      galleryTrips: galleryTrips.value
    })

    if (result.removed) {
      showToast(`Removed from ${targetTrip?.name || 'trip'}.`)
    } else if (result.reason === 'not-found') {
      showToast(`Not found in ${targetTrip?.name || 'trip'}.`)
    } else {
      showToast('This place could not be removed.')
    }

    return result
  }

  const submitCreateTrip = async (payload = {}) => {
    if (createTripRequestInFlight.value) return null

    createTripRequestInFlight.value = true
    const placeCard = pendingPlaceCard.value
    const hadPendingPlace = Boolean(placeCard)

    try {
      const nextTrip = await createTripFromDraft({
        payload,
        resolveTripCover
      })
      if (!nextTrip) {
        showToast(createTripFailureMessage)
        return null
      }

      const nextTrips = appendTrip(nextTrip)
      const tripCreated = nextTrips.some((trip) => trip.id === nextTrip.id)
      syncTripsGallery()

      if (!tripCreated) {
        showToast(createTripFailureMessage)
        return null
      }

      let saveResult = null
      if (hadPendingPlace) {
        saveResult = upsertPlaceIntoTripPlanner(nextTrip.id, placeCard)
        syncTripsGallery()
      }

      onTripCreated({
        trip: nextTrip,
        hadPendingPlace,
        placeCard,
        saveResult,
        galleryTrips: galleryTrips.value
      })

      showCreateTripModal.value = false
      pendingPlaceCard.value = null
      activeTripIdInSaveModal.value = ''

      if (!hadPendingPlace) {
        showToast(`Created ${nextTrip.name}.`)
      } else if (saveResult?.added) {
        showToast(`Created ${nextTrip.name} and saved place.`)
      } else if (saveResult?.imageUpdated) {
        showToast(`Created ${nextTrip.name} and updated place thumbnail.`)
      } else {
        showToast(`Created ${nextTrip.name}, but the place could not be saved.`)
      }

      return {
        trip: nextTrip,
        saveResult
      }
    } finally {
      createTripRequestInFlight.value = false
    }
  }

  return {
    showSaveToTripModal,
    showCreateTripModal,
    createTripRequestInFlight,
    pendingPlaceCard,
    pendingPlaceId,
    activeTripIdInSaveModal,
    galleryTrips,
    addedTripIdsForPendingCard,
    syncTripsGallery,
    closeSaveToTripModal,
    openSaveToTripModalForPlace,
    openCreateTripFromSave,
    openCreateTripModal,
    closeCreateTripModal,
    toggleTripActionsInSaveModal,
    savePendingPlaceToTrip,
    removePlaceFromTripInSaveModal,
    submitCreateTrip
  }
}
