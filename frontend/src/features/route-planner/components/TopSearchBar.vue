<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'

const searchQuery = defineModel('searchQuery', { type: String, default: '' })
const searchInputEl = ref(null)

const props = defineProps({
  globalSuggestions: { type: Array, default: () => [] },
  inline: { type: Boolean, default: false },
  autoFocus: { type: Boolean, default: true }
})

const emit = defineEmits([
  'search-input',
  'search-focus',
  'search-blur',
  'select-suggestion',
  'clear-search'
])

const canClearSearch = computed(() => Boolean(searchQuery.value.trim()))

const focusSearch = () => {
  searchInputEl.value?.focus()
}

defineExpose({
  focusSearch
})

onMounted(() => {
  if (!props.autoFocus) return
  nextTick(() => {
    focusSearch()
  })
})
</script>

<template>
  <div class="top-search-bar" :class="{ inline: props.inline }">
    <div class="top-bar-inner">
      <div class="form">
        <div class="autocomplete">
          <input
            ref="searchInputEl"
            v-model="searchQuery"
            type="text"
            class="search-input"
            placeholder="Add some places"
            @input="emit('search-input')"
            @focus="emit('search-focus')"
            @blur="emit('search-blur')"
          />
          <div v-if="props.globalSuggestions.length" class="suggestions">
            <div class="suggestion-group">
              <div class="suggestion-header">Google results</div>
              <button
                v-for="suggestion in props.globalSuggestions"
                :key="suggestion.id"
                type="button"
                class="suggestion-item"
                @mousedown.prevent="emit('select-suggestion', suggestion)"
              >
                <span class="suggestion-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M12 21s-6-4.65-6-9.35A6 6 0 1 1 18 11.65C18 16.35 12 21 12 21z" />
                    <circle cx="12" cy="11.5" r="2.3" />
                  </svg>
                </span>
                <div class="suggestion-text">
                  <div class="suggestion-primary">{{ suggestion.primary }}</div>
                  <div class="suggestion-secondary">
                    {{ suggestion.secondary || suggestion.description }}
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="top-actions">
        <button
          v-if="canClearSearch"
          type="button"
          class="top-clear-btn"
          aria-label="Clear search"
          @click="emit('clear-search')"
        >
          ×
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.top-search-bar {
  position: absolute;
  top: 12px;
  left: 18px;
  right: 18px;
  box-sizing: border-box;
  z-index: 5;
}

.top-search-bar.inline {
  position: relative;
  top: auto;
  left: auto;
  right: auto;
  z-index: 30;
}

.top-bar-inner {
  width: min(660px, 75%);
  margin: 0 auto;
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px 6px 12px;
  background: rgba(255, 255, 255, 0.98);
  border-radius: 28px;
  border: 1px solid rgba(218, 220, 224, 0.7);
  box-shadow: 0 2px 8px rgba(60, 64, 67, 0.16);
}

.top-search-bar.inline .top-bar-inner {
  width: 100%;
  margin: 0;
  overflow: visible;
  z-index: 30;
}

.form {
  flex: 1;
  min-width: 0;
}

.autocomplete {
  position: relative;
  width: 100%;
  min-width: 240px;
}

.top-search-bar.inline .autocomplete {
  position: static;
  min-width: 0;
}

.top-search-bar.inline .suggestions {
  left: 0;
  right: 0;
  width: 100%;
  z-index: 120;
}

.search-input {
  width: 100%;
  height: 40px;
  box-sizing: border-box;
  border: 0;
  border-radius: 0;
  background: transparent;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%235f6368' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='11' cy='11' r='6'/%3E%3Cpath d='m16 16 5 5'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-size: 22px 22px;
  background-position: 8px center;
  padding: 0 12px 0 40px;
  font-size: 16px;
  color: #202124;
  font-family: Roboto, sans-serif;
}

.search-input:focus {
  outline: none;
}

.search-input:focus::placeholder {
  color: #9ca3af;
}

.suggestions {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  right: 0;
  width: 100%;
  box-sizing: border-box;
  background: #ffffff;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  box-shadow: 0 10px 22px rgba(17, 24, 39, 0.16);
  max-height: 240px;
  overflow-y: auto;
  z-index: 12;
}

.suggestion-group + .suggestion-group {
  border-top: 1px solid #f0f0f0;
}

.suggestion-header {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #6b7280;
  padding: 6px 10px;
  background: #f9fafb;
}

.suggestion-item {
  width: 100%;
  text-align: left;
  background: #ffffff;
  border: 0;
  padding: 8px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  cursor: pointer;
  color: #111827;
  font-family: inherit;
  height: auto;
  min-height: 44px;
}

.suggestion-item:hover {
  background: #eef3ff;
}

.suggestion-icon {
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
  border-radius: 50%;
  background: #eef2ff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.suggestion-icon svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: #1f2937;
  stroke-width: 1.8;
}

.suggestion-item + .suggestion-item {
  border-top: 1px solid #f0f0f0;
}

.suggestion-text {
  display: flex;
  flex-direction: column;
  gap: 0;
  flex: 1;
  min-width: 0;
}

.suggestion-primary {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.15;
  white-space: normal;
  word-break: break-word;
}

.suggestion-secondary {
  font-size: 11px;
  color: #555;
  line-height: 1.15;
  white-space: normal;
  word-break: break-word;
}

.top-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-shrink: 0;
  flex-wrap: nowrap;
}

.top-clear-btn {
  width: 38px;
  height: 38px;
  border: 0;
  background: transparent;
  color: #3c4043;
  border-radius: 50%;
  font-size: 30px;
  line-height: 1;
  font-weight: 300;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  margin-right: 2px;
}

.top-clear-btn:hover {
  background: #f1f3f4;
}

.top-search-bar.inline .top-clear-btn {
  background: #f1f3f4;
  color: #111827;
  font-size: 24px;
  font-weight: 400;
  margin-right: 0;
}

.top-clear-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

@media (max-width: 1200px) {
  .top-bar-inner {
    flex-wrap: nowrap;
    border-radius: 18px;
    padding: 8px 8px 8px 10px;
  }

  .top-actions {
    width: auto;
    justify-content: flex-end;
    gap: 6px;
  }

  .form {
    width: auto;
    flex: 1;
    min-width: 0;
  }

  .autocomplete {
    min-width: 0;
    width: 100%;
  }

  .search-input {
    font-size: 15px;
    height: 38px;
  }
}

@media (max-width: 760px) {
  .top-search-bar.inline .top-actions {
    gap: 6px;
  }
}

@media (max-width: 640px) {
  .top-search-bar {
    top: 8px;
    left: 8px;
    right: 8px;
  }

  .top-search-bar.inline {
    top: auto;
    left: auto;
    right: auto;
  }

  .top-bar-inner {
    width: 100%;
    flex-wrap: nowrap;
    border-radius: 24px;
    padding: 4px 6px 4px 10px;
    gap: 6px;
  }

  .form {
    width: auto;
    flex: 1;
    min-width: 0;
  }

  .autocomplete {
    width: 100%;
    min-width: 0;
    position: static;
  }

  .search-input {
    height: 42px;
    font-size: 16px;
    background-size: 24px 24px;
    background-position: 8px center;
    padding: 0 10px 0 38px;
  }

  .top-actions {
    width: auto;
    justify-content: flex-end;
    flex-wrap: nowrap;
    gap: 2px;
  }

  .top-clear-btn {
    width: 40px;
    height: 40px;
    margin-right: 0;
    font-size: 28px;
    border-radius: 50%;
  }

  .top-clear-btn:hover {
    background: #f1f3f4;
  }

}
</style>
