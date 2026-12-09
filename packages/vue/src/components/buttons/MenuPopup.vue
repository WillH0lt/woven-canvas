<script setup lang="ts">
/**
 * A small bar that pops up beside a floating menu button to hold that
 * button's follow-up controls: the URL field for a link, the actions for crop
 * mode.
 *
 * Unlike `MenuDropdown` it has no trigger of its own. The parent decides when
 * it is open and which element it is anchored to, so it can stay up for as
 * long as a mode lasts instead of closing on the next click.
 *
 * Inside a floating menu it renders into the menu's own element, so it moves
 * and fades in as part of the menu. Anywhere else it renders into the canvas
 * container and follows its anchor.
 *
 * Give buttons inside it the `wov-menu-popup-button` class.
 */
import { computed, inject, ref, type Ref } from 'vue'
import { useFloating, offset, flip, shift, autoUpdate } from '@floating-ui/vue'

import { FLOATING_MENU_KEY } from '../../injection'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    /** Whether the popup is shown */
    open: boolean
    /** Element the popup is positioned against, usually the menu button */
    anchor: HTMLElement | null
    /** Placement of the popup relative to the anchor */
    placement?: 'top' | 'bottom' | 'left' | 'right'
    /** Offset from the anchor in pixels */
    offsetPx?: number
  }>(),
  {
    placement: 'top',
    offsetPx: 8,
  },
)

const floatingMenu = inject(FLOATING_MENU_KEY, null)
const containerRef = inject<Ref<HTMLElement | null> | null>('containerRef', null)

// A floating menu is remounted, faded and slid into place every time it
// reappears, e.g. after each drag. A popup rendered inside it is carried
// along; one rendered beside it would be placed from wherever the menu was a
// moment ago and then have to catch up. Without a menu, use the canvas.
const target = computed(() =>
  floatingMenu?.popupContainer ? floatingMenu.popupContainer.value : (containerRef?.value ?? null),
)

const anchorRef = computed(() => props.anchor)
const popupRef = ref<HTMLElement | null>(null)

const { floatingStyles } = useFloating(anchorRef, popupRef, {
  placement: props.placement,
  middleware: [offset(props.offsetPx), flip(), shift({ padding: 8 })],
  // An anchor in a floating menu moves with the menu's transform, which fires
  // no scroll or resize. Check it every frame: that keeps a popup outside a
  // menu on its anchor, and one inside a menu flipped to the side with room.
  whileElementsMounted: (anchorEl, popupEl, update) => autoUpdate(anchorEl, popupEl, update, { animationFrame: true }),
})

defineExpose({
  /** Whether a node is inside the popup, for click-outside checks. */
  contains: (node: Node | null): boolean => node !== null && (popupRef.value?.contains(node) ?? false),
})
</script>

<template>
  <Teleport v-if="target" :to="target">
    <div v-if="open" ref="popupRef" class="wov-menu-popup" :style="floatingStyles" v-bind="$attrs">
      <slot />
    </div>
  </Teleport>
</template>

<style>
.wov-menu-popup {
  position: absolute;
  z-index: var(--wov-z-dropdown);
  pointer-events: auto;
  display: flex;
  align-items: center;
  height: 40px;
  color: var(--wov-gray-100);
  background-color: var(--wov-gray-700);
  border-radius: var(--wov-menu-border-radius);
  box-shadow:
    0px 0px 0.5px rgba(0, 0, 0, 0.18),
    0px 3px 8px rgba(0, 0, 0, 0.1),
    0px 1px 3px rgba(0, 0, 0, 0.1);
  overflow: hidden;
}

.wov-menu-popup-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 100%;
  border: none;
  background: transparent;
  color: var(--wov-gray-100);
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.wov-menu-popup-button:hover:not(:disabled) {
  background-color: var(--wov-gray-600);
}

.wov-menu-popup-button:disabled {
  opacity: 0.4;
  cursor: default;
}

.wov-menu-popup-button svg {
  width: 14px;
  height: 14px;
}
</style>
