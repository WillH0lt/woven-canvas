<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import type { EntityId } from '@woven-canvas/core'

import MenuButton from '../MenuButton.vue'
import MenuPopup from '../MenuPopup.vue'
import { useTextFormatting } from '../../../composables/useTextFormatting'

const props = defineProps<{
  entityIds: EntityId[]
}>()

const { state, commands } = useTextFormatting(() => props.entityIds)

const isOpen = ref(false)
const linkValue = ref('')
const inputRef = ref<HTMLInputElement | null>(null)
const buttonRef = ref<HTMLElement | null>(null)
const popupRef = ref<InstanceType<typeof MenuPopup> | null>(null)

function openLinkInput() {
  linkValue.value = state.linkHref ?? ''
  isOpen.value = true
  nextTick(() => {
    inputRef.value?.focus()
    inputRef.value?.select()
  })
}

function applyLink() {
  const href = linkValue.value.trim()
  if (href) {
    commands.setLink(href)
  } else {
    commands.removeLink()
  }
  isOpen.value = false
}

function removeLink() {
  commands.removeLink()
  linkValue.value = ''
  isOpen.value = false
}

function handleClickOutside(event: MouseEvent) {
  const target = event.target as Node
  if (!buttonRef.value?.contains(target) && !popupRef.value?.contains(target)) {
    isOpen.value = false
  }
}

watch(isOpen, (open) => {
  if (open) {
    document.addEventListener('click', handleClickOutside, true)
  } else {
    document.removeEventListener('click', handleClickOutside, true)
  }
})
</script>

<template>
  <div ref="buttonRef">
    <MenuButton
      v-if="state.showTextMenuButtons"
      :title="isOpen ? undefined : 'Link'"
      :class="{ 'wov-active': state.linkHref !== null }"
      @click="openLinkInput"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 640 512"
        fill="currentColor"
      >
        <path
          d="M579.8 267.7c56.5-56.5 56.5-148 0-204.5c-50-50-128.8-56.5-186.3-15.4l-1.6 1.1c-14.4 10.3-17.7 30.3-7.4 44.6s30.3 17.7 44.6 7.4l1.6-1.1c32.1-22.9 76-19.3 103.8 8.6c31.5 31.5 31.5 82.5 0 114L422.3 334.8c-31.5 31.5-82.5 31.5-114 0c-27.9-27.9-31.5-71.8-8.6-103.8l1.1-1.6c10.3-14.4 7-34.4-7.4-44.6s-34.4-7-44.6 7.4l-1.1 1.6C206.5 251.2 213 330 263 380c56.5 56.5 148 56.5 204.5 0L579.8 267.7zM60.2 244.3c-56.5 56.5-56.5 148 0 204.5c50 50 128.8 56.5 186.3 15.4l1.6-1.1c14.4-10.3 17.7-30.3 7.4-44.6s-30.3-17.7-44.6-7.4l-1.6 1.1c-32.1 22.9-76 19.3-103.8-8.6C74 372.1 74 321.1 105.5 289.5L217.7 177.2c31.5-31.5 82.5-31.5 114 0c27.9 27.9 31.5 71.8 8.6 103.8l-1.1 1.6c-10.3 14.4-7 34.4 7.4 44.6s34.4 7 44.6-7.4l1.1-1.6C433.5 260.8 427 182 377 132c-56.5-56.5-148-56.5-204.5 0L60.2 244.3z"
        />
      </svg>
    </MenuButton>
  </div>

  <MenuPopup
    ref="popupRef"
    :open="isOpen"
    :anchor="buttonRef"
    class="wov-link-input-dropdown"
    @keydown.stop
  >
    <input
      ref="inputRef"
      v-model="linkValue"
      class="wov-link-input"
      placeholder="Paste or type URL"
      @keydown.enter.prevent="applyLink"
      @keydown.esc.prevent="isOpen = false"
    />
    <button
      v-if="linkValue || state.linkHref"
      class="wov-menu-popup-button wov-link-action-button"
      title="Remove link"
      @click="removeLink"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 384 512"
        fill="currentColor"
      >
        <path
          d="M342.6 150.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L192 210.7 86.6 105.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L146.7 256 41.4 361.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L192 301.3 297.4 406.6c12.5 12.5 12.5 32.8 0 45.3s32.8 12.5 45.3 0L237.3 256 342.6 150.6z"
        />
      </svg>
    </button>
    <button
      class="wov-menu-popup-button wov-link-action-button"
      title="Apply link"
      @click="applyLink"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 448 512"
        fill="currentColor"
      >
        <path
          d="M438.6 105.4c12.5 12.5 12.5 32.8 0 45.3l-256 256c-12.5 12.5-32.8 12.5-45.3 0l-128-128c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0L160 338.7 393.4 105.4c12.5-12.5 32.8-12.5 45.3 0z"
        />
      </svg>
    </button>
  </MenuPopup>
</template>

<style>
.wov-link-input {
  width: 280px;
  height: 100%;
  padding: 0 12px;
  background: transparent;
  border: none;
  outline: none;
  color: var(--wov-gray-100);
  font-size: 14px;
}

.wov-link-input::placeholder {
  color: var(--wov-gray-400);
}
</style>
