<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import ChatHistoryPanel from './ChatHistoryPanel.vue'
import { readChatWorkspace, writeChatWorkspace } from '../../services/chatStateStorage'
import {
  createChatSession,
  deleteChatSession,
  getActiveChat,
  renameChatSession,
  selectChatSession,
  setSearchQuery
} from '../../services/chatSessionService'

const props = defineProps({
  open: { type: Boolean, default: false }
})

const emit = defineEmits([
  'close',
  'enter-chat'
])

const workspace = ref(readChatWorkspace())
const renameModalOpen = ref(false)
const renameTargetChatId = ref('')
const renameValue = ref('')
const deleteConfirmOpen = ref(false)
const deleteTargetChatId = ref('')
const renameInputEl = ref(null)

const chats = computed(() => (Array.isArray(workspace.value?.chats) ? workspace.value.chats : []))
const activeChat = computed(() => getActiveChat(workspace.value))
const activeChatId = computed(() => String(activeChat.value?.id || '').trim())
const historySearchQuery = computed(() => String(workspace.value?.searchQuery || ''))

const normalizeInputText = (value, maxLength = 120) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, Math.max(1, Math.trunc(Number(maxLength) || 120)))

const syncWorkspace = () => {
  workspace.value = readChatWorkspace()
}

const persistWorkspace = () => {
  writeChatWorkspace(workspace.value)
  syncWorkspace()
}

const closeRenameModal = () => {
  renameModalOpen.value = false
  renameTargetChatId.value = ''
  renameValue.value = ''
}

const openRenameModal = (chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return
  const chat = chats.value.find((item) => item.id === normalizedChatId)
  if (!chat) return

  renameTargetChatId.value = normalizedChatId
  renameValue.value = String(chat.title || 'Untitled')
  renameModalOpen.value = true
  nextTick(() => {
    renameInputEl.value?.focus?.()
    renameInputEl.value?.select?.()
  })
}

const submitRenameChat = () => {
  const normalizedChatId = String(renameTargetChatId.value || '').trim()
  const normalizedTitle = normalizeInputText(renameValue.value, 120)
  if (!normalizedChatId || !normalizedTitle) return

  workspace.value = renameChatSession(workspace.value, normalizedChatId, normalizedTitle)
  persistWorkspace()
  closeRenameModal()
}

const closeDeleteConfirm = () => {
  deleteConfirmOpen.value = false
  deleteTargetChatId.value = ''
}

const openDeleteConfirm = (chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return
  deleteTargetChatId.value = normalizedChatId
  deleteConfirmOpen.value = true
}

const confirmDeleteChat = () => {
  const normalizedChatId = String(deleteTargetChatId.value || '').trim()
  if (!normalizedChatId) return
  workspace.value = deleteChatSession(workspace.value, normalizedChatId)
  persistWorkspace()
  closeDeleteConfirm()
}

const updateHistorySearchQuery = (value) => {
  workspace.value = setSearchQuery(workspace.value, value)
  persistWorkspace()
}

const createNewChat = () => {
  const created = createChatSession(workspace.value, {
    title: 'Untitled',
    activate: true
  })
  workspace.value = created.workspace
  workspace.value = setSearchQuery(workspace.value, '')
  persistWorkspace()
  emit('enter-chat', String(created?.chat?.id || '').trim())
}

const selectChat = (chatId) => {
  const normalizedChatId = String(chatId || '').trim()
  if (!normalizedChatId) return
  workspace.value = selectChatSession(workspace.value, normalizedChatId)
  persistWorkspace()
  emit('enter-chat', normalizedChatId)
}

const closeOverlay = () => {
  emit('close')
}

const handleEscapeKey = (event) => {
  if (!props.open || event.key !== 'Escape') return
  event.preventDefault()

  if (renameModalOpen.value) {
    closeRenameModal()
    return
  }

  if (deleteConfirmOpen.value) {
    closeDeleteConfirm()
    return
  }

  closeOverlay()
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      syncWorkspace()
      window.addEventListener('keydown', handleEscapeKey)
      return
    }
    window.removeEventListener('keydown', handleEscapeKey)
    closeRenameModal()
    closeDeleteConfirm()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleEscapeKey)
})
</script>

<template>
  <transition name="chat-picker-fade">
    <div v-if="props.open" class="chat-picker-overlay">
      <button type="button" class="chat-picker-backdrop" aria-label="Close chats panel" @click="closeOverlay"></button>

      <aside class="chat-picker-drawer" @click.stop>
        <button type="button" class="chat-picker-close-btn" aria-label="Close chats panel" @click="closeOverlay">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6 18 18"></path>
            <path d="M18 6 6 18"></path>
          </svg>
        </button>

        <ChatHistoryPanel
          :search-query="historySearchQuery"
          :chats="chats"
          :active-chat-id="activeChatId"
          @update:search-query="updateHistorySearchQuery"
          @select-chat="selectChat"
          @new-chat="createNewChat"
          @request-rename="openRenameModal"
          @request-delete="openDeleteConfirm"
        />
      </aside>

      <transition name="chat-picker-modal-fade">
        <div v-if="renameModalOpen" class="picker-modal-overlay" @click.self="closeRenameModal">
          <section class="picker-modal-card" role="dialog" aria-modal="true" aria-label="Rename chat">
            <h3>Rename chat</h3>
            <input
              ref="renameInputEl"
              v-model="renameValue"
              type="text"
              class="picker-rename-input"
              maxlength="120"
              placeholder="Chat title"
              @keydown.enter.prevent="submitRenameChat"
            />
            <div class="picker-modal-actions">
              <button type="button" class="picker-btn subtle" @click="closeRenameModal">Cancel</button>
              <button type="button" class="picker-btn primary" @click="submitRenameChat">Save</button>
            </div>
          </section>
        </div>
      </transition>

      <transition name="chat-picker-modal-fade">
        <div v-if="deleteConfirmOpen" class="picker-modal-overlay" @click.self="closeDeleteConfirm">
          <section class="picker-modal-card" role="dialog" aria-modal="true" aria-label="Delete chat">
            <h3>Delete chat</h3>
            <p class="picker-modal-copy">This chat will be removed permanently from local history.</p>
            <div class="picker-modal-actions">
              <button type="button" class="picker-btn subtle" @click="closeDeleteConfirm">Cancel</button>
              <button type="button" class="picker-btn danger" @click="confirmDeleteChat">Delete</button>
            </div>
          </section>
        </div>
      </transition>
    </div>
  </transition>
</template>

<style scoped>
.chat-picker-overlay {
  --picker-left-offset: 72px;
  position: fixed;
  inset: 0;
  z-index: 300;
  pointer-events: none;
}

.chat-picker-backdrop {
  position: fixed;
  inset: 0 0 0 var(--picker-left-offset);
  border: 0;
  padding: 0;
  margin: 0;
  background: rgba(15, 23, 42, 0.08);
  pointer-events: auto;
  cursor: default;
}

.chat-picker-drawer {
  position: fixed;
  left: var(--picker-left-offset);
  top: 0;
  bottom: 0;
  width: min(460px, calc(100vw - var(--picker-left-offset)));
  max-width: 100%;
  height: 100%;
  pointer-events: auto;
  box-shadow: 18px 0 34px rgba(15, 23, 42, 0.24);
  border-radius: 0 24px 24px 0;
  overflow: hidden;
  transform: translateX(0);
  transition: transform 220ms ease;
}

.chat-picker-close-btn {
  display: none;
  position: absolute;
  top: 14px;
  right: 14px;
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 999px;
  padding: 0;
  background: #ffffff;
  color: #111827;
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.16);
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 2;
}

.chat-picker-close-btn svg {
  width: 18px;
  height: 18px;
  stroke: currentColor;
  stroke-width: 2.2;
  fill: none;
  stroke-linecap: round;
}

.chat-picker-fade-enter-active,
.chat-picker-fade-leave-active {
  transition: opacity 180ms ease;
}

.chat-picker-fade-enter-from,
.chat-picker-fade-leave-to {
  opacity: 0;
}

.chat-picker-fade-enter-from .chat-picker-drawer,
.chat-picker-fade-leave-to .chat-picker-drawer {
  transform: translateX(-24px);
}

.picker-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 320;
  background: rgba(15, 23, 42, 0.36);
  display: grid;
  place-items: center;
  padding: 14px;
  pointer-events: auto;
}

.picker-modal-card {
  width: min(420px, calc(100vw - 28px));
  border-radius: 14px;
  background: #ffffff;
  box-shadow: 0 22px 48px rgba(15, 23, 42, 0.26);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.picker-modal-card h3 {
  margin: 0;
  font-size: 22px;
  color: #111827;
}

.picker-modal-copy {
  margin: 0;
  font-size: 14px;
  color: #374151;
}

.picker-rename-input {
  height: 44px;
  border: 1px solid #d1d5db;
  border-radius: 10px;
  font-size: 16px;
  color: #111827;
  padding: 0 12px;
}

.picker-rename-input:focus {
  outline: 2px solid #bfdbfe;
  border-color: #93c5fd;
}

.picker-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.picker-btn {
  height: 38px;
  border-radius: 999px;
  border: 0;
  font-size: 14px;
  font-weight: 600;
  padding: 0 14px;
  cursor: pointer;
}

.picker-btn.subtle {
  background: #e5e7eb;
  color: #111827;
}

.picker-btn.primary {
  background: #111827;
  color: #ffffff;
}

.picker-btn.danger {
  background: #e03131;
  color: #ffffff;
}

.chat-picker-modal-fade-enter-active,
.chat-picker-modal-fade-leave-active {
  transition: opacity 150ms ease;
}

.chat-picker-modal-fade-enter-from,
.chat-picker-modal-fade-leave-to {
  opacity: 0;
}

@media (max-width: 1200px) {
  .chat-picker-overlay {
    --picker-left-offset: 64px;
  }
}

@media (max-width: 980px) {
  .chat-picker-overlay {
    --picker-left-offset: 58px;
  }
}

@media (max-width: 768px) {
  .chat-picker-overlay {
    --picker-left-offset: 0px;
  }

  .chat-picker-backdrop {
    inset: 0;
    background: rgba(15, 23, 42, 0.28);
  }

  .chat-picker-drawer {
    left: 0;
    right: 0;
    top: auto;
    bottom: 0;
    width: 100%;
    max-width: none;
    height: min(78vh, calc(100dvh - 24px));
    border-radius: 24px 24px 0 0;
    box-shadow: 0 -18px 42px rgba(15, 23, 42, 0.22);
    transform: translateY(0);
  }

  .chat-picker-close-btn {
    display: inline-flex;
  }

  .chat-picker-drawer :deep(.chat-history-panel) {
    padding-top: 62px;
  }

  .chat-picker-fade-enter-from .chat-picker-drawer,
  .chat-picker-fade-leave-to .chat-picker-drawer {
    transform: translateY(24px);
  }
}
</style>
