import { defineCanvasComponent } from '@woven-ecs/canvas-store'
import { field } from '@woven-ecs/core'

/**
 * Image component - stores image-specific metadata.
 *
 * Used alongside the Asset component for image blocks.
 * The actual image binary is managed by AssetManager, not stored in ECS.
 */
export const Image = defineCanvasComponent(
  { name: 'image', sync: 'document' },
  {
    /** Image width in pixels */
    width: field.uint16().default(0),
    /** Image height in pixels */
    height: field.uint16().default(0),
    /** Alt text for accessibility */
    alt: field.string().max(256).default(''),
    /**
     * Visible region of the image as `[left, top, right, bottom]`, each a
     * fraction (0-1) of the full image. `[0, 0, 1, 1]` shows the whole image.
     *
     * The block's size is the size of this region, so the full image spans
     * `size / (right - left)` by `size / (bottom - top)`. The rect is in the
     * image's own pixels, before `Block.flip` mirrors it.
     */
    crop: field.tuple(field.float64(), 4).default([0, 0, 1, 1]),
  },
)
