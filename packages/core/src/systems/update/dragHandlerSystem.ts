import { Scalar, Vec2 } from '@woven-canvas/math'
import { type Context, defineQuery, type EntityId, hasComponent } from '@woven-ecs/core'
import { on } from '../../command'
import { DragBlock } from '../../commands'
import { Block } from '../../components/Block'
import { DragStart } from '../../components/DragStart'
import { Image } from '../../components/Image'
import { Selected } from '../../components/Selected'
import { Text } from '../../components/Text'
import { TransformBox } from '../../components/TransformBox'
import { TransformHandle } from '../../components/TransformHandle'
import { defineEditorSystem } from '../../EditorSystem'
import { canBlockSnap, getBlockResizeMode } from '../../helpers/blockDefs'
import { applyCrop, type CropGeometry, canCropBlock, cropByHandle, isCropping, panCrop } from '../../helpers/crop'
import { Grid } from '../../singletons/Grid'
import { Keyboard } from '../../singletons/Keyboard'
import { ResizeMode, TransformHandleKind } from '../../types'

// Query for selected blocks
const selectedBlocksQuery = defineQuery((q) => q.with(Block, Selected))

// Query for transform box
const transformBoxQuery = defineQuery((q) => q.with(Block, TransformBox, DragStart))

/**
 * Check if a block's parent is also selected.
 * Used to skip children during drag — their parent's movement already handles them.
 */
function isParentSelected(ctx: Context, blockId: EntityId): boolean {
  const block = Block.read(ctx, blockId)
  return block.parentId !== null && hasComponent(ctx, block.parentId, Selected)
}

/**
 * Whether the current selection participates in grid snapping during a
 * transform-box operation (rotate/scale). Returns true if any transformed block
 * is snappable; false only when every block opts out (e.g. a selection of
 * pen/pencil strokes), so such selections transform freely.
 */
function isSelectionSnappable(ctx: Context): boolean {
  for (const blockId of selectedBlocksQuery.current(ctx)) {
    if (isParentSelected(ctx, blockId)) continue
    if (canBlockSnap(ctx, Block.read(ctx, blockId).tag)) return true
  }
  return false
}

/**
 * Drag handler system - updates selected blocks when transform box moves.
 *
 * This system listens for DragBlock commands on transform box and handles,
 * and updates the selected blocks accordingly:
 * - When transform box moves: move all selected blocks by the same delta
 * - When scale handle moves: scale all selected blocks proportionally
 * - When rotate handle moves: rotate all selected blocks around the center
 * - In crop mode: crop handles crop the selected image, and moving the
 *   transform box slides the image underneath its crop
 */
export const dragHandlerSystem = defineEditorSystem({ phase: 'update' }, (ctx: Context) => {
  // Listen for DragBlock commands and handle transform box/handle drags
  on(ctx, DragBlock, (ctx, { entityId, position }) => {
    // Check if dragging transform box
    if (hasComponent(ctx, entityId, TransformBox)) {
      if (isCropping(ctx)) {
        onCropPan(ctx, entityId, position)
      } else {
        onTransformBoxDrag(ctx, entityId, position)
      }
      return
    }

    // Check if dragging transform handle
    if (hasComponent(ctx, entityId, TransformHandle)) {
      onTransformHandleDrag(ctx, entityId, position)
      return
    }
  })
})

/**
 * Handle transform box drag - move all selected blocks by the same delta.
 * @param position - The new position being set on the transform box
 */
function onTransformBoxDrag(ctx: Context, boxId: EntityId, position: Vec2): void {
  const boxStart = DragStart.read(ctx, boxId)

  const dx = position[0] - boxStart.position[0]
  const dy = position[1] - boxStart.position[1]

  for (const blockId of selectedBlocksQuery.current(ctx)) {
    if (!hasComponent(ctx, blockId, DragStart)) continue
    // Skip children whose parent is also selected — parent movement handles them
    if (isParentSelected(ctx, blockId)) continue

    const blockStart = DragStart.read(ctx, blockId)

    const worldPos: Vec2 = [blockStart.position[0] + dx, blockStart.position[1] + dy]

    // Apply grid snapping to final world position, unless this block opts out
    // (e.g. pen/pencil strokes, which keep exact pointer positions).
    if (canBlockSnap(ctx, Block.read(ctx, blockId).tag)) {
      Grid.snapPosition(ctx, worldPos)
    }

    Block.setWorldPosition(ctx, blockId, worldPos)
  }
}

/**
 * Handle transform handle drag - scale or rotate based on handle kind.
 * @param position - The new position being set on the handle
 */
function onTransformHandleDrag(ctx: Context, handleId: EntityId, position: Vec2): void {
  const handle = TransformHandle.read(ctx, handleId)

  if (handle.kind === TransformHandleKind.Rotate) {
    onRotateHandleDrag(ctx, handleId, position)
  } else if (handle.kind === TransformHandleKind.Scale) {
    onScaleHandleDrag(ctx, handleId, position, true)
  } else if (handle.kind === TransformHandleKind.Stretch) {
    onScaleHandleDrag(ctx, handleId, position, false)
  } else if (handle.kind === TransformHandleKind.RotateScale) {
    onRotateScaleHandleDrag(ctx, handleId, position)
  } else if (handle.kind === TransformHandleKind.Crop) {
    onCropHandleDrag(ctx, handleId, position)
  }
}

/**
 * Handle rotate handle drag - rotate all selected blocks around center.
 * @param position - The new position being set on the handle
 */
function onRotateHandleDrag(ctx: Context, handleId: EntityId, position: Vec2): void {
  const transformBoxes = transformBoxQuery.current(ctx)
  if (transformBoxes.length === 0) {
    console.warn('No transform box found for rotation')
    return
  }

  const boxId = transformBoxes[0]
  const boxBlock = Block.write(ctx, boxId)
  const boxCenter = Block.getCenter(ctx, boxId)

  const handleBlock = Block.read(ctx, handleId)
  // Use the new position to calculate handle center
  const handleCenter: Vec2 = [position[0] + handleBlock.size[0] / 2, position[1] + handleBlock.size[1] / 2]

  // Calculate angle from center to handle
  const angleHandle = Vec2.angleTo(boxCenter, handleCenter)
  const dragStart = DragStart.read(ctx, boxId)

  const handle = TransformHandle.read(ctx, handleId)
  const handleStartAngle =
    Vec2.angle([boxBlock.size[0] * handle.vectorX, boxBlock.size[1] * handle.vectorY]) + dragStart.rotateZ

  let delta = angleHandle - handleStartAngle

  // Apply angular snapping. The snap angle is selection-wide, so only suppress
  // the automatic grid snap when the whole selection opts out (e.g. rotating a
  // lone stroke). Shift remains an explicit constrain override for any block.
  const grid = Grid.read(ctx)
  const keyboard = Keyboard.read(ctx)
  const selectionSnappable = isSelectionSnappable(ctx)

  let snapAngle = 0
  if (keyboard.shiftDown) {
    snapAngle = grid.shiftSnapAngleRad
  } else if (grid.enabled && selectionSnappable) {
    snapAngle = grid.snapAngleRad
  }

  if (snapAngle > 0) {
    const offset = dragStart.rotateZ % snapAngle
    delta = Math.round(delta / snapAngle) * snapAngle - offset
  }

  // Update transform box rotation so cursor system can detect the change
  boxBlock.rotateZ = Scalar.normalizeAngle(dragStart.rotateZ + delta)

  // Update all selected blocks
  for (const blockId of selectedBlocksQuery.current(ctx)) {
    if (!hasComponent(ctx, blockId, DragStart)) continue
    // Skip children whose parent is also selected — parent movement handles them
    if (isParentSelected(ctx, blockId)) continue

    const blockStart = DragStart.read(ctx, blockId)
    const block = Block.write(ctx, blockId)

    // Update rotation
    block.rotateZ = Scalar.normalizeAngle(blockStart.rotateZ + delta)

    // Rotate position around box center
    const startCenter: Vec2 = [
      blockStart.position[0] + blockStart.size[0] / 2,
      blockStart.position[1] + blockStart.size[1] / 2,
    ]

    const r = Vec2.distance(boxCenter, startCenter)
    const angle = Vec2.angleTo(boxCenter, startCenter) + delta

    const newCenter = Vec2.fromPolar(r, angle, boxCenter)
    const worldPos: Vec2 = [newCenter[0] - block.size[0] / 2, newCenter[1] - block.size[1] / 2]

    // Apply grid snapping to position only in strict mode, and only for blocks
    // that participate in snapping.
    if (grid.strict && canBlockSnap(ctx, block.tag)) {
      Grid.snapPosition(ctx, worldPos)
    }

    Block.setWorldPosition(ctx, blockId, worldPos)
  }
}

/**
 * Handle scale/stretch handle drag - scale all selected blocks.
 * @param position - The new position being set on the handle
 * @param maintainAspectRatio - Whether to maintain aspect ratio
 */
function onScaleHandleDrag(ctx: Context, handleId: EntityId, position: Vec2, maintainAspectRatio: boolean): void {
  const transformBoxes = transformBoxQuery.current(ctx)
  if (transformBoxes.length === 0) {
    console.warn('No transform box found for scaling')
    return
  }

  const boxId = transformBoxes[0]
  const boxStart = DragStart.read(ctx, boxId)

  const handle = TransformHandle.read(ctx, handleId)
  const handleBlock = Block.read(ctx, handleId)

  // Calculate handle center from the new position
  const handleCenter: Vec2 = [position[0] + handleBlock.size[0] / 2, position[1] + handleBlock.size[1] / 2]

  // Snap handle position to grid (transform box aligns to grid), unless every
  // block being scaled opts out of snapping (e.g. a pure-stroke selection).
  const selectionSnappable = isSelectionSnappable(ctx)
  if (selectionSnappable) {
    Grid.snapPosition(ctx, handleCenter)
  }

  // Calculate the opposite corner position from the START state (fixed anchor point)
  // The opposite corner is on the opposite side of the box from the handle
  const boxRotateZ = boxStart.rotateZ
  const boxStartCenter: Vec2 = [
    boxStart.position[0] + boxStart.size[0] / 2,
    boxStart.position[1] + boxStart.size[1] / 2,
  ]

  // Calculate opposite corner in local space, then rotate to world space
  // Handle vector is [-1,-1], [-1,1], [1,-1], or [1,1] for corners
  // Opposite corner is at -vector direction from center
  const oppositeLocal: Vec2 = [(-handle.vectorX * boxStart.size[0]) / 2, (-handle.vectorY * boxStart.size[1]) / 2]
  Vec2.rotate(oppositeLocal, boxRotateZ)
  const oppositeCenter: Vec2 = [boxStartCenter[0] + oppositeLocal[0], boxStartCenter[1] + oppositeLocal[1]]

  // Calculate difference from opposite corner to handle center
  const difference: Vec2 = [handleCenter[0] - oppositeCenter[0], handleCenter[1] - oppositeCenter[1]]

  // Rotate difference into local space to get proper width/height
  const localDiff = Vec2.clone(difference)
  Vec2.rotate(localDiff, -boxRotateZ)

  // Flip handle vectors when crossing over (dragging past the opposite corner)
  let vectorX = handle.vectorX
  let vectorY = handle.vectorY
  let flippedX = false
  let flippedY = false
  if (Math.sign(localDiff[0]) !== vectorX && vectorX !== 0) {
    vectorX = -vectorX
    flippedX = true
  }
  if (Math.sign(localDiff[1]) !== vectorY && vectorY !== 0) {
    vectorY = -vectorY
    flippedY = true
  }

  // Calculate new dimensions in local space
  let newWidth = Math.max(Math.abs(localDiff[0]), 1)
  let newHeight = Math.max(Math.abs(localDiff[1]), 1)

  // Maintain aspect ratio if needed
  if (maintainAspectRatio) {
    const startRatio = boxStart.size[0] / boxStart.size[1]
    const newRatio = newWidth / newHeight

    if (newRatio > startRatio) {
      newHeight = newWidth / startRatio
    } else {
      newWidth = newHeight * startRatio
    }
  } else {
    // Stretch mode - only change dimension for the axis being dragged
    if (handle.vectorX === 0) {
      newWidth = boxStart.size[0]
    } else if (handle.vectorY === 0) {
      newHeight = boxStart.size[1]
    }
  }

  // Calculate scale factors
  const scaleX = boxStart.size[0] > 0 ? newWidth / boxStart.size[0] : 1
  const scaleY = boxStart.size[1] > 0 ? newHeight / boxStart.size[1] : 1

  const grid = Grid.read(ctx)

  // Calculate new box center by rotating the scaled vector back to world space
  // and adding half of it to the opposite corner
  const vec: Vec2 = Vec2.create(vectorX * newWidth, vectorY * newHeight)
  Vec2.rotate(vec, boxRotateZ)
  Vec2.scale(vec, 0.5)

  const newBoxCenter: Vec2 = Vec2.clone(oppositeCenter)
  Vec2.add(newBoxCenter, vec)

  const scaleFactor: Vec2 = [scaleX, scaleY]

  // Update all selected blocks
  // We use centers for position calculations since they're rotation-independent
  for (const blockId of selectedBlocksQuery.current(ctx)) {
    if (!hasComponent(ctx, blockId, DragStart)) continue
    // Skip children whose parent is also selected — parent movement handles them
    if (isParentSelected(ctx, blockId)) continue

    const blockStart = DragStart.read(ctx, blockId)
    const block = Block.write(ctx, blockId)

    // Calculate block's start center
    const blockStartCenter: Vec2 = Vec2.clone(blockStart.position)
    Vec2.add(blockStartCenter, [blockStart.size[0] / 2, blockStart.size[1] / 2])

    // Calculate offset from box center to block center
    const offsetFromBoxCenter: Vec2 = Vec2.clone(blockStartCenter)
    Vec2.sub(offsetFromBoxCenter, boxStartCenter)

    // Transform to local space, scale, flip if needed, transform back to world space
    Vec2.rotate(offsetFromBoxCenter, -boxRotateZ)
    Vec2.multiply(offsetFromBoxCenter, scaleFactor)
    // Mirror block positions when handles cross over
    if (flippedX) offsetFromBoxCenter[0] = -offsetFromBoxCenter[0]
    if (flippedY) offsetFromBoxCenter[1] = -offsetFromBoxCenter[1]
    Vec2.rotate(offsetFromBoxCenter, boxRotateZ)

    // Add scaled offset to new box center
    const newBlockCenter: Vec2 = Vec2.clone(newBoxCenter)
    Vec2.add(newBlockCenter, offsetFromBoxCenter)

    // Scale size
    const newBlockSize: Vec2 = Vec2.clone(blockStart.size)
    Vec2.multiply(newBlockSize, scaleFactor)

    // Check if this is a text block that should maintain aspect ratio
    const isTextResize = getBlockResizeMode(ctx, blockId) === ResizeMode.Text

    // Apply grid snapping to size only in strict mode, and only for blocks that
    // participate in snapping.
    if (grid.strict && canBlockSnap(ctx, block.tag)) {
      if (isTextResize && maintainAspectRatio) {
        // For text blocks, snap height to grid and derive width from aspect ratio
        newBlockSize[1] = Math.max(grid.rowHeight, Grid.snapY(ctx, newBlockSize[1]))
        const aspectRatio = blockStart.size[0] / blockStart.size[1]
        newBlockSize[0] = newBlockSize[1] * aspectRatio
      } else {
        // Apply grid snapping to size (enforces minimum of one grid cell)
        Grid.snapSize(ctx, newBlockSize)
      }
    }

    // Convert center back to top-left position (world space)
    const worldPos: Vec2 = Vec2.clone(newBlockCenter)
    Vec2.sub(worldPos, [newBlockSize[0] / 2, newBlockSize[1] / 2])

    // Apply grid snapping to position only in strict mode, and only for blocks
    // that participate in snapping.
    if (grid.strict && canBlockSnap(ctx, block.tag)) {
      Grid.snapPosition(ctx, worldPos)
    }

    Block.setWorldPosition(ctx, blockId, worldPos)

    if (!maintainAspectRatio && handle.vectorY === 0) {
      // Horizontal stretch - only update width
      block.size[0] = newBlockSize[0]
    } else if (!maintainAspectRatio && handle.vectorX === 0) {
      // Vertical stretch - only update height
      block.size[1] = newBlockSize[1]
    } else {
      Vec2.copy(block.size, newBlockSize)
    }

    if (hasComponent(ctx, blockId, Text)) {
      const didStretch = handle.kind === TransformHandleKind.Stretch
      const text = Text.write(ctx, blockId)
      if (didStretch) {
        // constrain width so the text wraps within the new width
        text.constrainWidth = true
      } else {
        // Scale font size based on snapped height (not the unsnapped scaleY)
        const snappedScaleY = blockStart.size[1] > 0 ? newBlockSize[1] / blockStart.size[1] : 1
        text.fontSizePx = blockStart.fontSize * snappedScaleY
      }
    }

    // Toggle flip state when handles cross over
    // XOR with start flip state to toggle when flipped
    block.flip = [flippedX !== blockStart.flip[0], flippedY !== blockStart.flip[1]]
  }
}

/**
 * Handle rotateScale handle drag - simultaneously rotate and scale a block
 * by dragging an endpoint. Used for tape blocks where each end acts as a
 * combined rotate+scale handle.
 *
 * The dragged endpoint determines the new angle and length of the tape.
 * The opposite endpoint stays fixed while the tape pivots and stretches.
 *
 * @param position - The new position being set on the handle
 */
function onRotateScaleHandleDrag(ctx: Context, handleId: EntityId, position: Vec2): void {
  const transformBoxes = transformBoxQuery.current(ctx)
  if (transformBoxes.length === 0) return

  const boxId = transformBoxes[0]
  const boxStart = DragStart.read(ctx, boxId)

  const handle = TransformHandle.read(ctx, handleId)
  const handleBlock = Block.read(ctx, handleId)

  // Calculate handle center from the new position
  const handleCenter: Vec2 = [position[0] + handleBlock.size[0] / 2, position[1] + handleBlock.size[1] / 2]

  // Snap handle position to grid
  Grid.snapPosition(ctx, handleCenter)

  // Calculate the fixed (opposite) endpoint from the START state
  // For tape, handles are at left center (vectorX=-1) and right center (vectorX=1)
  // The fixed point is the midpoint of the opposite edge
  const boxStartCenter: Vec2 = [
    boxStart.position[0] + boxStart.size[0] / 2,
    boxStart.position[1] + boxStart.size[1] / 2,
  ]

  // Opposite endpoint in local space (center of the opposite edge)
  const fixedLocal: Vec2 = [(-handle.vectorX * boxStart.size[0]) / 2, 0]
  Vec2.rotate(fixedLocal, boxStart.rotateZ)
  const fixedPoint: Vec2 = [boxStartCenter[0] + fixedLocal[0], boxStartCenter[1] + fixedLocal[1]]

  // Vector from fixed point to dragged handle
  const diff: Vec2 = [handleCenter[0] - fixedPoint[0], handleCenter[1] - fixedPoint[1]]

  // New length = distance between endpoints
  const newLength = Vec2.length(diff)
  if (newLength < 1) return

  // New rotation = angle of the vector from fixed to dragged
  // Adjust based on which end is being dragged:
  // - Right handle (vectorX=1): angle points from left→right, which is the block's rotation
  // - Left handle (vectorX=-1): angle points from right→left, so subtract PI
  let newRotateZ = Math.atan2(diff[1], diff[0])
  if (handle.vectorX === -1) {
    newRotateZ = Scalar.normalizeAngle(newRotateZ - Math.PI)
  }

  // Apply angular snapping. Suppress automatic grid snap when the whole
  // selection opts out (e.g. a lone stroke); Shift stays an explicit override.
  const grid = Grid.read(ctx)
  const keyboard = Keyboard.read(ctx)
  const selectionSnappable = isSelectionSnappable(ctx)

  let snapAngle = 0
  if (keyboard.shiftDown) {
    snapAngle = grid.shiftSnapAngleRad
  } else if (grid.enabled && selectionSnappable) {
    snapAngle = grid.snapAngleRad
  }

  if (snapAngle > 0) {
    newRotateZ = Math.round(newRotateZ / snapAngle) * snapAngle
  }

  // Recalculate the handle position after snapping (the angle may have changed)
  // This ensures the tape length is correct after angle snapping
  const snappedDiff: Vec2 = [Math.cos(newRotateZ) * handle.vectorX, Math.sin(newRotateZ) * handle.vectorX]
  const projectedLength = Vec2.dot(diff, snappedDiff)
  const finalLength = Math.max(projectedLength, 1)

  // Original tape height (thickness) stays constant
  const startHeight = boxStart.size[1]

  // Update transform box
  const boxBlock = Block.write(ctx, boxId)
  boxBlock.rotateZ = newRotateZ

  // New box center is midpoint between fixed point and new dragged endpoint
  const newDraggedPoint: Vec2 = [
    fixedPoint[0] + Math.cos(newRotateZ) * handle.vectorX * finalLength,
    fixedPoint[1] + Math.sin(newRotateZ) * handle.vectorX * finalLength,
  ]
  const newCenter: Vec2 = [(fixedPoint[0] + newDraggedPoint[0]) / 2, (fixedPoint[1] + newDraggedPoint[1]) / 2]

  boxBlock.size = [finalLength, startHeight]
  boxBlock.position = [newCenter[0] - finalLength / 2, newCenter[1] - startHeight / 2]

  // Update all selected blocks (typically just the one tape block)
  for (const blockId of selectedBlocksQuery.current(ctx)) {
    if (!hasComponent(ctx, blockId, DragStart)) continue
    if (isParentSelected(ctx, blockId)) continue
    const block = Block.write(ctx, blockId)

    block.rotateZ = newRotateZ
    block.size = [finalLength, startHeight]

    const blockWorldPos: Vec2 = [newCenter[0] - finalLength / 2, newCenter[1] - startHeight / 2]
    if (grid.strict && canBlockSnap(ctx, block.tag)) {
      Grid.snapPosition(ctx, blockWorldPos)
    }
    Block.setWorldPosition(ctx, blockId, blockWorldPos)
  }
}

/**
 * The block being cropped and its state when the drag began, or null if the
 * selection isn't a single croppable block.
 */
function getCropDragStart(ctx: Context): { blockId: EntityId; start: CropGeometry } | null {
  const selectedBlocks = selectedBlocksQuery.current(ctx)
  if (selectedBlocks.length !== 1) return null

  const blockId = selectedBlocks[0]
  if (!canCropBlock(ctx, blockId) || !hasComponent(ctx, blockId, DragStart)) return null

  const dragStart = DragStart.read(ctx, blockId)

  return {
    blockId,
    start: {
      position: [dragStart.position[0], dragStart.position[1]],
      size: [dragStart.size[0], dragStart.size[1]],
      rotateZ: dragStart.rotateZ,
      flip: [dragStart.flip[0], dragStart.flip[1]],
      crop: [dragStart.crop[0], dragStart.crop[1], dragStart.crop[2], dragStart.crop[3]],
    },
  }
}

/**
 * Handle crop handle drag - crop the selected image.
 *
 * The image stays fixed while the dragged sides of the block follow the
 * handle. Unlike scaling, the handle isn't snapped to the grid: a crop is
 * bounded by the image, which rarely lines up with it. Shift keeps the
 * crop's aspect ratio.
 *
 * @param position - The new position being set on the handle
 */
function onCropHandleDrag(ctx: Context, handleId: EntityId, position: Vec2): void {
  const drag = getCropDragStart(ctx)
  if (drag === null) return

  const handle = TransformHandle.read(ctx, handleId)
  const handleBlock = Block.read(ctx, handleId)

  // Calculate handle center from the new position
  const handleCenter: Vec2 = [position[0] + handleBlock.size[0] / 2, position[1] + handleBlock.size[1] / 2]

  const result = cropByHandle(drag.start, [handle.vectorX, handle.vectorY], handleCenter, {
    lockAspectRatio: Keyboard.read(ctx).shiftDown,
  })

  applyCrop(ctx, drag.blockId, result)
}

/**
 * Handle transform box drag in crop mode - slide the image underneath the
 * block, which stays where it is.
 *
 * @param position - The new position being set on the transform box
 */
function onCropPan(ctx: Context, boxId: EntityId, position: Vec2): void {
  const drag = getCropDragStart(ctx)
  if (drag === null) return

  const boxStart = DragStart.read(ctx, boxId)
  const delta: Vec2 = [position[0] - boxStart.position[0], position[1] - boxStart.position[1]]

  Image.write(ctx, drag.blockId).crop = panCrop(drag.start, delta)
}
