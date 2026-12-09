import { Scalar, Vec2 } from '@woven-canvas/math'
import { type Context, type EntityId, hasComponent } from '@woven-ecs/core'

import { Block } from '../components/Block'
import { Image } from '../components/Image'
import { TransformBoxStateSingleton } from '../singletons/TransformBoxStateSingleton'
import { TransformBoxState } from '../types'
import { canBlockCrop } from './blockDefs'

/**
 * A crop as `[left, top, right, bottom]`, each a fraction (0-1) of the full image.
 */
export type CropRect = [number, number, number, number]

/** Smallest side a crop can be dragged down to, in world units. */
export const MIN_CROP_SIZE = 8

/**
 * A cropped block: where its visible region sits in the world, and which part
 * of the image that region shows.
 */
export interface CropGeometry {
  /** World position of the block as [left, top] */
  position: Vec2
  /** Size of the block, i.e. of the visible region */
  size: Vec2
  /** Rotation around the block's center in radians */
  rotateZ: number
  /** Flip state as [flipX, flipY] */
  flip: [boolean, boolean]
  /** Visible region of the image */
  crop: CropRect
}

/** The block position, size and crop produced by a crop operation. */
export interface CropResult {
  position: Vec2
  size: Vec2
  crop: CropRect
}

export interface CropByHandleOptions {
  /** Keep the crop's aspect ratio (default: false) */
  lockAspectRatio?: boolean
  /** Smallest allowed side in world units (default: MIN_CROP_SIZE) */
  minSize?: number
}

/** A rect as [left, top, right, bottom] in world units. */
type Box = [number, number, number, number]

/**
 * The full image as the block displays it: unrotated, already mirrored by
 * `flip`, origin at the image's top-left corner. `box` is the block's rect
 * inside it. Crop math is plain rect math in this frame; flip only matters
 * when converting to and from a crop.
 */
interface ImageFrame {
  /** Size of the full, uncropped image in world units */
  full: Vec2
  /** The block's rect inside the full image */
  box: Box
}

/**
 * Whether a crop shows the whole image.
 */
export function isFullCrop(crop: CropRect): boolean {
  return crop[0] <= 0 && crop[1] <= 0 && crop[2] >= 1 && crop[3] >= 1
}

/**
 * A crop that is safe to divide by: inside the image and never empty.
 * Guards against rects written by other clients or older documents.
 */
function sanitizeCrop(crop: CropRect): CropRect {
  const left = Scalar.clamp(crop[0], 0, 1)
  const top = Scalar.clamp(crop[1], 0, 1)
  const right = Scalar.clamp(crop[2], 0, 1)
  const bottom = Scalar.clamp(crop[3], 0, 1)
  if (!(right > left) || !(bottom > top)) return [0, 0, 1, 1]
  return [left, top, right, bottom]
}

function toImageFrame(geometry: CropGeometry): ImageFrame {
  const { size, flip } = geometry
  const crop = sanitizeCrop(geometry.crop)
  const full: Vec2 = [size[0] / (crop[2] - crop[0]), size[1] / (crop[3] - crop[1])]

  // A flipped block shows the image mirrored, so its left edge is the crop's right edge.
  const left = (flip[0] ? 1 - crop[2] : crop[0]) * full[0]
  const top = (flip[1] ? 1 - crop[3] : crop[1]) * full[1]

  return { full, box: [left, top, left + size[0], top + size[1]] }
}

function boxToCrop(box: Box, full: Vec2, flip: [boolean, boolean]): CropRect {
  const left = Scalar.clamp(box[0] / full[0], 0, 1)
  const top = Scalar.clamp(box[1] / full[1], 0, 1)
  const right = Scalar.clamp(box[2] / full[0], 0, 1)
  const bottom = Scalar.clamp(box[3] / full[1], 0, 1)

  return [
    flip[0] ? 1 - right : left,
    flip[1] ? 1 - bottom : top,
    flip[0] ? 1 - left : right,
    flip[1] ? 1 - top : bottom,
  ]
}

/**
 * Turn a box in the image frame back into a block. The image stays where it
 * is in the world, so the block's center moves by however far the box's
 * center moved inside the image.
 */
function boxToResult(start: CropGeometry, frame: ImageFrame, box: Box): CropResult {
  const size: Vec2 = [box[2] - box[0], box[3] - box[1]]

  const offset: Vec2 = [
    (box[0] + box[2]) / 2 - (frame.box[0] + frame.box[2]) / 2,
    (box[1] + box[3]) / 2 - (frame.box[1] + frame.box[3]) / 2,
  ]
  Vec2.rotate(offset, start.rotateZ)

  const position: Vec2 = [
    start.position[0] + start.size[0] / 2 + offset[0] - size[0] / 2,
    start.position[1] + start.size[1] / 2 + offset[1] - size[1] / 2,
  ]

  return { position, size, crop: boxToCrop(box, frame.full, start.flip) }
}

/**
 * Resize `box` to the start box's aspect ratio. The side opposite the handle
 * stays fixed; an edge handle grows the other axis evenly around its center.
 */
function constrainAspectRatio(
  box: Box,
  start: Box,
  full: Vec2,
  handle: Vec2,
  minWidth: number,
  minHeight: number,
): void {
  const [vx, vy] = handle
  const ratio = (start[2] - start[0]) / (start[3] - start[1])

  let width = box[2] - box[0]
  let height = box[3] - box[1]

  if (vx !== 0 && vy !== 0) {
    // Corner: follow whichever axis was dragged further
    if (width / height > ratio) {
      height = width / ratio
    } else {
      width = height * ratio
    }
  } else if (vx !== 0) {
    height = width / ratio
  } else {
    width = height * ratio
  }

  // Room on each axis before the box would leave the image
  const midX = (start[0] + start[2]) / 2
  const midY = (start[1] + start[3]) / 2
  const maxWidth = vx < 0 ? start[2] : vx > 0 ? full[0] - start[0] : 2 * Math.min(midX, full[0] - midX)
  const maxHeight = vy < 0 ? start[3] : vy > 0 ? full[1] - start[1] : 2 * Math.min(midY, full[1] - midY)

  // Staying inside the image wins over the minimum size
  const grow = Math.max(1, minWidth / width, minHeight / height)
  width *= grow
  height *= grow
  const shrink = Math.min(1, maxWidth / width, maxHeight / height)
  width *= shrink
  height *= shrink

  if (vx < 0) {
    box[2] = start[2]
    box[0] = start[2] - width
  } else if (vx > 0) {
    box[0] = start[0]
    box[2] = start[0] + width
  } else {
    box[0] = midX - width / 2
    box[2] = midX + width / 2
  }

  if (vy < 0) {
    box[3] = start[3]
    box[1] = start[3] - height
  } else if (vy > 0) {
    box[1] = start[1]
    box[3] = start[1] + height
  } else {
    box[1] = midY - height / 2
    box[3] = midY + height / 2
  }
}

/**
 * Crop a block by dragging one of its corners or edges.
 *
 * The image stays fixed in the world while the dragged sides follow `point`,
 * so the block's position, size and crop all change. Sides stop at the edge
 * of the image and at the minimum size.
 *
 * @param start - The block when the drag began
 * @param handle - Which sides move, as [x, y] with -1, 0 or 1 per axis
 *   (e.g. [-1, -1] is the top-left corner, [0, 1] the bottom edge)
 * @param point - Where the handle was dragged to, in world space
 */
export function cropByHandle(
  start: CropGeometry,
  handle: Vec2,
  point: Vec2,
  options: CropByHandleOptions = {},
): CropResult {
  const { lockAspectRatio = false, minSize = MIN_CROP_SIZE } = options
  const [vx, vy] = handle

  const frame = toImageFrame(start)
  const startBox = frame.box
  const { full } = frame

  // The dragged point in the image frame
  const local: Vec2 = [
    point[0] - (start.position[0] + start.size[0] / 2),
    point[1] - (start.position[1] + start.size[1] / 2),
  ]
  Vec2.rotate(local, -start.rotateZ)
  local[0] += (startBox[0] + startBox[2]) / 2
  local[1] += (startBox[1] + startBox[3]) / 2

  // A block already smaller than the minimum can't be forced to grow
  const minWidth = Math.min(minSize, startBox[2] - startBox[0])
  const minHeight = Math.min(minSize, startBox[3] - startBox[1])

  const box: Box = [startBox[0], startBox[1], startBox[2], startBox[3]]

  if (vx < 0) {
    box[0] = Scalar.clamp(local[0], 0, startBox[2] - minWidth)
  } else if (vx > 0) {
    box[2] = Scalar.clamp(local[0], startBox[0] + minWidth, full[0])
  }

  if (vy < 0) {
    box[1] = Scalar.clamp(local[1], 0, startBox[3] - minHeight)
  } else if (vy > 0) {
    box[3] = Scalar.clamp(local[1], startBox[1] + minHeight, full[1])
  }

  if (lockAspectRatio) {
    constrainAspectRatio(box, startBox, full, handle, minWidth, minHeight)
  }

  return boxToResult(start, frame, box)
}

/**
 * Slide the image underneath a cropped block.
 *
 * The block stays put and the image follows `delta`, stopping when an edge
 * of the image reaches the edge of the block.
 *
 * @param start - The block when the drag began
 * @param delta - How far the image was dragged, in world space
 * @returns The new crop
 */
export function panCrop(start: CropGeometry, delta: Vec2): CropRect {
  const { full, box } = toImageFrame(start)

  const local: Vec2 = [delta[0], delta[1]]
  Vec2.rotate(local, -start.rotateZ)

  const width = box[2] - box[0]
  const height = box[3] - box[1]

  // Moving the image one way moves the block's rect the other way inside it
  const left = Scalar.clamp(box[0] - local[0], 0, Math.max(0, full[0] - width))
  const top = Scalar.clamp(box[1] - local[1], 0, Math.max(0, full[1] - height))

  return boxToCrop([left, top, left + width, top + height], full, start.flip)
}

/**
 * How much the image is magnified inside its crop. 1 is the smallest the
 * image can be while still filling the crop: the crop spans the image on at
 * least one axis. 2 shows half as much of the image, twice as large.
 */
export function getCropScale(crop: CropRect): number {
  const [left, top, right, bottom] = sanitizeCrop(crop)
  return 1 / Math.max(right - left, bottom - top)
}

/**
 * Scale the image inside a crop. The crop keeps its shape, so the block
 * showing it doesn't change: the image grows or shrinks around the middle of
 * the crop, and slides back inside when one of its edges would show.
 *
 * @param crop - The current crop
 * @param scale - The magnification to scale to, as `getCropScale` measures
 *   it. Anything below 1 is treated as 1.
 * @returns The new crop
 */
export function scaleCrop(crop: CropRect, scale: number): CropRect {
  const [left, top, right, bottom] = sanitizeCrop(crop)
  if (!Number.isFinite(scale)) return [left, top, right, bottom]

  const factor = getCropScale(crop) / Math.max(scale, 1)
  const width = Math.min(1, (right - left) * factor)
  const height = Math.min(1, (bottom - top) * factor)

  const newLeft = Scalar.clamp((left + right) / 2 - width / 2, 0, 1 - width)
  const newTop = Scalar.clamp((top + bottom) / 2 - height / 2, 0, 1 - height)

  return [newLeft, newTop, newLeft + width, newTop + height]
}

/**
 * Remove a block's crop, growing it back out to the full image. The image
 * stays where it is in the world.
 */
export function uncrop(start: CropGeometry): CropResult {
  const frame = toImageFrame(start)
  const result = boxToResult(start, frame, [0, 0, frame.full[0], frame.full[1]])
  result.crop = [0, 0, 1, 1]
  return result
}

/**
 * Whether the transform box is in crop mode.
 */
export function isCropping(ctx: Context): boolean {
  return TransformBoxStateSingleton.read(ctx).state === TransformBoxState.Cropping
}

/**
 * Whether a block can be cropped: its block definition allows it and it has
 * an `Image` to crop.
 */
export function canCropBlock(ctx: Context, entityId: EntityId): boolean {
  if (!hasComponent(ctx, entityId, Block) || !hasComponent(ctx, entityId, Image)) return false
  return canBlockCrop(ctx, Block.read(ctx, entityId).tag)
}

/**
 * Write the result of a crop operation to a block.
 */
export function applyCrop(ctx: Context, entityId: EntityId, result: CropResult): void {
  Block.setWorldPosition(ctx, entityId, result.position)
  Block.write(ctx, entityId).size = result.size
  Image.write(ctx, entityId).crop = result.crop
}

/**
 * Remove a block's crop so it shows the full image again. Does nothing for
 * blocks that can't be cropped or aren't cropped.
 */
export function resetCrop(ctx: Context, entityId: EntityId): void {
  if (!canCropBlock(ctx, entityId)) return

  const { crop } = Image.read(ctx, entityId)
  if (isFullCrop(crop)) return

  const position = Block.getWorldPosition(ctx, entityId)
  const block = Block.read(ctx, entityId)
  const result = uncrop({
    position,
    size: [block.size[0], block.size[1]],
    rotateZ: block.rotateZ,
    flip: [block.flip[0], block.flip[1]],
    crop: [crop[0], crop[1], crop[2], crop[3]],
  })

  applyCrop(ctx, entityId, result)
}

/**
 * Scale the image inside a cropped block, leaving the block itself as it is.
 * Does nothing for blocks that can't be cropped.
 *
 * @param scale - The magnification to scale to, see `scaleCrop`
 */
export function setCropScale(ctx: Context, entityId: EntityId, scale: number): void {
  if (!canCropBlock(ctx, entityId)) return

  const { crop } = Image.read(ctx, entityId)
  Image.write(ctx, entityId).crop = scaleCrop([crop[0], crop[1], crop[2], crop[3]], scale)
}
