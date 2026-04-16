<script setup>
import { computed } from 'vue'

const props = defineProps({
  shellClass: { type: [String, Array, Object], default: '' },
  shellStyle: { type: [String, Array, Object], default: null },
  mapWidth: { type: [Number, String], default: '100%' },
  mapHeight: { type: [Number, String], default: '100dvh' }
})

const mapSizeStyle = computed(() => ({
  '--layout-width': typeof props.mapWidth === 'number' ? `${props.mapWidth}px` : props.mapWidth,
  '--layout-height': typeof props.mapHeight === 'number' ? `${props.mapHeight}px` : props.mapHeight
}))

const resolvedStyle = computed(() => {
  if (!props.shellStyle) {
    return mapSizeStyle.value
  }

  if (Array.isArray(props.shellStyle)) {
    return [mapSizeStyle.value, ...props.shellStyle]
  }

  if (typeof props.shellStyle === 'string') {
    return [mapSizeStyle.value, props.shellStyle]
  }

  return {
    ...mapSizeStyle.value,
    ...(props.shellStyle || {})
  }
})
</script>

<template>
  <div class="route-planner-shell" :class="props.shellClass" :style="resolvedStyle">
    <slot />
  </div>
</template>

<style scoped>
.route-planner-shell {
  --layout-width: 100%;
  --layout-height: 100vh;
  --layout-height: 100dvh;
  --dock-expanded-width: 256px;
  --dock-collapsed-width: 72px;
  --dock-width: var(--dock-expanded-width);
  --mobile-safe-top: env(safe-area-inset-top, 0px);
  --mobile-safe-bottom: env(safe-area-inset-bottom, 0px);
  --mobile-nav-height: 0px;
  width: var(--layout-width);
  min-height: var(--layout-height);
  height: var(--layout-height);
}
</style>
