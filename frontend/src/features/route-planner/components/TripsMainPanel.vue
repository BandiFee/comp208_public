<script setup>
import { computed } from 'vue'
import TripCard from './TripCard.vue'

const props = defineProps({
  trips: {
    type: Array,
    default: () => []
  },
  mobile: {
    type: Boolean,
    default: false
  },
  mobileBottomInset: {
    type: Number,
    default: 0
  }
})

const emit = defineEmits(['create-trip', 'delete-trip', 'open-trip'])

const hasTrips = computed(() => Array.isArray(props.trips) && props.trips.length > 0)

const requestCreateTrip = () => emit('create-trip')
const requestDeleteTrip = (tripId) => emit('delete-trip', tripId)
const requestOpenTrip = (tripId) => emit('open-trip', tripId)
</script>

<template>
  <section
    class="trips-main-panel"
    :class="{ 'is-mobile': props.mobile }"
    :style="{ '--mobile-bottom-inset': `${Math.max(0, Math.round(Number(props.mobileBottomInset) || 0))}px` }"
  >
    <div class="trips-main-body">
      <div class="header-row">
        <h1 class="title">Your trips</h1>
        <button v-if="hasTrips" type="button" class="new-trip-btn" @click="requestCreateTrip">
          <span aria-hidden="true">+</span>
          <span>New trip</span>
        </button>
      </div>

      <div v-if="!hasTrips" class="empty-wrap">
        <div class="empty-icon" aria-hidden="true">
          <img class="empty-icon-mark" src="/favicon-256.ico" alt="" />
        </div>

        <h2>No trips yet? Start planning your journey.</h2>
        <p>Add attractions, design routes, and build your perfect trip.</p>

        <button type="button" class="create-trip-btn" @click="requestCreateTrip">Create a trip</button>
      </div>

      <div v-else class="trips-grid">
        <TripCard
          v-for="trip in props.trips"
          :key="trip.id"
          :trip="trip"
          @request-delete="requestDeleteTrip"
          @open="requestOpenTrip"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.trips-main-panel {
  --mobile-bottom-inset: 0px;
  --mobile-safe-bottom-inset: max(var(--mobile-bottom-inset), env(safe-area-inset-bottom, 0px));
  min-width: 0;
  height: 100%;
  background: #fbfbfc;
  color: #111827;
  display: flex;
  flex-direction: column;
}

.trips-main-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 36px 72px 30px;
}

.header-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.title {
  margin: 8px 0 0;
  font-size: clamp(27px, 2.8vw, 40px);
  font-weight: 550;
  line-height: 1.08;
  letter-spacing: 0.02em;
  color: #0e0e0f;
  font-family: 'Nunito', 'Avenir Next Rounded', 'Segoe UI Rounded', 'Sora', sans-serif;
}

.new-trip-btn {
  position: relative;
  height: 44px;
  border: 0;
  border-radius: 999px;
  background: #090a0b;
  color: #fff;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 16px;
  cursor: pointer;
  font-size: 16px;
  font-weight: 600;
  overflow: hidden;
  transform: translateZ(0) scale(1);
  transition:
    transform 120ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 140ms ease,
    box-shadow 180ms ease;
}

.new-trip-btn::after {
  content: '';
  position: absolute;
  inset: 50%;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.28) 0%, rgba(255, 255, 255, 0) 72%);
  transform: translate(-50%, -50%) scale(0.2);
  opacity: 0;
  pointer-events: none;
  transition:
    transform 220ms ease,
    opacity 220ms ease;
}

.new-trip-btn span:first-child {
  position: relative;
  z-index: 1;
  font-size: 18px;
  line-height: 1;
}

.new-trip-btn span:last-child {
  position: relative;
  z-index: 1;
}

.new-trip-btn:hover {
  background: #1b1f24;
  box-shadow: 0 14px 30px rgba(15, 23, 42, 0.24);
  transform: translateY(-2px) scale(1.03);
}

.new-trip-btn:active {
  transform: scale(0.9);
}

.new-trip-btn:active::after {
  transform: translate(-50%, -50%) scale(2);
  opacity: 1;
}

.empty-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  transform: translateY(-30px);
}

.empty-icon {
  width: 92px;
  height: 92px;
  border-radius: 50%;
  background: linear-gradient(140deg, #4d9ff7 0%, #7ed1c4 58%, #9ed86f 100%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  position: relative;
  box-shadow: 0 14px 28px rgba(88, 155, 176, 0.3), inset 0 1px 6px rgba(255, 255, 255, 0.35);
}

.empty-icon::after {
  content: '';
  position: absolute;
  top: 14px;
  left: 18px;
  width: 28px;
  height: 18px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.22);
  transform: rotate(-20deg);
}

.empty-icon-mark {
  width: 52px;
  height: 52px;
  object-fit: contain;
  display: block;
}

.empty-wrap h2 {
  margin: 22px 0 8px;
  font-size: clamp(24px, 2.1vw, 36px);
  line-height: 1.18;
  color: #0f1012;
  font-family: 'Sora', 'Avenir Next', 'Segoe UI', sans-serif;
}

.empty-wrap p {
  margin: 0 0 24px;
  font-size: clamp(16px, 1.05vw, 21px);
  line-height: 1.4;
  color: #26272a;
  max-width: 700px;
}

.create-trip-btn {
  position: relative;
  height: 64px;
  border: 0;
  border-radius: 999px;
  background: #070707;
  color: #fff;
  font-size: 20px;
  font-weight: 500;
  padding: 0 32px;
  cursor: pointer;
  overflow: hidden;
  transform: translateZ(0) scale(1);
  transition:
    transform 120ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 140ms ease,
    box-shadow 180ms ease;
}

.create-trip-btn::after {
  content: '';
  position: absolute;
  inset: 50%;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.28) 0%, rgba(255, 255, 255, 0) 72%);
  transform: translate(-50%, -50%) scale(0.2);
  opacity: 0;
  pointer-events: none;
  transition:
    transform 220ms ease,
    opacity 220ms ease;
}

.create-trip-btn:hover {
  background: #1b1f24;
  box-shadow: 0 18px 34px rgba(15, 23, 42, 0.26);
  transform: translateY(-2px) scale(1.02);
}

.create-trip-btn:active {
  transform: scale(0.92);
}

.create-trip-btn:active::after {
  transform: translate(-50%, -50%) scale(2);
  opacity: 1;
}

.trips-grid {
  margin-top: 24px;
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  overflow: visible;
  padding-bottom: 8px;
}

@media (max-width: 980px) {
  .trips-grid {
    gap: 14px;
  }
}

@media (max-width: 1200px) {
  .trips-main-body {
    padding: 16px 40px 24px;
  }

  .empty-wrap {
    transform: translateY(-10px);
  }
}

@media (max-width: 768px) {
  .trips-main-panel.is-mobile {
    background: #ffffff;
  }

  .trips-main-body {
    padding: 20px 20px calc(20px + var(--mobile-safe-bottom-inset));
  }

  .header-row {
    align-items: center;
    gap: 12px;
  }

  .title {
    margin-top: 0;
    font-size: clamp(22px, 7vw, 32px);
  }

  .new-trip-btn {
    height: 40px;
    padding: 0 14px;
    font-size: 14px;
    flex-shrink: 0;
  }

  .empty-icon {
    width: 76px;
    height: 76px;
  }

  .empty-icon-mark {
    width: 44px;
    height: 44px;
  }

  .create-trip-btn {
    height: 48px;
    font-size: 16px;
    padding: 0 20px;
  }

  .trips-grid {
    grid-template-columns: 1fr;
    gap: 14px;
    margin-top: 18px;
    padding-bottom: calc(6px + var(--mobile-safe-bottom-inset));
  }
}
</style>
