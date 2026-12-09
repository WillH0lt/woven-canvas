<script setup lang="ts">
import { computed, inject, onUnmounted, ref, type Ref, watch } from 'vue'
import {
  Block,
  EndCrop,
  type EntityId,
  getCropScale,
  Image,
  setCropScale,
  ToggleCrop,
  TransformBoxState,
  TransformBoxStateSingleton,
} from '@woven-canvas/core'

import MenuButton from './MenuButton.vue'
import MenuPopup from './MenuPopup.vue'
import { useComponents } from '../../composables/useComponents'
import { useEditorContext } from '../../composables/useEditorContext'
import { useSingleton } from '../../composables/useSingleton'

/** How far the scale slider goes, unless the crop is already tighter than that. */
const MAX_SCALE = 3

const props = defineProps<{
  entityIds: EntityId[]
}>()

const { getEditor, nextEditorTick } = useEditorContext()
const containerRef = inject<Ref<HTMLElement | null> | null>('containerRef', null)

const transformBoxState = useSingleton(TransformBoxStateSingleton)
const blocks = useComponents(() => props.entityIds, Block)
const images = useComponents(() => props.entityIds, Image)

// Cropping works on one block at a time, and only on blocks whose def opts in.
// Tape carries an Image too, but its image is a repeating texture.
const cropEntityId = computed(() => {
  if (props.entityIds.length !== 1) return null
  const entityId = props.entityIds[0]
  const block = blocks.value.get(entityId)
  if (!block || !images.value.get(entityId)) return null
  return getEditor()?.blockDefs[block.tag]?.canCrop ? entityId : null
})

const isCropping = computed(
  () => cropEntityId.value !== null && transformBoxState.value.state === TransformBoxState.Cropping,
)

// The crop controls pop up above the button for as long as crop mode lasts
const buttonRef = ref<InstanceType<typeof MenuButton> | null>(null)
const buttonElement = computed<HTMLElement | null>(() => buttonRef.value?.$el ?? null)

function toggleCrop() {
  nextEditorTick((ctx) => {
    ToggleCrop.spawn(ctx)
  })
}

function endCrop() {
  nextEditorTick((ctx) => {
    EndCrop.spawn(ctx)
  })
}

// How much the image is magnified inside the crop, from 1 up
const scale = computed(() => {
  const image = cropEntityId.value === null ? null : images.value.get(cropEntityId.value)
  return image ? getCropScale(image.crop) : 1
})

// The handles can crop tighter than the slider goes, so the slider's range
// grows to take that in. It doesn't shrink again while cropping: a range that
// followed the thumb back down would keep the thumb pinned to its end.
const maxScale = ref(MAX_SCALE)
watch(
  [isCropping, scale],
  ([cropping, value]) => {
    maxScale.value = cropping ? Math.max(maxScale.value, value) : MAX_SCALE
  },
  { immediate: true },
)

// The slider runs from 0 to 1 and is logarithmic, so the image grows by the
// same proportion for every step along it.
function toPosition(value: number): number {
  return Math.min(1, Math.max(0, Math.log(value) / Math.log(maxScale.value)))
}

function toScale(position: number): number {
  return maxScale.value ** position
}

// While the thumb is being dragged the slider keeps its own position. The
// crop it writes comes back a frame or two later, and following that would
// tug the thumb back from under the pointer.
const sliderPosition = ref(0)
const isSliding = ref(false)
watch(
  [scale, maxScale, isSliding],
  () => {
    if (!isSliding.value) sliderPosition.value = toPosition(scale.value)
  },
  { immediate: true },
)

function handleScaleInput(event: Event) {
  const entityId = cropEntityId.value
  if (entityId === null) return

  const position = Number((event.target as HTMLInputElement).value)
  sliderPosition.value = position

  const nextScale = toScale(position)
  nextEditorTick((ctx) => {
    setCropScale(ctx, entityId, nextScale)
  })
}

function startSliding() {
  isSliding.value = true
  // The pointer is usually released away from the slider
  window.addEventListener('pointerup', stopSliding)
  window.addEventListener('pointercancel', stopSliding)
}

function stopSliding() {
  isSliding.value = false
  window.removeEventListener('pointerup', stopSliding)
  window.removeEventListener('pointercancel', stopSliding)

  // Dragging the thumb focused the slider. Hand the keyboard back to the
  // canvas so its shortcuts keep working.
  containerRef?.value?.focus({ preventScroll: true })
}

onUnmounted(() => {
  window.removeEventListener('pointerup', stopSliding)
  window.removeEventListener('pointercancel', stopSliding)
})

function handleSliderKeydown(event: KeyboardEvent) {
  // The canvas leaves key presses in form controls alone, so while the slider
  // has focus the keys that finish a crop have to be handled here.
  if (event.key !== 'Enter' && event.key !== 'Escape') return

  event.preventDefault()
  endCrop()
  containerRef?.value?.focus({ preventScroll: true })
}
</script>

<template>
  <template v-if="cropEntityId !== null">
    <!-- Clicks leave keyboard focus on the canvas: a focused button would take
         the Enter that finishes cropping as a click of its own. The popup opens
         where the tooltip would be, so the button has no tooltip while it's up. -->
    <MenuButton
      ref="buttonRef"
      :title="isCropping ? undefined : 'Crop'"
      :class="{ 'wov-active': isCropping }"
      @mousedown.prevent
      @click="toggleCrop"
    >
      <!-- Lucide's crop -->
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M6 2v14a2 2 0 0 0 2 2h14" />
        <path d="M18 22V8a2 2 0 0 0-2-2H2" />
      </svg>
    </MenuButton>

    <MenuPopup :open="isCropping" :anchor="buttonElement" class="wov-crop-popup">
      <input
        class="wov-crop-scale-slider"
        type="range"
        min="0"
        max="1"
        step="0.005"
        :value="sliderPosition"
        title="Scale"
        aria-label="Scale"
        :aria-valuetext="`${Math.round(scale * 100)}%`"
        @input="handleScaleInput"
        @pointerdown="startSliding"
        @keydown="handleSliderKeydown"
      />
      <button class="wov-menu-popup-button" title="Done" @mousedown.prevent @click="endCrop">
        <!-- Lucide's check -->
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </button>
    </MenuPopup>
  </template>
</template>

<style>
/* Stroked icons read smaller than the link popup's filled ones at the same size */
.wov-crop-popup .wov-menu-popup-button svg {
  width: 16px;
  height: 16px;
}

/* As tall as the popup, so the track is easy to hit; the visible track is the 4px line */
.wov-crop-scale-slider {
  width: 120px;
  height: 100%;
  margin: 0 4px 0 14px;
  padding: 0;
  -webkit-appearance: none;
  appearance: none;
  background: transparent;
  outline: none;
  cursor: pointer;
}

.wov-crop-scale-slider::-webkit-slider-runnable-track {
  height: 4px;
  background: var(--wov-gray-500);
  border-radius: 2px;
}

.wov-crop-scale-slider::-moz-range-track {
  height: 4px;
  background: var(--wov-gray-500);
  border-radius: 2px;
}

.wov-crop-scale-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  /* Centre the thumb on the track */
  margin-top: -5px;
  background: white;
  border-radius: 50%;
  cursor: pointer;
}

.wov-crop-scale-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  background: white;
  border-radius: 50%;
  cursor: pointer;
  border: none;
}

.wov-crop-scale-slider:focus-visible::-webkit-slider-thumb {
  box-shadow: 0 0 0 2px var(--wov-primary);
}

.wov-crop-scale-slider:focus-visible::-moz-range-thumb {
  box-shadow: 0 0 0 2px var(--wov-primary);
}
</style>
