<script setup>
import { RouterLink } from 'vue-router'

const emit = defineEmits(['dismiss'])
</script>

<template>
  <aside class="privacy-notice" aria-live="polite" aria-label="Privacy notice">
    <div class="privacy-notice__copy">
      <p class="privacy-notice__eyebrow">Privacy and data use</p>
      <p class="privacy-notice__text">
        SíTrip stores trips, chats, and search state in your browser so you can continue later.
        It only requests your location when you choose to use it. Google Maps services power map
        and place features, and AI chat content is sent to the backend AI provider configured for
        this app.
      </p>
    </div>

    <div class="privacy-notice__actions">
      <RouterLink to="/privacy" class="privacy-notice__link">
        Review privacy policy
      </RouterLink>
      <button type="button" class="privacy-notice__button" @click="emit('dismiss')">
        Understood
      </button>
    </div>
  </aside>
</template>

<style scoped>
.privacy-notice {
  position: fixed;
  right: 18px;
  bottom: calc(18px + env(safe-area-inset-bottom, 0px));
  z-index: 2400;
  width: min(420px, calc(100vw - 24px));
  padding: 16px 16px 14px;
  border: 1px solid #d1d5db;
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.98);
  box-shadow: 0 22px 46px rgba(17, 24, 39, 0.14);
  backdrop-filter: blur(16px);
  color: #111827;
}

.privacy-notice__copy {
  display: grid;
  gap: 8px;
}

.privacy-notice__eyebrow {
  margin: 0;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #111827;
}

.privacy-notice__text {
  margin: 0;
  font-size: 14px;
  line-height: 1.55;
}

.privacy-notice__actions {
  margin-top: 14px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.privacy-notice__link,
.privacy-notice__button {
  appearance: none;
  border-radius: 999px;
  padding: 10px 14px;
  font-size: 13px;
  font-weight: 700;
  text-decoration: none;
  transition: transform 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
}

.privacy-notice__link {
  border: 1px solid #d1d5db;
  background: #ffffff;
  color: #111827;
}

.privacy-notice__button {
  border: 0;
  background: #111827;
  color: #ffffff;
  cursor: pointer;
  box-shadow: 0 10px 24px rgba(17, 24, 39, 0.18);
}

.privacy-notice__link:hover,
.privacy-notice__link:focus-visible,
.privacy-notice__button:hover,
.privacy-notice__button:focus-visible {
  transform: translateY(-1px);
  box-shadow: 0 10px 24px rgba(17, 24, 39, 0.1);
}

@media (max-width: 640px) {
  .privacy-notice {
    right: 12px;
    left: 12px;
    bottom: calc(12px + env(safe-area-inset-bottom, 0px));
    width: auto;
    padding: 15px 14px 13px;
  }

  .privacy-notice__actions {
    flex-direction: column;
  }

  .privacy-notice__link,
  .privacy-notice__button {
    width: 100%;
    text-align: center;
    justify-content: center;
  }
}
</style>
