import { defineCanvasComponent } from '@woven-ecs/canvas-store'
import { field } from '@woven-ecs/core'

/**
 * DragStart component - stores the initial transform state when a drag begins.
 *
 * Used to calculate deltas during drag operations and to restore
 * original position on cancel.
 */
export const DragStart = defineCanvasComponent(
  { name: 'dragStart' },
  {
    /** Initial position as [left, top] */
    position: field.tuple(field.float64(), 2).default([0, 0]),
    /** Initial size as [width, height] */
    size: field.tuple(field.float64(), 2).default([0, 0]),
    /** Initial rotation in radians */
    rotateZ: field.float64().default(0),
    /** Initial flip state as [flipX, flipY] */
    flip: field.tuple(field.boolean(), 2).default([false, false]),
    /** Initial font size */
    fontSize: field.float64().default(16),
    /** Initial image crop as [left, top, right, bottom] */
    crop: field.tuple(field.float64(), 4).default([0, 0, 1, 1]),
  },
)
