<script setup>
import { onMounted, ref } from 'vue'
import { RouterView } from 'vue-router'
import PrivacyNotice from './features/route-planner/components/shared/PrivacyNotice.vue'
import {
  acknowledgePrivacyNotice,
  hasAcknowledgedPrivacyNotice
} from './features/route-planner/services/privacyConsentState'

const showPrivacyNotice = ref(false)

const dismissPrivacyNotice = () => {
  acknowledgePrivacyNotice()
  showPrivacyNotice.value = false
}

onMounted(() => {
  showPrivacyNotice.value = !hasAcknowledgedPrivacyNotice()
})
</script>

<template>
  <main class="page">
    <RouterView />
    <PrivacyNotice v-if="showPrivacyNotice" @dismiss="dismissPrivacyNotice" />
  </main>
</template>

<style scoped>
.page {
  --mobile-safe-top: env(safe-area-inset-top, 0px);
  --mobile-safe-bottom: env(safe-area-inset-bottom, 0px);
  --mobile-nav-height: 0px;
  width: 100%;
  min-height: 100vh;
  min-height: 100dvh;
  height: 100vh;
  height: 100dvh;
  display: flex;
  align-items: stretch;
  justify-content: stretch;
  padding: 0;
  margin: 0;
  background: #f5f7fb;
  color: #111827;
  box-sizing: border-box;
}
</style>
