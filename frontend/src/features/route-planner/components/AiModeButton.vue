<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps({
  iconOnly: { type: Boolean, default: false },
  label: { type: String, default: 'AI Mode' },
  title: { type: String, default: '' },
  ariaLabel: { type: String, default: 'AI Mode' }
})

const emit = defineEmits(['click'])

const aiModeButtonEl = ref(null)
const aiModeGlowStates = new WeakMap()
let aiModeIntroRafId = 0

const stopAiModeIntroGlow = ({ keepVisible = false } = {}) => {
  if (aiModeIntroRafId) {
    window.cancelAnimationFrame(aiModeIntroRafId)
    aiModeIntroRafId = 0
  }
  if (!(aiModeButtonEl.value instanceof HTMLElement)) {
    return
  }
  aiModeButtonEl.value.style.setProperty('--rainbow-opacity', keepVisible ? '1' : '0')
}

const startAiModeIntroGlow = () => {
  const target = aiModeButtonEl.value
  if (!(target instanceof HTMLElement)) return

  stopAiModeIntroGlow()

  const durationMs = 1800
  const startAt = performance.now()
  target.style.setProperty('--rainbow-opacity', '1')

  const tick = (now) => {
    const progress = Math.min((now - startAt) / durationMs, 1)
    const eased = 1 - (1 - progress) ** 3
    const angle = -105 + eased * 300
    target.style.setProperty('--rainbow-angle', `${angle.toFixed(1)}deg`)

    if (progress < 1) {
      aiModeIntroRafId = window.requestAnimationFrame(tick)
      return
    }

    aiModeIntroRafId = 0
    target.style.setProperty('--rainbow-opacity', '0')
  }

  aiModeIntroRafId = window.requestAnimationFrame(tick)
}

const animateAiModeGlowAngle = (target, nextAngle) => {
  let state = aiModeGlowStates.get(target)
  if (!state) {
    state = { currentAngle: nextAngle, targetAngle: nextAngle, rafId: 0 }
    aiModeGlowStates.set(target, state)
    target.style.setProperty('--rainbow-angle', `${nextAngle.toFixed(1)}deg`)
    return
  }

  state.targetAngle = nextAngle
  if (state.rafId) return

  const step = () => {
    const delta = ((state.targetAngle - state.currentAngle + 540) % 360) - 180
    state.currentAngle += delta * 0.1
    target.style.setProperty('--rainbow-angle', `${state.currentAngle.toFixed(1)}deg`)

    if (Math.abs(delta) < 0.2) {
      state.currentAngle = state.targetAngle
      target.style.setProperty('--rainbow-angle', `${state.currentAngle.toFixed(1)}deg`)
      state.rafId = 0
      return
    }

    state.rafId = window.requestAnimationFrame(step)
  }

  state.rafId = window.requestAnimationFrame(step)
}

const stopAiModeGlowAngleAnimation = (target) => {
  const state = aiModeGlowStates.get(target)
  if (!state) return
  if (state.rafId) {
    window.cancelAnimationFrame(state.rafId)
    state.rafId = 0
  }
  state.targetAngle = state.currentAngle
}

const setAiModeGlowFromEvent = (event, { active = true } = {}) => {
  const target = event?.currentTarget
  if (!(target instanceof HTMLElement)) return

  const rect = target.getBoundingClientRect()
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  const dx = x - rect.width / 2
  const dy = y - rect.height / 2
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90

  animateAiModeGlowAngle(target, angle)
  target.style.setProperty('--rainbow-opacity', active ? '1' : '0')
}

const activateAiModeGlow = (event) => {
  stopAiModeIntroGlow({ keepVisible: true })
  setAiModeGlowFromEvent(event, { active: true })
}

const updateAiModeGlow = (event) => {
  setAiModeGlowFromEvent(event, { active: true })
}

const clearAiModeGlow = (event) => {
  const target = event?.currentTarget
  if (target instanceof HTMLElement) {
    stopAiModeGlowAngleAnimation(target)
  }
  setAiModeGlowFromEvent(event, { active: false })
}

onMounted(() => {
  window.requestAnimationFrame(() => {
    startAiModeIntroGlow()
  })
})

onBeforeUnmount(() => {
  stopAiModeIntroGlow()
  if (aiModeButtonEl.value instanceof HTMLElement) {
    stopAiModeGlowAngleAnimation(aiModeButtonEl.value)
  }
})
</script>

<template>
  <button
    ref="aiModeButtonEl"
    type="button"
    class="top-ai-mode-btn"
    :class="{ 'icon-only': props.iconOnly }"
    :title="props.title || null"
    :aria-label="props.ariaLabel"
    @click="emit('click')"
    @mouseenter="activateAiModeGlow"
    @mousemove="updateAiModeGlow"
    @mouseleave="clearAiModeGlow"
  >
    <span class="ai-mode-icon" aria-hidden="true">✦</span>
    <span v-if="!props.iconOnly" class="ai-mode-label">{{ props.label }}</span>
  </button>
</template>

<style scoped>
.top-ai-mode-btn {
  --ai-mode-icon-only-size: 40px;
  --ai-mode-ring-gap: 2px;
  --ai-mode-icon-font-size: 14px;
  --ai-mode-icon-only-font-size: clamp(15px, calc(var(--ai-mode-icon-only-size) * 0.42), 18px);
  min-height: 38px;
  border: 1px solid transparent;
  background: #f8f9fa;
  color: #202124;
  border-radius: 999px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  padding: 0 16px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  position: relative;
  isolation: isolate;
  font-family: inherit;
  --rainbow-angle: 0deg;
  --rainbow-opacity: 0;
  transition: background 140ms ease;
}

.top-ai-mode-btn::before {
  content: '';
  position: absolute;
  inset: calc(var(--ai-mode-ring-gap) * -1);
  border-radius: inherit;
  padding: var(--ai-mode-ring-gap);
  background: conic-gradient(
    from var(--rainbow-angle),
    #ff4d6d 0deg,
    #ff8a00 55deg,
    #ffd400 105deg,
    #35d07f 155deg,
    #00c2ff 210deg,
    #4e7bff 270deg,
    #9b5cff 320deg,
    #ff4d6d 360deg
  );
  opacity: var(--rainbow-opacity);
  pointer-events: none;
  transition: opacity 260ms ease;
  z-index: -1;
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
}

.top-ai-mode-btn:hover {
  background: #eef1f5;
}

.ai-mode-icon {
  font-size: var(--ai-mode-icon-font-size);
  line-height: 1;
  color: #202124;
}

.ai-mode-label {
  display: inline-block;
  line-height: 1;
}

.top-ai-mode-btn.icon-only {
  width: var(--ai-mode-icon-only-size);
  min-width: var(--ai-mode-icon-only-size);
  min-height: var(--ai-mode-icon-only-size);
  padding: 0;
  border-radius: 50%;
  justify-content: center;
  gap: 0;
}

.top-ai-mode-btn.icon-only .ai-mode-icon {
  font-size: var(--ai-mode-icon-only-font-size);
}

@media (max-width: 640px) {
  .top-ai-mode-btn {
    width: 40px;
    min-width: 40px;
    min-height: 40px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    justify-content: center;
    gap: 0;
  }

  .top-ai-mode-btn::before {
    inset: -1px;
    padding: 1px;
  }

  .top-ai-mode-btn:hover {
    background: #f1f3f4;
  }

  .ai-mode-icon {
    font-size: 22px;
  }

  .top-ai-mode-btn.icon-only .ai-mode-icon {
    font-size: 22px;
  }

  .ai-mode-label {
    display: none;
  }
}
</style>
