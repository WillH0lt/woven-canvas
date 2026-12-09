import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addComponent, Block, Editor, type EditorPlugin, Image } from '../../src'
import {
  type CropGeometry,
  type CropResult,
  canCropBlock,
  cropByHandle,
  getCropScale,
  isFullCrop,
  MIN_CROP_SIZE,
  panCrop,
  resetCrop,
  scaleCrop,
  setCropScale,
  uncrop,
} from '../../src/helpers'
import { createBlock } from '../testUtils'

/** A 200x100 image at [100, 100], uncropped unless overridden. */
function geometry(overrides: Partial<CropGeometry> = {}): CropGeometry {
  return {
    position: [100, 100],
    size: [200, 100],
    rotateZ: 0,
    flip: [false, false],
    crop: [0, 0, 1, 1],
    ...overrides,
  }
}

function expectResult(result: CropResult, expected: CropResult): void {
  for (const key of ['position', 'size', 'crop'] as const) {
    expect(result[key].length).toBe(expected[key].length)
    for (let i = 0; i < expected[key].length; i++) {
      expect(result[key][i], `${key}[${i}]`).toBeCloseTo(expected[key][i], 9)
    }
  }
}

function expectCrop(crop: number[], expected: number[]): void {
  expect(crop.length).toBe(expected.length)
  for (let i = 0; i < expected.length; i++) {
    expect(crop[i], `crop[${i}]`).toBeCloseTo(expected[i], 9)
  }
}

describe('crop helpers', () => {
  describe('isFullCrop', () => {
    it('should be true only when the whole image is visible', () => {
      expect(isFullCrop([0, 0, 1, 1])).toBe(true)
      expect(isFullCrop([0.1, 0, 1, 1])).toBe(false)
      expect(isFullCrop([0, 0, 1, 0.9])).toBe(false)
    })
  })

  describe('cropByHandle', () => {
    it('should crop from an edge without moving the opposite side', () => {
      const result = cropByHandle(geometry(), [1, 0], [250, 150])

      expectResult(result, { position: [100, 100], size: [150, 100], crop: [0, 0, 0.75, 1] })
    })

    it('should ignore movement along the edge being dragged', () => {
      const result = cropByHandle(geometry(), [1, 0], [250, 900])

      expectResult(result, { position: [100, 100], size: [150, 100], crop: [0, 0, 0.75, 1] })
    })

    it('should move the block when cropping from the top-left corner', () => {
      const result = cropByHandle(geometry(), [-1, -1], [150, 125])

      expectResult(result, { position: [150, 125], size: [150, 75], crop: [0.25, 0.25, 1, 1] })
    })

    it('should not grow past the edge of the image', () => {
      const result = cropByHandle(geometry(), [1, 1], [900, 900])

      expectResult(result, { position: [100, 100], size: [200, 100], crop: [0, 0, 1, 1] })
    })

    it('should grow a cropped block back out to the edge of the image', () => {
      // The middle half of the image, so the full image spans x 100..300
      const start = geometry({ position: [150, 100], size: [100, 100], crop: [0.25, 0, 0.75, 1] })

      const result = cropByHandle(start, [1, 0], [900, 150])

      expectResult(result, { position: [150, 100], size: [150, 100], crop: [0.25, 0, 1, 1] })
    })

    it('should stop at the minimum size', () => {
      const result = cropByHandle(geometry(), [1, 0], [-500, 150])

      expectResult(result, {
        position: [100, 100],
        size: [MIN_CROP_SIZE, 100],
        crop: [0, 0, MIN_CROP_SIZE / 200, 1],
      })
    })

    it('should respect a custom minimum size', () => {
      const result = cropByHandle(geometry(), [-1, 0], [900, 150], { minSize: 50 })

      expectResult(result, { position: [250, 100], size: [50, 100], crop: [0.75, 0, 1, 1] })
    })

    it('should follow the handle in the rotated frame of the block', () => {
      // Rotated a quarter turn around its center [200, 150], the block's right
      // edge faces down and sits at y = 250.
      const start = geometry({ rotateZ: Math.PI / 2 })

      const result = cropByHandle(start, [1, 0], [200, 200])

      // 50 comes off the right edge, and the block's center follows by half that
      expectResult(result, { position: [125, 75], size: [150, 100], crop: [0, 0, 0.75, 1] })
    })

    it('should crop the mirrored side of a flipped image', () => {
      // Flipped horizontally, the right side of the block shows the left side of the image
      const start = geometry({ flip: [true, false] })

      const result = cropByHandle(start, [1, 0], [250, 150])

      expectResult(result, { position: [100, 100], size: [150, 100], crop: [0.25, 0, 1, 1] })
    })

    it('should treat an unusable crop as the full image', () => {
      const start = geometry({ crop: [0.5, 0.5, 0.5, 0.5] })

      const result = cropByHandle(start, [1, 0], [250, 150])

      expectResult(result, { position: [100, 100], size: [150, 100], crop: [0, 0, 0.75, 1] })
    })

    describe('with a locked aspect ratio', () => {
      it('should keep the ratio when dragging a corner', () => {
        const result = cropByHandle(geometry(), [1, 1], [250, 190], { lockAspectRatio: true })

        // The pointer asks for 150x90; the box keeps 2:1 around the larger of the two
        expectResult(result, { position: [100, 100], size: [180, 90], crop: [0, 0, 0.9, 0.9] })
      })

      it('should anchor the corner opposite the handle', () => {
        const result = cropByHandle(geometry(), [-1, -1], [200, 150], { lockAspectRatio: true })

        expectResult(result, { position: [200, 150], size: [100, 50], crop: [0.5, 0.5, 1, 1] })
      })

      it('should shrink the other axis around its center when dragging an edge', () => {
        const result = cropByHandle(geometry(), [1, 0], [200, 150], { lockAspectRatio: true })

        expectResult(result, { position: [100, 125], size: [100, 50], crop: [0, 0.25, 0.5, 0.75] })
      })

      it('should stay inside the image', () => {
        // The right half of the image: growing the bottom edge wants more width than there is
        const start = geometry({ position: [200, 100], size: [100, 50], crop: [0.5, 0, 1, 0.5] })

        const result = cropByHandle(start, [0, 1], [250, 900], { lockAspectRatio: true })

        const ratio = result.size[0] / result.size[1]
        expect(ratio).toBeCloseTo(2, 9)
        expect(result.crop[2]).toBeLessThanOrEqual(1)
        expect(result.crop[3]).toBeLessThanOrEqual(1)
        expect(result.crop[0]).toBeGreaterThanOrEqual(0)
      })
    })
  })

  describe('panCrop', () => {
    // The middle of the image: a 100x50 window onto a 200x100 image
    const cropped = (overrides: Partial<CropGeometry> = {}) =>
      geometry({ position: [150, 125], size: [100, 50], crop: [0.25, 0.25, 0.75, 0.75], ...overrides })

    it('should slide the image with the drag', () => {
      // Dragging the image right reveals more of its left side
      expectCrop(panCrop(cropped(), [20, 0]), [0.15, 0.25, 0.65, 0.75])
      expectCrop(panCrop(cropped(), [0, -10]), [0.25, 0.35, 0.75, 0.85])
    })

    it('should keep the size of the crop', () => {
      const crop = panCrop(cropped(), [13, -7])

      expect(crop[2] - crop[0]).toBeCloseTo(0.5, 9)
      expect(crop[3] - crop[1]).toBeCloseTo(0.5, 9)
    })

    it('should stop when the image reaches the edge of the block', () => {
      expectCrop(panCrop(cropped(), [500, 500]), [0, 0, 0.5, 0.5])
      expectCrop(panCrop(cropped(), [-500, -500]), [0.5, 0.5, 1, 1])
    })

    it('should not move an uncropped image', () => {
      expectCrop(panCrop(geometry(), [40, -40]), [0, 0, 1, 1])
    })

    it('should pan along the rotated axes of the block', () => {
      // A quarter turn: dragging down moves the image along its own x axis
      expectCrop(panCrop(cropped({ rotateZ: Math.PI / 2 }), [0, 20]), [0.15, 0.25, 0.65, 0.75])
    })

    it('should pan a flipped image the way it appears on screen', () => {
      // Mirrored, dragging right reveals more of the image's right side
      expectCrop(panCrop(cropped({ flip: [true, false] }), [20, 0]), [0.35, 0.25, 0.85, 0.75])
    })
  })

  describe('getCropScale', () => {
    it('should be 1 for the whole image', () => {
      expect(getCropScale([0, 0, 1, 1])).toBe(1)
    })

    it('should be 1 while the crop spans the image on one axis', () => {
      expect(getCropScale([0, 0.25, 1, 0.75])).toBe(1)
      expect(getCropScale([0.1, 0, 0.6, 1])).toBe(1)
    })

    it('should grow as the crop shows less of the image', () => {
      expect(getCropScale([0.25, 0.25, 0.75, 0.75])).toBeCloseTo(2)
      expect(getCropScale([0.5, 0.2, 0.75, 0.3])).toBeCloseTo(4)
    })
  })

  describe('scaleCrop', () => {
    it('should scale the image up around the middle of the crop', () => {
      expectCrop(scaleCrop([0, 0, 1, 1], 2), [0.25, 0.25, 0.75, 0.75])
      expectCrop(scaleCrop([0.5, 0, 1, 0.5], 4), [0.625, 0.125, 0.875, 0.375])
    })

    it('should keep the shape of the crop', () => {
      expectCrop(scaleCrop([0, 0.25, 1, 0.75], 2), [0.25, 0.375, 0.75, 0.625])
    })

    it('should scale to the value getCropScale reports', () => {
      expect(getCropScale(scaleCrop([0.1, 0.2, 0.7, 0.5], 3))).toBeCloseTo(3)
    })

    it('should slide back inside the image when scaling down', () => {
      // Scaled down around its middle this crop would hang over the right and top edges
      expectCrop(scaleCrop([0.6, 0, 1, 0.4], 1.25), [0.2, 0, 1, 0.8])
      expectCrop(scaleCrop([0.5, 0.5, 1, 1], 1), [0, 0, 1, 1])
    })

    it('should not scale the image down past filling the crop', () => {
      expectCrop(scaleCrop([0.25, 0.25, 0.75, 0.75], 0.5), [0, 0, 1, 1])
      expectCrop(scaleCrop([0.25, 0.4, 0.75, 0.6], 0), [0, 0.3, 1, 0.7])
    })

    it('should ignore a scale that is not a number', () => {
      expectCrop(scaleCrop([0.25, 0.25, 0.75, 0.75], Number.NaN), [0.25, 0.25, 0.75, 0.75])
      expectCrop(scaleCrop([0.25, 0.25, 0.75, 0.75], Number.POSITIVE_INFINITY), [0.25, 0.25, 0.75, 0.75])
    })
  })

  describe('uncrop', () => {
    it('should grow the block back out to the full image', () => {
      const start = geometry({ position: [200, 100], size: [100, 100], crop: [0.5, 0, 1, 1] })

      expectResult(uncrop(start), { position: [100, 100], size: [200, 100], crop: [0, 0, 1, 1] })
    })

    it('should keep the image in place when the block is rotated', () => {
      const start = geometry({ position: [200, 100], size: [100, 100], crop: [0.5, 0, 1, 1], rotateZ: Math.PI / 2 })

      // The hidden half lies "left" of the block, which a quarter turn points up
      expectResult(uncrop(start), { position: [150, 50], size: [200, 100], crop: [0, 0, 1, 1] })
    })

    it('should undo a crop made with a handle', () => {
      const start = geometry({ rotateZ: 0.6, flip: [true, false] })
      const cropped = cropByHandle(start, [-1, 1], [170, 140])

      const result = uncrop({ ...start, ...cropped })

      expectResult(result, { position: start.position, size: start.size, crop: [0, 0, 1, 1] })
    })
  })

  describe('with an editor', () => {
    // A block that carries an Image but doesn't opt into cropping, like tape
    const texturePlugin: EditorPlugin = {
      name: 'test-texture',
      blockDefs: [{ tag: 'texture', components: [Image] }],
    }

    let editor: Editor
    let domElement: HTMLDivElement

    beforeEach(async () => {
      domElement = document.createElement('div')
      document.body.appendChild(domElement)

      editor = new Editor(domElement, { plugins: [texturePlugin] })
      await editor.initialize()
    })

    afterEach(async () => {
      if (editor) {
        await editor.dispose()
      }
      if (domElement?.parentNode) {
        domElement.parentNode.removeChild(domElement)
      }
    })

    it('should only allow cropping blocks whose def opts in and that have an image', async () => {
      let image: boolean | undefined
      let texture: boolean | undefined
      let text: boolean | undefined
      let imageless: boolean | undefined

      editor.nextTick((ctx) => {
        const imageId = createBlock(ctx, { tag: 'image' })
        addComponent(ctx, imageId, Image, {})

        const textureId = createBlock(ctx, { tag: 'texture' })
        addComponent(ctx, textureId, Image, {})

        image = canCropBlock(ctx, imageId)
        texture = canCropBlock(ctx, textureId)
        text = canCropBlock(ctx, createBlock(ctx, { tag: 'text' }))
        imageless = canCropBlock(ctx, createBlock(ctx, { tag: 'image' }))
      })

      await editor.tick()

      expect(image).toBe(true)
      expect(texture).toBe(false)
      expect(text).toBe(false)
      expect(imageless).toBe(false)
    })

    it('should reset a cropped block to the full image', async () => {
      let position: number[] | undefined
      let size: number[] | undefined
      let crop: number[] | undefined

      editor.nextTick((ctx) => {
        const entityId = createBlock(ctx, { tag: 'image', position: [200, 100], size: [100, 100] })
        addComponent(ctx, entityId, Image, { crop: [0.5, 0, 1, 1] })

        resetCrop(ctx, entityId)

        const block = Block.read(ctx, entityId)
        position = [...block.position]
        size = [...block.size]
        crop = [...Image.read(ctx, entityId).crop]
      })

      await editor.tick()

      expect(position).toEqual([100, 100])
      expect(size).toEqual([200, 100])
      expect(crop).toEqual([0, 0, 1, 1])
    })

    it('should leave an uncropped block alone', async () => {
      let size: number[] | undefined

      editor.nextTick((ctx) => {
        const entityId = createBlock(ctx, { tag: 'image', position: [200, 100], size: [100, 100] })
        addComponent(ctx, entityId, Image, {})

        resetCrop(ctx, entityId)

        size = [...Block.read(ctx, entityId).size]
      })

      await editor.tick()

      expect(size).toEqual([100, 100])
    })

    it('should scale the image inside a block without changing the block', async () => {
      let position: number[] | undefined
      let size: number[] | undefined
      let crop: number[] | undefined

      editor.nextTick((ctx) => {
        const entityId = createBlock(ctx, { tag: 'image', position: [200, 100], size: [100, 100] })
        addComponent(ctx, entityId, Image, { crop: [0.5, 0, 1, 1] })

        setCropScale(ctx, entityId, 2)

        const block = Block.read(ctx, entityId)
        position = [...block.position]
        size = [...block.size]
        crop = [...Image.read(ctx, entityId).crop]
      })

      await editor.tick()

      expect(position).toEqual([200, 100])
      expect(size).toEqual([100, 100])
      expectCrop(crop ?? [], [0.625, 0.25, 0.875, 0.75])
    })

    it('should not scale a block that cannot be cropped', async () => {
      let crop: number[] | undefined

      editor.nextTick((ctx) => {
        const entityId = createBlock(ctx, { tag: 'texture' })
        addComponent(ctx, entityId, Image, {})

        setCropScale(ctx, entityId, 2)

        crop = [...Image.read(ctx, entityId).crop]
      })

      await editor.tick()

      expect(crop).toEqual([0, 0, 1, 1])
    })
  })
})
