<script setup>
const props = defineProps({
  open: { type: Boolean, default: false },
  tripName: { type: String, default: '' }
})

const emit = defineEmits(['confirm', 'cancel'])
</script>

<template>
  <transition name="confirm-fade">
    <div v-if="props.open" class="confirm-overlay" @click.self="emit('cancel')">
      <section class="confirm-shell" role="dialog" aria-modal="true" aria-label="Confirm delete trip">
        <h3>Delete this trip?</h3>
        <p>
          <strong>{{ props.tripName || 'Untitled trip' }}</strong> will be removed from your list.
        </p>
        <div class="confirm-actions">
          <button type="button" class="btn secondary" @click="emit('cancel')">Cancel</button>
          <button type="button" class="btn danger" @click="emit('confirm')">Delete</button>
        </div>
      </section>
    </div>
  </transition>
</template>

<style scoped>
.confirm-overlay {
  position: fixed;
  inset: 0;
  z-index: 130;
  background: rgba(15, 18, 24, 0.44);
  display: grid;
  place-items: center;
  padding: 16px;
}

.confirm-shell {
  width: min(420px, calc(100vw - 32px));
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 22px 46px rgba(0, 0, 0, 0.22);
  padding: 18px;
}

.confirm-shell h3 {
  margin: 0 0 8px;
  font-size: 22px;
  line-height: 1.2;
  color: #121417;
}

.confirm-shell p {
  margin: 0;
  color: #30343a;
  font-size: 15px;
  line-height: 1.45;
}

.confirm-actions {
  margin-top: 16px;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.btn {
  height: 38px;
  border-radius: 999px;
  border: 0;
  padding: 0 16px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.btn.secondary {
  background: #eceff3;
  color: #121417;
}

.btn.danger {
  background: #cf202f;
  color: #fff;
}

.confirm-fade-enter-active,
.confirm-fade-leave-active {
  transition: opacity 140ms ease;
}

.confirm-fade-enter-from,
.confirm-fade-leave-to {
  opacity: 0;
}
</style>
