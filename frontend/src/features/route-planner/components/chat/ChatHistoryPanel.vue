<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({
  searchQuery: { type: String, default: '' },
  chats: {
    type: Array,
    default: () => []
  },
  activeChatId: { type: String, default: '' }
})

const emit = defineEmits([
  'update:searchQuery',
  'select-chat',
  'new-chat',
  'request-rename',
  'request-delete'
])

const actionMenuChatId = ref('')
const panelEl = ref(null)

const normalizedChats = computed(() =>
  (Array.isArray(props.chats) ? props.chats : []).map((chat) => ({
    ...chat,
    id: String(chat?.id || '').trim(),
    title: String(chat?.title || 'Untitled').trim() || 'Untitled'
  }))
)

const filteredChats = computed(() => {
  const normalizedQuery = String(props.searchQuery || '').trim().toLowerCase()
  if (!normalizedQuery) return normalizedChats.value
  return normalizedChats.value.filter((chat) =>
    String(chat.title || '').toLowerCase().includes(normalizedQuery)
  )
})

const closeActionMenu = () => {
  actionMenuChatId.value = ''
}

const toggleActionMenu = (chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return
  actionMenuChatId.value = actionMenuChatId.value === normalizedChatId ? '' : normalizedChatId
}

const handlePointerDown = (event) => {
  if (!actionMenuChatId.value) return
  const panel = panelEl.value
  if (panel instanceof HTMLElement && panel.contains(event.target)) return
  closeActionMenu()
}

const requestRename = (chatId) => {
  emit('request-rename', chatId)
  closeActionMenu()
}

const requestDelete = (chatId) => {
  emit('request-delete', chatId)
  closeActionMenu()
}

const handleChatRowKeydown = (event, chatId) => {
  if (!event) return
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  emit('select-chat', chatId)
}

watch(
  () => props.activeChatId,
  () => {
    closeActionMenu()
  }
)

watch(actionMenuChatId, (nextValue) => {
  if (nextValue) {
    window.addEventListener('pointerdown', handlePointerDown)
    return
  }
  window.removeEventListener('pointerdown', handlePointerDown)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', handlePointerDown)
})
</script>

<template>
  <section ref="panelEl" class="chat-history-panel" aria-label="Chat history">
    <header class="panel-head">
      <h2>Chats</h2>
    </header>

    <div class="panel-search-row">
      <span class="search-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <circle cx="11" cy="11" r="6"></circle>
          <path d="m16 16 5 5"></path>
        </svg>
      </span>
      <input
        :value="props.searchQuery"
        type="text"
        class="panel-search-input"
        placeholder="Search chats..."
        @input="emit('update:searchQuery', $event.target.value)"
      />
    </div>

    <div class="panel-shortcuts">
      <button type="button" class="shortcut-btn" @click="emit('new-chat')">
        <span class="shortcut-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="8"></circle>
            <path d="M12 9v6"></path>
            <path d="M9 12h6"></path>
          </svg>
        </span>
        <span>New chat</span>
      </button>
    </div>

    <div class="panel-list-title">Chats</div>
    <div class="chat-list">
      <div
        v-for="chat in filteredChats"
        :key="chat.id"
        class="chat-row"
        :class="{ active: chat.id === props.activeChatId }"
        role="button"
        tabindex="0"
        @click="emit('select-chat', chat.id)"
        @keydown="handleChatRowKeydown($event, chat.id)"
      >
        <span class="chat-row-title">{{ chat.title }}</span>
        <span class="chat-row-actions">
          <button
            type="button"
            class="chat-action-btn"
            title="Chat actions"
            aria-label="Chat actions"
            @click.stop="toggleActionMenu(chat.id)"
          >
            <span></span><span></span><span></span>
          </button>

          <div v-if="actionMenuChatId === chat.id" class="chat-action-menu">
            <button type="button" class="menu-item" @click.stop="requestRename(chat.id)">
              Rename chat
            </button>
            <button type="button" class="menu-item danger" @click.stop="requestDelete(chat.id)">
              Delete chat
            </button>
          </div>
        </span>
      </div>

      <div v-if="!filteredChats.length" class="empty-list-hint">No chats found.</div>
    </div>
  </section>
</template>

<style scoped>
.chat-history-panel {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  background: #f8f8f8;
  border-right: 1px solid #e5e7eb;
  padding: 14px 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.panel-head h2 {
  margin: 0;
  font-size: 34px;
  line-height: 1.05;
  letter-spacing: -0.02em;
  color: #111827;
}

.panel-search-row {
  height: 46px;
  border-radius: 999px;
  background: #e5e7eb;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
}

.search-icon {
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #374151;
}

.search-icon svg {
  width: 20px;
  height: 20px;
  stroke: currentColor;
  stroke-width: 2;
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.panel-search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  font-size: 17px;
  color: #111827;
}

.panel-search-input:focus {
  outline: none;
}

.panel-search-input::placeholder {
  color: #6b7280;
}

.panel-shortcuts {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.shortcut-btn {
  width: 100%;
  height: 42px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: #111827;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0 8px;
  font-size: 16px;
  cursor: pointer;
}

.shortcut-btn:hover {
  background: #eceff3;
}

.shortcut-icon {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.shortcut-icon svg {
  width: 24px;
  height: 24px;
  stroke: currentColor;
  stroke-width: 2;
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.panel-list-title {
  margin-top: 2px;
  color: #8b9098;
  font-size: 15px;
  font-weight: 500;
}

.chat-list {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.chat-row {
  position: relative;
  width: 100%;
  min-height: 50px;
  border: 0 solid transparent;
  border-radius: 14px;
  background: transparent;
  color: #111827;
  text-align: left;
  padding: 0 8px 0 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
}

.chat-row:focus-visible {
  outline: 2px solid #9fb0cb;
  outline-offset: 1px;
}

.chat-row:hover {
  background: #eceff3;
}

.chat-row.active {
  background: #e4e7ec;
}

.chat-row-title {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chat-row-actions {
  position: relative;
  flex-shrink: 0;
}

.chat-action-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 0;
  background: transparent;
  color: #111827;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  opacity: 0;
  pointer-events: none;
  transition: background-color 120ms ease, opacity 120ms ease;
}

.chat-action-btn span {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}

.chat-row:hover .chat-action-btn,
.chat-row.active .chat-action-btn,
.chat-action-btn:focus-visible {
  opacity: 1;
  pointer-events: auto;
}

.chat-action-btn:hover {
  background: #dde1e7;
}

.chat-action-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: 170px;
  border-radius: 14px;
  border: 1px solid #e5e7eb;
  background: #ffffff;
  box-shadow: 0 12px 28px rgba(17, 24, 39, 0.2);
  overflow: hidden;
  z-index: 24;
}

.menu-item {
  width: 100%;
  height: 42px;
  border: 0;
  background: #ffffff;
  text-align: left;
  padding: 0 14px;
  font-size: 14px;
  color: #111827;
  cursor: pointer;
}

.menu-item + .menu-item {
  border-top: 1px solid #eef1f4;
}

.menu-item:hover {
  background: #f3f4f6;
}

.menu-item.danger {
  color: #e03131;
}

.empty-list-hint {
  margin-top: 8px;
  color: #6b7280;
  font-size: 13px;
  padding: 0 12px;
}

@media (max-width: 980px) {
  .chat-history-panel {
    padding: 12px 10px;
  }

  .panel-head h2 {
    font-size: 30px;
  }

  .panel-search-row {
    height: 42px;
  }

  .panel-search-input {
    font-size: 16px;
  }

  .chat-row-title {
    font-size: 16px;
  }
}

@media (max-width: 768px) {
  .chat-history-panel {
    background: #ffffff;
    border-right: 0;
    padding: 16px 16px calc(16px + env(safe-area-inset-bottom, 0px));
    gap: 12px;
  }

  .panel-head h2 {
    font-size: 24px;
    line-height: 1.1;
  }

  .panel-search-row {
    height: 44px;
  }

  .panel-search-input {
    font-size: 16px;
  }

  .shortcut-btn {
    height: 40px;
    font-size: 15px;
    padding: 0 6px;
  }

  .panel-list-title {
    font-size: 13px;
  }

  .chat-list {
    padding-bottom: 4px;
  }
}
</style>
