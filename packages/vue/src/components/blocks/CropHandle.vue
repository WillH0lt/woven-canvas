<script setup lang="ts">
/**
 * Crop handle shown around an image in crop mode. Renders both tags the core
 * creates: `crop-handle` (an L-shaped bracket on a corner) and `crop-edge` (a
 * short bar in the middle of an edge).
 *
 * Uses CSS variables:
 * --wov-primary: Handle color
 * --wov-gray-100: Halo that keeps the handle readable over the image
 */
import { computed } from 'vue'
import { Camera, TransformHandle } from '@woven-canvas/core'

import type { BlockData } from '../../types'
import { useComponent } from '../../composables/useComponent'
import { useSingleton } from '../../composables/useSingleton'

/** Edges shorter than this on screen have no room for a bar between the corner brackets. */
const MIN_EDGE_LENGTH_PX = 64

const props = defineProps<BlockData>()

const handle = useComponent(props.entityId, TransformHandle)
const camera = useSingleton(Camera)

const vectorX = computed(() => handle.value?.vectorX ?? 0)
const vectorY = computed(() => handle.value?.vectorY ?? 0)

const isCorner = computed(() => vectorX.value !== 0 && vectorY.value !== 0)

// The bracket is drawn for the top-left corner and mirrored onto the others.
const cornerStyle = computed(() => ({
  transform: `scale(${-vectorX.value}, ${-vectorY.value})`,
}))

const edge = computed(() => {
  if (vectorY.value < 0) return 'top'
  if (vectorY.value > 0) return 'bottom'
  if (vectorX.value < 0) return 'left'
  return 'right'
})

// An edge handle spans the whole edge, so its long side is the edge length.
const isEdgeVisible = computed(() => {
  const length = vectorX.value === 0 ? props.block.size[0] : props.block.size[1]
  return length * camera.value.zoom >= MIN_EDGE_LENGTH_PX
})
</script>

<template>
  <div class="wov-crop-handle">
    <svg v-if="isCorner" class="wov-crop-handle-corner" viewBox="0 0 28 28" :style="cornerStyle">
      <!-- The corner of the crop is the center of the viewBox; the bracket hugs it from outside. -->
      <path class="wov-crop-handle-halo" d="M 25 12 H 12 V 25" />
      <path class="wov-crop-handle-mark" d="M 25 12 H 12 V 25" />
    </svg>
    <div v-else-if="handle && isEdgeVisible" class="wov-crop-handle-bar" :data-edge="edge" />
  </div>
</template>

<style>
.wov-crop-handle {
  position: relative;
  width: 100%;
  height: 100%;
}

.wov-block[data-hovered] > .wov-crop-handle {
  outline: none;
}

.wov-crop-handle-corner {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.wov-crop-handle-corner path {
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.wov-crop-handle-halo {
  stroke: var(--wov-gray-100);
  stroke-width: 6;
}

.wov-crop-handle-mark {
  stroke: var(--wov-primary);
  stroke-width: 4;
}

/* The edge of the crop runs through the middle of the handle; the bar sits just outside it. */
.wov-crop-handle-bar {
  --wov-crop-bar-length: calc(24px / var(--wov-zoom));
  --wov-crop-bar-thickness: calc(4px / var(--wov-zoom));

  position: absolute;
  border-radius: calc(2px / var(--wov-zoom));
  background-color: var(--wov-primary);
  box-shadow: 0 0 0 calc(1px / var(--wov-zoom)) var(--wov-gray-100);
}

.wov-crop-handle-bar[data-edge="top"],
.wov-crop-handle-bar[data-edge="bottom"] {
  left: calc(50% - var(--wov-crop-bar-length) / 2);
  width: var(--wov-crop-bar-length);
  height: var(--wov-crop-bar-thickness);
}

.wov-crop-handle-bar[data-edge="left"],
.wov-crop-handle-bar[data-edge="right"] {
  top: calc(50% - var(--wov-crop-bar-length) / 2);
  width: var(--wov-crop-bar-thickness);
  height: var(--wov-crop-bar-length);
}

.wov-crop-handle-bar[data-edge="top"] {
  top: calc(50% - var(--wov-crop-bar-thickness));
}

.wov-crop-handle-bar[data-edge="bottom"] {
  top: 50%;
}

.wov-crop-handle-bar[data-edge="left"] {
  left: calc(50% - var(--wov-crop-bar-thickness));
}

.wov-crop-handle-bar[data-edge="right"] {
  left: 50%;
}
</style>
