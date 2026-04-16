<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { getModeStrokeColor } from '../services/travelModeColors.js'

const MODE_LABELS = {
  DRIVING: 'Driving',
  WALKING: 'Walking',
  BICYCLING: 'Bicycling',
  TRANSIT: 'Transit',
  FLIGHT: 'Flight',
  TRAIN: 'Train'
}

const props = defineProps({
  open: { type: Boolean, default: false },
  routeSummary: { type: Object, default: null },
  tripName: { type: String, default: '' }
})

const emit = defineEmits(['close'])
const expandedLegSet = ref(new Set())

const getModeLabel = (mode) => MODE_LABELS[mode] || mode || ''

const safeText = (value, fallback = '') => {
  const normalized = String(value || '').trim()
  return normalized || fallback
}

const modalTitle = computed(() => {
  const normalizedTripName = safeText(props.tripName)
  return normalizedTripName ? `${normalizedTripName} route details` : 'Route details'
})

const normalizedLegs = computed(() => {
  const legs = Array.isArray(props.routeSummary?.legs) ? props.routeSummary.legs : []

  return legs.map((leg, index) => {
    const mode = safeText(leg?.mode)
    const rawSteps = Array.isArray(leg?.steps) ? leg.steps : []
    const steps = rawSteps
      .map((step) => safeText(step?.instruction || step))
      .filter(Boolean)

    return {
      key: `leg-${index}`,
      legIndex: index,
      title: `Leg ${index + 1}`,
      startAddress: safeText(leg?.startAddress, 'Start'),
      endAddress: safeText(leg?.endAddress, 'End'),
      distanceText: safeText(leg?.distanceText),
      durationText: safeText(leg?.durationText),
      mode,
      modeLabel: getModeLabel(mode),
      steps
    }
  })
})

const legsCount = computed(() => normalizedLegs.value.length)

const originLabel = computed(() => {
  const summaryOrigin = safeText(props.routeSummary?.originLabel)
  if (summaryOrigin) return summaryOrigin

  const orderedLabels = (Array.isArray(props.routeSummary?.orderedLabels) ? props.routeSummary.orderedLabels : [])
    .map((label) => safeText(label))
    .filter(Boolean)
  if (orderedLabels.length) return orderedLabels[0]

  return safeText(normalizedLegs.value[0]?.startAddress, 'Start')
})

const destinationLabel = computed(() => {
  const summaryDestination = safeText(props.routeSummary?.destinationLabel)
  if (summaryDestination) return summaryDestination

  const orderedLabels = (Array.isArray(props.routeSummary?.orderedLabels) ? props.routeSummary.orderedLabels : [])
    .map((label) => safeText(label))
    .filter(Boolean)
  if (orderedLabels.length) return orderedLabels[orderedLabels.length - 1]

  return safeText(normalizedLegs.value[normalizedLegs.value.length - 1]?.endAddress, 'End')
})

const orderedRouteText = computed(() => {
  const ordered = (Array.isArray(props.routeSummary?.orderedLabels) ? props.routeSummary.orderedLabels : [])
    .map((label) => safeText(label))
    .filter(Boolean)
  return ordered.join(' → ')
})

const primaryPathText = computed(() => `${originLabel.value} → ${destinationLabel.value}`)

const allExpanded = computed(() =>
  legsCount.value > 0 && normalizedLegs.value.every((leg) => expandedLegSet.value.has(leg.legIndex))
)

const closeModal = () => {
  emit('close')
}

const resetExpandedLegs = () => {
  expandedLegSet.value = new Set()
}

const isLegExpanded = (index) => expandedLegSet.value.has(index)

const toggleLeg = (index) => {
  const nextSet = new Set(expandedLegSet.value)
  if (nextSet.has(index)) {
    nextSet.delete(index)
  } else {
    nextSet.add(index)
  }
  expandedLegSet.value = nextSet
}

const expandAll = () => {
  expandedLegSet.value = new Set(normalizedLegs.value.map((leg) => leg.legIndex))
}

const collapseAll = () => {
  expandedLegSet.value = new Set()
}

const toggleAll = () => {
  if (allExpanded.value) {
    collapseAll()
    return
  }
  expandAll()
}

const handleWindowKeydown = (event) => {
  if (!props.open || event.key !== 'Escape') return
  closeModal()
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      resetExpandedLegs()
      window.addEventListener('keydown', handleWindowKeydown)
      return
    }
    window.removeEventListener('keydown', handleWindowKeydown)
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleWindowKeydown)
})
</script>

<template>
  <transition name="route-details-fade">
    <div v-if="props.open" class="route-details-overlay" @click.self="closeModal">
      <section class="route-details-shell" role="dialog" aria-modal="true" :aria-label="modalTitle">
        <header class="route-details-head">
          <div class="route-details-head-text">
            <h2 class="route-details-title">{{ modalTitle }}</h2>
            <p class="route-details-caption">Route summary</p>
          </div>
          <button type="button" class="route-details-close-btn" aria-label="Close details" @click="closeModal">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 6 12 12"></path>
              <path d="m18 6-12 12"></path>
            </svg>
          </button>
        </header>

        <div class="route-details-body">
          <template v-if="props.routeSummary">
            <section class="summary-strip" aria-label="Route summary metrics">
              <article class="summary-stat-card">
                <p class="summary-stat-label">Distance</p>
                <p class="summary-stat-value">{{ safeText(props.routeSummary.distanceText, '--') }}</p>
              </article>
              <article class="summary-stat-card">
                <p class="summary-stat-label">Duration</p>
                <p class="summary-stat-value">{{ safeText(props.routeSummary.durationText, '--') }}</p>
              </article>
              <article class="summary-stat-card">
                <p class="summary-stat-label">Stops</p>
                <p class="summary-stat-value">{{ props.routeSummary.orderedLabels?.length || 0 }}</p>
              </article>
              <article class="summary-stat-card">
                <p class="summary-stat-label">Legs</p>
                <p class="summary-stat-value">{{ legsCount }}</p>
              </article>
            </section>

            <section class="route-order-card" aria-label="Primary route path">
              <div class="route-order-heading">Main path</div>
              <p class="route-order-primary">{{ primaryPathText }}</p>
              <p
                v-if="orderedRouteText && orderedRouteText !== primaryPathText"
                class="route-order-secondary"
              >
                {{ orderedRouteText }}
              </p>
            </section>

            <div v-if="props.routeSummary.note" class="route-note">
              {{ props.routeSummary.note }}
            </div>

            <section class="legs-section" aria-label="Route legs">
              <header class="legs-section-head">
                <h3 class="legs-section-title">Leg details</h3>
                <button
                  type="button"
                  class="legs-toggle-all-btn"
                  :disabled="!legsCount"
                  @click="toggleAll"
                >
                  {{ allExpanded ? 'Collapse all' : 'Expand all' }}
                </button>
              </header>

              <div v-if="legsCount" class="leg-accordion-list">
                <article
                  v-for="(leg, legIndex) in normalizedLegs"
                  :key="leg.key"
                  class="leg-accordion-item"
                >
                  <button
                    type="button"
                    class="leg-toggle"
                    :aria-expanded="isLegExpanded(legIndex) ? 'true' : 'false'"
                    :aria-controls="`leg-panel-${legIndex}`"
                    @click="toggleLeg(legIndex)"
                  >
                    <div class="leg-toggle-main">
                      <span class="leg-pill">{{ leg.title }}</span>
                      <p class="leg-route-text">{{ leg.startAddress }} → {{ leg.endAddress }}</p>
                    </div>
                    <div class="leg-toggle-meta">
                      <span v-if="leg.distanceText" class="leg-metric">{{ leg.distanceText }}</span>
                      <span v-if="leg.durationText" class="leg-metric">{{ leg.durationText }}</span>
                      <span v-if="leg.mode" class="leg-mode-chip">
                        <span class="mode-dot" :style="{ backgroundColor: getModeStrokeColor(leg.mode) }" />
                        {{ leg.modeLabel }}
                      </span>
                      <span class="leg-chevron" :class="{ 'is-open': isLegExpanded(legIndex) }" aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </span>
                    </div>
                  </button>

                  <div
                    :id="`leg-panel-${legIndex}`"
                    class="steps-panel"
                    :class="{ 'is-open': isLegExpanded(legIndex) }"
                  >
                    <div class="steps-panel-inner">
                      <ol v-if="leg.steps.length" class="route-steps">
                        <li v-for="(step, stepIndex) in leg.steps" :key="`route-step-${legIndex}-${stepIndex}`">
                          {{ step }}
                        </li>
                      </ol>
                      <p v-else class="route-steps-empty">No detailed steps available for this leg.</p>
                    </div>
                  </div>
                </article>
              </div>

              <div v-else class="route-empty-state route-empty-state-inline">
                No legs available for this route.
              </div>
            </section>
          </template>

          <div v-else class="route-empty-state">
            No route details available.
          </div>
        </div>
      </section>
    </div>
  </transition>
</template>

<style scoped>
.route-details-overlay {
  position: fixed;
  inset: 0;
  z-index: 220;
  background: rgba(15, 23, 42, 0.52);
  display: grid;
  place-items: center;
  padding: 28px;
}

.route-details-shell {
  width: min(900px, calc(100vw - 64px));
  max-height: min(86vh, calc(100vh - 56px));
  border-radius: 18px;
  border: 1px solid #cfdae7;
  background: #f6f9fc;
  box-shadow: 0 24px 58px rgba(15, 23, 42, 0.28);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.route-details-head {
  min-height: 64px;
  padding: 12px 14px 12px 16px;
  border-bottom: 1px solid #d7e1ec;
  background: linear-gradient(180deg, #fdfefe 0%, #f4f8fb 100%);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.route-details-head-text {
  min-width: 0;
}

.route-details-title {
  margin: 0;
  font-size: clamp(18px, 1.6vw, 24px);
  font-weight: 700;
  line-height: 1.15;
  color: #0f172a;
}

.route-details-caption {
  margin: 3px 0 0;
  font-size: 12px;
  color: #4b627f;
}

.route-details-close-btn {
  width: 34px;
  height: 34px;
  border: 1px solid #c6d4e2;
  border-radius: 999px;
  background: #ffffff;
  color: #111827;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
}

.route-details-close-btn svg {
  width: 16px;
  height: 16px;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.route-details-close-btn:hover {
  background: #ecf3f9;
}

.route-details-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.summary-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
  gap: 10px;
}

.summary-stat-card {
  border: 1px solid #d3deea;
  border-radius: 12px;
  background: #ffffff;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.summary-stat-label {
  margin: 0;
  font-size: 11px;
  font-weight: 600;
  color: #5e7188;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.summary-stat-value {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: #0f172a;
}

.route-order-card {
  border: 1px solid #d3deea;
  border-radius: 12px;
  background: linear-gradient(180deg, #ffffff 0%, #f7fbff 100%);
  padding: 10px 12px;
}

.route-order-heading {
  font-size: 11px;
  font-weight: 700;
  color: #5e7188;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.route-order-primary {
  margin: 4px 0 0;
  font-size: 14px;
  line-height: 1.4;
  color: #0f172a;
  font-weight: 600;
}

.route-order-secondary {
  margin: 6px 0 0;
  font-size: 12px;
  line-height: 1.45;
  color: #334155;
}

.route-note {
  font-size: 12px;
  color: #855000;
  background: #fff8e8;
  border-radius: 10px;
  border: 1px solid #f4ddb2;
  padding: 8px 10px;
}

.legs-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.legs-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.legs-section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: #10223a;
}

.legs-toggle-all-btn {
  border: 0;
  background: transparent;
  color: #1f4f7d;
  font-size: 12px;
  font-weight: 700;
  padding: 0;
  cursor: pointer;
}

.legs-toggle-all-btn:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.leg-accordion-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.leg-accordion-item {
  border: 1px solid #d3deea;
  border-radius: 12px;
  background: #ffffff;
  overflow: hidden;
}

.leg-toggle {
  width: 100%;
  border: 0;
  background: transparent;
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  text-align: left;
  cursor: pointer;
}

.leg-toggle:hover {
  background: #f2f8fd;
}

.leg-toggle-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.leg-pill {
  width: fit-content;
  border-radius: 999px;
  background: #e8f2fc;
  color: #10375f;
  border: 1px solid #c8dbee;
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
}

.leg-route-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.35;
  color: #142235;
}

.leg-toggle-meta {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  flex: 0 0 auto;
}

.leg-metric {
  font-size: 12px;
  font-weight: 700;
  color: #0f172a;
}

.leg-mode-chip {
  border: 1px solid #d3deea;
  border-radius: 999px;
  background: #f8fbff;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 600;
  color: #334155;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.mode-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  display: inline-block;
}

.leg-chevron {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  border: 1px solid #ccd8e5;
  color: #355170;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: transform 180ms ease;
}

.leg-chevron svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

.leg-chevron.is-open {
  transform: rotate(180deg);
}

.steps-panel {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
}

.steps-panel.is-open {
  grid-template-rows: 1fr;
  opacity: 1;
}

.steps-panel-inner {
  overflow: hidden;
  border-top: 1px solid #e3ecf5;
  padding: 0 12px;
}

.route-steps {
  margin: 0;
  padding: 9px 0 10px 18px;
  font-size: 12px;
  color: #2b3f57;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.route-steps-empty {
  margin: 0;
  padding: 10px 0;
  font-size: 12px;
  color: #5f7186;
}

.route-empty-state {
  font-size: 13px;
  color: #5f7186;
  border: 1px dashed #ccd8e5;
  border-radius: 12px;
  padding: 12px;
  background: #f9fcff;
}

.route-empty-state-inline {
  padding: 10px 12px;
}

.route-details-fade-enter-active,
.route-details-fade-leave-active {
  transition: opacity 170ms ease;
}

.route-details-fade-enter-active .route-details-shell,
.route-details-fade-leave-active .route-details-shell {
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.route-details-fade-enter-from,
.route-details-fade-leave-to {
  opacity: 0;
}

.route-details-fade-enter-from .route-details-shell,
.route-details-fade-leave-to .route-details-shell {
  transform: translateY(8px) scale(0.995);
}

@media (max-width: 640px) {
  .route-details-overlay {
    padding: 18px;
  }

  .route-details-shell {
    width: min(420px, calc(100vw - 36px));
    max-height: min(82vh, calc(100vh - 36px));
    border-radius: 14px;
  }

  .route-details-head {
    min-height: 56px;
    padding: 10px 10px 10px 12px;
  }

  .route-details-title {
    font-size: 17px;
  }

  .route-details-body {
    padding: 10px;
    gap: 8px;
  }

  .summary-strip {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .summary-stat-card {
    padding: 8px 9px;
  }

  .summary-stat-value {
    font-size: 15px;
  }

  .route-order-card {
    padding: 9px 10px;
  }

  .route-order-primary {
    font-size: 13px;
  }

  .route-order-secondary {
    font-size: 11px;
  }

  .legs-section {
    gap: 8px;
  }

  .leg-accordion-list {
    gap: 6px;
  }

  .leg-toggle {
    flex-direction: column;
    align-items: flex-start;
    padding: 9px 10px;
  }

  .leg-toggle-meta {
    width: 100%;
    justify-content: space-between;
  }
}

@media (prefers-reduced-motion: reduce) {
  .route-details-fade-enter-active,
  .route-details-fade-leave-active,
  .route-details-fade-enter-active .route-details-shell,
  .route-details-fade-leave-active .route-details-shell,
  .steps-panel,
  .leg-chevron {
    transition: none !important;
  }
}
</style>
