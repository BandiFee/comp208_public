<script setup>
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({
  text: { type: String, required: true },
  placement: { type: String, default: 'top' },
  disabled: { type: Boolean, default: false },
  openDelayMs: { type: Number, default: 0 },
  closeDelayMs: { type: Number, default: 80 },
  maxWidth: { type: String, default: '260px' }
})

const isOpen = ref(false)
const anchorEl = ref(null)
const tooltipViewportPoint = ref({ top: 0, left: 0 })

let openTimer = null
let closeTimer = null

const instance = getCurrentInstance()
const tooltipId = `ui-tooltip-${instance?.uid || Math.random().toString(36).slice(2, 9)}`

const normalizeDelay = (value, fallback = 0) => {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric < 0) return fallback
  return Math.trunc(numeric)
}

const normalizedText = computed(() => String(props.text || '').trim())
const resolvedPlacement = computed(() => (props.placement === 'bottom' ? 'bottom' : 'top'))
const resolvedMaxWidth = computed(() => {
  const value = String(props.maxWidth || '').trim()
  return value || '260px'
})
const shouldEnableTooltip = computed(
  () => !props.disabled && normalizedText.value.length > 0
)
const triggerAttrs = computed(() => {
  if (!shouldEnableTooltip.value) return {}
  return { 'aria-describedby': tooltipId }
})

const clearOpenTimer = () => {
  if (openTimer === null) return
  clearTimeout(openTimer)
  openTimer = null
}

const clearCloseTimer = () => {
  if (closeTimer === null) return
  clearTimeout(closeTimer)
  closeTimer = null
}

const clearTimers = () => {
  clearOpenTimer()
  clearCloseTimer()
}

const updateTooltipPosition = () => {
  const anchor = anchorEl.value
  if (!(anchor instanceof HTMLElement)) return
  const rect = anchor.getBoundingClientRect()
  const nextLeft = rect.left + rect.width / 2
  const offset = 8
  const nextTop =
    resolvedPlacement.value === 'bottom'
      ? rect.bottom + offset
      : rect.top - offset

  tooltipViewportPoint.value = {
    left: nextLeft,
    top: nextTop
  }
}

const handleViewportChange = () => {
  if (!isOpen.value) return
  updateTooltipPosition()
}

const openTooltip = () => {
  clearCloseTimer()
  if (!shouldEnableTooltip.value) {
    isOpen.value = false
    clearOpenTimer()
    return
  }

  if (isOpen.value) return

  const delay = normalizeDelay(props.openDelayMs, 0)
  if (delay <= 0) {
    isOpen.value = true
    nextTick(() => {
      updateTooltipPosition()
    })
    clearOpenTimer()
    return
  }

  clearOpenTimer()
  openTimer = setTimeout(() => {
    openTimer = null
    if (shouldEnableTooltip.value) {
      isOpen.value = true
      nextTick(() => {
        updateTooltipPosition()
      })
    }
  }, delay)
}

const closeTooltip = () => {
  clearOpenTimer()

  const delay = normalizeDelay(props.closeDelayMs, 80)
  if (delay <= 0) {
    isOpen.value = false
    clearCloseTimer()
    return
  }

  clearCloseTimer()
  closeTimer = setTimeout(() => {
    closeTimer = null
    isOpen.value = false
  }, delay)
}

const handleMouseEnter = () => {
  openTooltip()
}

const handleMouseLeave = () => {
  closeTooltip()
}

const handleFocusIn = () => {
  openTooltip()
}

const handleFocusOut = (event) => {
  const currentTarget = event.currentTarget
  const relatedTarget = event.relatedTarget
  if (
    currentTarget &&
    typeof currentTarget.contains === 'function' &&
    relatedTarget &&
    currentTarget.contains(relatedTarget)
  ) {
    return
  }
  closeTooltip()
}

const handleKeydown = (event) => {
  if (event.key !== 'Escape') return
  clearTimers()
  isOpen.value = false
}

watch(shouldEnableTooltip, (enabled) => {
  if (enabled) return
  clearTimers()
  isOpen.value = false
})

watch(
  () => [isOpen.value, resolvedPlacement.value, normalizedText.value, resolvedMaxWidth.value],
  ([open]) => {
    window.removeEventListener('scroll', handleViewportChange, true)
    window.removeEventListener('resize', handleViewportChange)

    if (!open) {
      return
    }

    nextTick(() => {
      updateTooltipPosition()
    })

    window.addEventListener('scroll', handleViewportChange, true)
    window.addEventListener('resize', handleViewportChange)
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('scroll', handleViewportChange, true)
  window.removeEventListener('resize', handleViewportChange)
  clearTimers()
})
</script>

<template>
  <span
    ref="anchorEl"
    class="ui-tooltip-anchor"
    @mouseenter="handleMouseEnter"
    @mouseleave="handleMouseLeave"
    @focusin="handleFocusIn"
    @focusout="handleFocusOut"
    @keydown="handleKeydown"
  >
    <slot :triggerAttrs="triggerAttrs" />
    <Teleport to="body">
      <span
        v-if="normalizedText"
        :id="tooltipId"
        role="tooltip"
        class="ui-tooltip-bubble"
        :class="[`is-${resolvedPlacement}`, { 'is-open': isOpen && shouldEnableTooltip }]"
        :style="{
          maxWidth: resolvedMaxWidth,
          top: `${tooltipViewportPoint.top}px`,
          left: `${tooltipViewportPoint.left}px`
        }"
        :aria-hidden="isOpen && shouldEnableTooltip ? 'false' : 'true'"
      >
        {{ normalizedText }}
      </span>
    </Teleport>
  </span>
</template>

<style scoped>
.ui-tooltip-anchor {
  position: relative;
  display: inline-flex;
  max-width: 100%;
}

.ui-tooltip-bubble {
  position: fixed;
  z-index: 4000;
  width: max-content;
  border-radius: 10px;
  border: 1px solid rgba(15, 23, 42, 0.18);
  background: rgba(15, 23, 42, 0.96);
  color: #f8fafc;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.25;
  text-align: center;
  white-space: normal;
  overflow-wrap: anywhere;
  padding: 7px 9px;
  box-shadow: 0 8px 20px rgba(15, 23, 42, 0.28);
  pointer-events: none;
  opacity: 0;
  transition: opacity 120ms ease, transform 120ms ease;
}

.ui-tooltip-bubble.is-top {
  --ui-tooltip-shift: 4px;
  transform: translate(-50%, calc(-100% + var(--ui-tooltip-shift)));
}

.ui-tooltip-bubble.is-bottom {
  --ui-tooltip-shift: -4px;
  transform: translate(-50%, var(--ui-tooltip-shift));
}

.ui-tooltip-bubble.is-open {
  opacity: 1;
}

.ui-tooltip-bubble.is-top.is-open {
  transform: translate(-50%, -100%);
}

.ui-tooltip-bubble.is-bottom.is-open {
  transform: translate(-50%, 0);
}
</style>
