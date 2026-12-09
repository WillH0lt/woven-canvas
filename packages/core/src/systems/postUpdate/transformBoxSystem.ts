import { Rect, Vec2 } from '@woven-canvas/math'
import {
  addComponent,
  type Context,
  createEntity,
  defineQuery,
  type EntityId,
  getBackrefs,
  hasComponent,
  isAlive,
  removeComponent,
  removeEntity,
} from '@woven-ecs/core'
import { on } from '../../command'
import {
  AddTransformBox,
  EndTransformBoxEdit,
  HideTransformBox,
  RemoveTransformBox,
  ShowTransformBox,
  StartTransformBoxEdit,
  UpdateTransformBox,
} from '../../commands'
import { Block } from '../../components/Block'
import { DragStart } from '../../components/DragStart'
import { Edited } from '../../components/Edited'
import { Image } from '../../components/Image'
import { Opacity } from '../../components/Opacity'
import { ScaleWithZoom } from '../../components/ScaleWithZoom'
import { Selected } from '../../components/Selected'
import { Text } from '../../components/Text'
import { TransformBox } from '../../components/TransformBox'
import { TransformHandle } from '../../components/TransformHandle'
import { CursorKind } from '../../cursors'
import { defineEditorSystem } from '../../EditorSystem'
import { getBlockDef, getBlockResizeMode } from '../../helpers/blockDefs'
import { canCropBlock, isCropping } from '../../helpers/crop'
import { Camera } from '../../singletons/Camera'
import { SelectionStateSingleton } from '../../singletons/SelectionStateSingleton'
import { ResizeMode, SelectionState, TransformHandleKind } from '../../types'

// Query for selected blocks
const selectedBlocksQuery = defineQuery((q) => q.with(Block, Selected))

const editedBlocksQuery = defineQuery((q) => q.with(Block, Edited))

const FULL_CROP: [number, number, number, number] = [0, 0, 1, 1]

// Transform box z-order rank
const TRANSFORM_BOX_RANK = 'a'
const TRANSFORM_HANDLE_ROTATE_RANK = 'b'
const TRANSFORM_HANDLE_EDGE_RANK = 'c'
const TRANSFORM_HANDLE_CORNER_RANK = 'd'

// Handle sizes in screen pixels (handles scale with zoom)
const HANDLE_SIZE = 12
const ROTATION_HANDLE_SIZE = 2 * HANDLE_SIZE
const SIDE_HANDLE_SIZE = 1.25 * HANDLE_SIZE
// Crop corners are drawn as brackets along both edges, so they get a larger grab area
const CROP_HANDLE_SIZE = 28

const ROTATE_CURSOR_KINDS = [CursorKind.RotateNW, CursorKind.RotateNE, CursorKind.RotateSW, CursorKind.RotateSE]

/**
 * Transform boxes already updated in the current run of the system.
 *
 * Several commands in one frame can ask for the same box to be updated, e.g.
 * entering crop mode and a pointer event. Nothing the update reads changes in
 * between, and a second pass would not find the handles the first one just
 * created, so it would create them all over again.
 */
const updatedTransformBoxes = new Set<EntityId>()

/**
 * Transform box update system - manages transform box and handles.
 *
 * Runs late in the update phase (priority: -100) so queries see selection changes made by
 * other update systems in the same frame.
 */
export const transformBoxSystem = defineEditorSystem({ phase: 'update', priority: -100 }, (ctx: Context) => {
  updatedTransformBoxes.clear()

  // RemoveTransformBox must be first to avoid stale references
  on(ctx, RemoveTransformBox, (ctx, { transformBoxId }) => {
    removeTransformBox(ctx, transformBoxId)
  })
  on(ctx, AddTransformBox, (ctx, { transformBoxId, skipHandles }) => {
    addTransformBox(ctx, transformBoxId, skipHandles)
  })
  on(ctx, UpdateTransformBox, (ctx, { transformBoxId }) => {
    updateTransformBox(ctx, transformBoxId)
  })
  on(ctx, HideTransformBox, (ctx, { transformBoxId }) => {
    hideTransformBox(ctx, transformBoxId)
  })
  on(ctx, ShowTransformBox, (ctx, { transformBoxId }) => {
    showTransformBox(ctx, transformBoxId)
  })
  on(ctx, StartTransformBoxEdit, (ctx, { transformBoxId }) => {
    startTransformBoxEdit(ctx, transformBoxId)
  })
  on(ctx, EndTransformBoxEdit, endTransformBoxEdit)
})

/**
 * Remove transform box and all handles.
 */
function removeTransformBox(ctx: Context, transformBoxId: EntityId): void {
  // Check if entity exists and has TransformBox component
  if (!hasComponent(ctx, transformBoxId, TransformBox)) {
    endTransformBoxEdit(ctx)
    return
  }

  // Remove all handles
  const handles = getBackrefs(ctx, transformBoxId, TransformHandle, 'transformBox')

  for (const handleId of handles) {
    removeEntity(ctx, handleId)
  }

  // Remove transform box entity
  removeEntity(ctx, transformBoxId)

  endTransformBoxEdit(ctx)
}

/**
 * Add transform box components to an entity.
 * The entity is created in the capture phase; this adds components and updates bounds.
 * @param skipHandles - If true, skip creating transform handles (used when entering edit mode directly)
 */
function addTransformBox(ctx: Context, transformBoxId: EntityId, skipHandles?: boolean): void {
  // Add components to the newly created entity
  addComponent(ctx, transformBoxId, Block, {
    tag: 'transform-box',
    position: [0, 0],
    size: [0, 0],
    rotateZ: 0,
    rank: TRANSFORM_BOX_RANK,
  })
  addComponent(ctx, transformBoxId, TransformBox, {})
  addComponent(ctx, transformBoxId, DragStart, {
    position: [0, 0],
    size: [0, 0],
    rotateZ: 0,
    fontSize: 16,
  })

  if (!skipHandles) {
    updateTransformBox(ctx, transformBoxId)
  }
}

/**
 * Update transform box bounds to match selection.
 */
function updateTransformBox(ctx: Context, transformBoxId: EntityId): void {
  if (!isAlive(ctx, transformBoxId)) return

  if (updatedTransformBoxes.has(transformBoxId)) return
  updatedTransformBoxes.add(transformBoxId)

  const selectedBlocks = selectedBlocksQuery.current(ctx)
  if (selectedBlocks.length === 0) return

  // Get common rotation (or 0 if mixed)
  let rotateZ = 0
  const firstBlock = Block.read(ctx, selectedBlocks[0])
  rotateZ = firstBlock.rotateZ

  for (let i = 1; i < selectedBlocks.length; i++) {
    const block = Block.read(ctx, selectedBlocks[i])
    if (Math.abs(rotateZ - block.rotateZ) > 0.01) {
      rotateZ = 0
      break
    }
  }

  // Compute bounding box of all selected blocks
  if (selectedBlocks.length === 0) return

  // Collect all corners from selected blocks
  const corners: Vec2[] = []
  for (const entityId of selectedBlocks) {
    const blockCorners = Block.getCorners(ctx, entityId)
    corners.push(...blockCorners)
  }

  if (corners.length === 0) return

  // Update transform box block using Rect.boundPoints which handles rotation
  const boxBlock = Block.write(ctx, transformBoxId)
  boxBlock.rotateZ = rotateZ
  Rect.boundPoints(boxBlock.position, boxBlock.size, rotateZ, corners)

  // Don't update DragStart if currently dragging - it would reset the delta calculation
  const selectionState = SelectionStateSingleton.read(ctx)
  const isDragging = selectionState.state === SelectionState.Dragging

  if (!isDragging) {
    // Update DragStart for transform box
    if (hasComponent(ctx, transformBoxId, DragStart)) {
      const dragStart = DragStart.write(ctx, transformBoxId)
      dragStart.position = boxBlock.position
      dragStart.size = boxBlock.size
      dragStart.rotateZ = rotateZ
    }

    // Update DragStart for selected blocks
    // Store world position so drag handlers can compute world-space geometry
    for (const entityId of selectedBlocks) {
      const block = Block.read(ctx, entityId)
      const worldPos = Block.getWorldPosition(ctx, entityId)
      const fontSize = hasComponent(ctx, entityId, Text) ? Text.read(ctx, entityId).fontSizePx : 16
      const crop = hasComponent(ctx, entityId, Image) ? Image.read(ctx, entityId).crop : FULL_CROP

      if (!hasComponent(ctx, entityId, DragStart)) {
        addComponent(ctx, entityId, DragStart, {
          position: worldPos,
          size: block.size,
          rotateZ: block.rotateZ,
          flip: block.flip,
          fontSize,
          crop,
        })
      } else {
        const dragStart = DragStart.write(ctx, entityId)
        dragStart.position = worldPos
        dragStart.size = block.size
        dragStart.rotateZ = block.rotateZ
        dragStart.flip = block.flip
        dragStart.fontSize = fontSize
        dragStart.crop = crop
      }
    }
  }

  // Update or create transform handles
  addOrUpdateTransformHandles(ctx, transformBoxId)
}

/**
 * Transform handle definition for creating handles.
 */
interface TransformHandleDef {
  tag: string
  kind: TransformHandleKind
  vectorX: number
  vectorY: number
  cursorKind: CursorKind
  left: number
  top: number
  width: number
  height: number
  rotateZ: number
  rank: string
  scaleMultiplier: [number, number]
  anchor: [number, number]
}

/**
 * The transform box's rect before rotation is applied around its center.
 */
interface BoxBounds {
  left: number
  top: number
  width: number
  height: number
  rotateZ: number
}

/**
 * Add or update transform handles around the transform box.
 */
function addOrUpdateTransformHandles(ctx: Context, transformBoxId: EntityId): void {
  const boxBlock = Block.read(ctx, transformBoxId)
  const { position, size, rotateZ } = boxBlock
  const bounds: BoxBounds = { left: position[0], top: position[1], width: size[0], height: size[1], rotateZ }
  const { left, top, width, height } = bounds

  const handles: TransformHandleDef[] = []

  // Get selected blocks and determine capabilities
  const selectedBlocks = selectedBlocksQuery.current(ctx)

  if (selectedBlocks.length === 1) {
    // Crop mode replaces the resize handles with crop handles
    if (isCropping(ctx) && canCropBlock(ctx, selectedBlocks[0])) {
      syncTransformHandles(ctx, transformBoxId, bounds, getCropHandleDefs(ctx, bounds, selectedBlocks[0]))
      return
    }

    // A single tape block uses rotateScale handles instead
    const singleBlock = Block.read(ctx, selectedBlocks[0])
    if (singleBlock.tag === 'tape') {
      syncTransformHandles(ctx, transformBoxId, bounds, getTapeHandleDefs(bounds))
      return
    }
  }

  let resizeMode: ResizeMode = ResizeMode.Scale
  if (selectedBlocks.length === 1) {
    resizeMode = getBlockResizeMode(ctx, selectedBlocks[0])
  } else if (selectedBlocks.length > 1) {
    // If all blocks are "free" resize mode, use "free" for the transform box
    const allFree = selectedBlocks.every((id) => getBlockResizeMode(ctx, id) === ResizeMode.Free)
    if (allFree) {
      // Check if blocks have different rotations - if so, use scale mode instead
      // to avoid visual distortion from stretching rotated blocks differently
      const firstRotation = Block.read(ctx, selectedBlocks[0]).rotateZ
      const hasMixedRotations = selectedBlocks.some((id) => {
        const rotation = Block.read(ctx, id).rotateZ
        return Math.abs(rotation - firstRotation) > 0.01
      })
      resizeMode = hasMixedRotations ? ResizeMode.Scale : ResizeMode.Free
    }
  }

  // Check if all selected blocks can rotate/scale
  const canRotate = selectedBlocks.every((id) => {
    const block = Block.read(ctx, id)
    const blockDef = getBlockDef(ctx, block.tag)
    return blockDef.canRotate
  })

  const canScale = selectedBlocks.every((id) => {
    const block = Block.read(ctx, id)
    const blockDef = getBlockDef(ctx, block.tag)
    return blockDef.canScale
  })

  // Determine handle kind based on resize mode
  let handleKind: TransformHandleKind
  switch (resizeMode) {
    case 'scale':
    case 'text':
      handleKind = TransformHandleKind.Scale
      break
    case 'free':
      handleKind = TransformHandleKind.Stretch
      break
    default:
      handleKind = TransformHandleKind.Scale
      break
  }

  // Calculate scaled dimensions for visibility threshold
  const camera = Camera.read(ctx)
  const scaledWidth = width * camera.zoom
  const scaledHeight = height * camera.zoom
  const minDim = Math.min(scaledWidth, scaledHeight)
  const threshold = 15

  // Corner handles (scale and rotation)
  for (let xi = 0; xi < 2; xi++) {
    for (let yi = 0; yi < 2; yi++) {
      // Skip some corners when selection is too small
      if (xi + yi !== 1 && minDim < threshold / 2) {
        continue
      }
      if (xi + yi === 1 && scaledHeight < threshold) {
        continue
      }

      if (canScale) {
        // Corner scale handles
        handles.push({
          tag: 'transform-handle',
          kind: handleKind,
          vectorX: xi * 2 - 1,
          vectorY: yi * 2 - 1,
          left: left + width * xi - HANDLE_SIZE / 2,
          top: top + height * yi - HANDLE_SIZE / 2,
          width: HANDLE_SIZE,
          height: HANDLE_SIZE,
          rotateZ,
          rank: TRANSFORM_HANDLE_CORNER_RANK,
          cursorKind: xi + yi === 1 ? CursorKind.NESW : CursorKind.NWSE,
          scaleMultiplier: [1, 1],
          anchor: [0.5, 0.5],
        })
      }

      if (canRotate) {
        handles.push(getRotateHandleDef(bounds, xi, yi))
      }
    }
  }

  // Top & bottom edge handles
  if (canScale) {
    for (let yi = 0; yi < 2; yi++) {
      handles.push(getEdgeHandleDef(bounds, 'transform-edge', handleKind, 0, yi * 2 - 1))
    }
  }

  // Left & right edge handles
  if (canScale || resizeMode === ResizeMode.Text) {
    const kind = resizeMode === ResizeMode.Text ? TransformHandleKind.Stretch : handleKind
    for (let xi = 0; xi < 2; xi++) {
      handles.push(getEdgeHandleDef(bounds, 'transform-edge', kind, xi * 2 - 1, 0))
    }
  }

  syncTransformHandles(ctx, transformBoxId, bounds, handles)
}

/**
 * Rotation handle for one corner of the box, sitting just outside it.
 * @param xi - 0 for the left corners, 1 for the right
 * @param yi - 0 for the top corners, 1 for the bottom
 */
function getRotateHandleDef(bounds: BoxBounds, xi: number, yi: number): TransformHandleDef {
  const { left, top, width, height, rotateZ } = bounds

  return {
    tag: 'transform-rotate',
    kind: TransformHandleKind.Rotate,
    vectorX: xi * 2 - 1,
    vectorY: yi * 2 - 1,
    left: left + xi * width - (1 - xi) * ROTATION_HANDLE_SIZE,
    top: top + yi * height - (1 - yi) * ROTATION_HANDLE_SIZE,
    width: ROTATION_HANDLE_SIZE,
    height: ROTATION_HANDLE_SIZE,
    rotateZ,
    rank: TRANSFORM_HANDLE_ROTATE_RANK,
    cursorKind: ROTATE_CURSOR_KINDS[xi + yi * 2],
    scaleMultiplier: [1, 1],
    anchor: [1 - xi, 1 - yi],
  }
}

/**
 * Handle running the full length of one edge of the box.
 * Exactly one of `vectorX` / `vectorY` is non-zero and names the edge.
 */
function getEdgeHandleDef(
  bounds: BoxBounds,
  tag: string,
  kind: TransformHandleKind,
  vectorX: number,
  vectorY: number,
): TransformHandleDef {
  const { left, top, width, height, rotateZ } = bounds

  if (vectorX === 0) {
    // Top or bottom edge
    return {
      tag,
      kind,
      vectorX,
      vectorY,
      left,
      top: top + (height * (vectorY + 1)) / 2 - SIDE_HANDLE_SIZE / 2,
      width,
      height: SIDE_HANDLE_SIZE,
      rotateZ,
      rank: TRANSFORM_HANDLE_EDGE_RANK,
      cursorKind: CursorKind.NS,
      scaleMultiplier: [0, 1],
      anchor: [0.5, 0.5],
    }
  }

  // Left or right edge
  return {
    tag,
    kind,
    vectorX,
    vectorY,
    left: left + (width * (vectorX + 1)) / 2 - SIDE_HANDLE_SIZE / 2,
    top,
    width: SIDE_HANDLE_SIZE,
    height,
    rotateZ,
    rank: TRANSFORM_HANDLE_EDGE_RANK,
    cursorKind: CursorKind.EW,
    scaleMultiplier: [1, 0],
    anchor: [0.5, 0.5],
  }
}

/**
 * Crop handles: a bracket on each corner and a bar on each edge. Rotation
 * handles stay available so the image can still be rotated while cropping.
 */
function getCropHandleDefs(ctx: Context, bounds: BoxBounds, blockId: EntityId): TransformHandleDef[] {
  const { left, top, width, height, rotateZ } = bounds
  const handles: TransformHandleDef[] = []

  const canRotate = getBlockDef(ctx, Block.read(ctx, blockId).tag).canRotate

  for (let xi = 0; xi < 2; xi++) {
    for (let yi = 0; yi < 2; yi++) {
      handles.push({
        tag: 'crop-handle',
        kind: TransformHandleKind.Crop,
        vectorX: xi * 2 - 1,
        vectorY: yi * 2 - 1,
        left: left + width * xi - CROP_HANDLE_SIZE / 2,
        top: top + height * yi - CROP_HANDLE_SIZE / 2,
        width: CROP_HANDLE_SIZE,
        height: CROP_HANDLE_SIZE,
        rotateZ,
        rank: TRANSFORM_HANDLE_CORNER_RANK,
        cursorKind: xi + yi === 1 ? CursorKind.NESW : CursorKind.NWSE,
        scaleMultiplier: [1, 1],
        anchor: [0.5, 0.5],
      })

      if (canRotate) {
        handles.push(getRotateHandleDef(bounds, xi, yi))
      }
    }
  }

  for (const side of [-1, 1]) {
    handles.push(getEdgeHandleDef(bounds, 'crop-edge', TransformHandleKind.Crop, 0, side))
    handles.push(getEdgeHandleDef(bounds, 'crop-edge', TransformHandleKind.Crop, side, 0))
  }

  return handles
}

/**
 * RotateScale handles at each end of a tape block. These let the user
 * rotate and scale the tape at once by dragging either endpoint.
 */
function getTapeHandleDefs(bounds: BoxBounds): TransformHandleDef[] {
  const { left, top, width, height, rotateZ } = bounds

  // Left endpoint (vectorX=-1) and right endpoint (vectorX=1)
  return [-1, 1].map((vectorX) => ({
    tag: 'transform-handle',
    kind: TransformHandleKind.RotateScale,
    vectorX,
    vectorY: 0,
    left: left + (width * (vectorX + 1)) / 2 - HANDLE_SIZE / 2,
    top: top + height / 2 - HANDLE_SIZE / 2,
    width: HANDLE_SIZE,
    height: HANDLE_SIZE,
    rotateZ,
    rank: TRANSFORM_HANDLE_CORNER_RANK,
    cursorKind: CursorKind.Drag,
    scaleMultiplier: [1, 1],
    anchor: [0.5, 0.5],
  }))
}

/**
 * Make the transform box's handle entities match `handles`: existing handles
 * are reused by kind and vector, missing ones created, leftovers removed.
 */
function syncTransformHandles(
  ctx: Context,
  transformBoxId: EntityId,
  bounds: BoxBounds,
  handles: TransformHandleDef[],
): void {
  const { rotateZ } = bounds
  const center: Vec2 = [bounds.left + bounds.width / 2, bounds.top + bounds.height / 2]

  // Get existing handles and build a map for reuse
  const existingHandles = getBackrefs(ctx, transformBoxId, TransformHandle, 'transformBox')
  const handleMap = new Map<string, EntityId>()
  for (const handleId of existingHandles) {
    if (!isAlive(ctx, handleId)) continue
    const handle = TransformHandle.read(ctx, handleId)
    const key = `${handle.kind}-${handle.vectorX}-${handle.vectorY}`
    handleMap.set(key, handleId)
  }

  // Track which handles we're using
  const usedHandleIds = new Set<EntityId>()

  // Create or update handles
  for (const def of handles) {
    const key = `${def.kind}-${def.vectorX}-${def.vectorY}`
    let handleId = handleMap.get(key)

    // Calculate rotated position
    const handleCenter: Vec2 = [def.left + def.width / 2, def.top + def.height / 2]
    const rotatedCenter = Vec2.clone(handleCenter)
    Vec2.rotateAround(rotatedCenter, center, rotateZ)
    const finalLeft = rotatedCenter[0] - def.width / 2
    const finalTop = rotatedCenter[1] - def.height / 2

    if (!handleId) {
      handleId = createEntity(ctx)
      addComponent(ctx, handleId, Block)
      addComponent(ctx, handleId, TransformHandle)
      addComponent(ctx, handleId, DragStart)
      addComponent(ctx, handleId, ScaleWithZoom)
    }

    // Set handle parameters from definition
    const block = Block.write(ctx, handleId)
    block.tag = def.tag
    block.position = [finalLeft, finalTop]
    block.size = [def.width, def.height]
    block.rotateZ = def.rotateZ
    block.rank = def.rank

    const handle = TransformHandle.write(ctx, handleId)
    handle.transformBox = transformBoxId
    handle.kind = def.kind
    handle.vectorX = def.vectorX
    handle.vectorY = def.vectorY
    handle.cursorKind = def.cursorKind

    const dragStart = DragStart.write(ctx, handleId)
    dragStart.position = [finalLeft, finalTop]
    dragStart.size = [def.width, def.height]
    dragStart.rotateZ = def.rotateZ

    const swz = ScaleWithZoom.write(ctx, handleId)
    swz.startPosition = [finalLeft, finalTop]
    swz.startSize = [def.width, def.height]
    Vec2.copy(swz.scaleMultiplier, def.scaleMultiplier)
    Vec2.copy(swz.anchor, def.anchor)

    usedHandleIds.add(handleId)
  }

  // Remove unused handles
  for (const handleId of existingHandles) {
    if (!usedHandleIds.has(handleId)) {
      removeEntity(ctx, handleId)
    }
  }
}

/**
 * Hide transform box and handles.
 */
function hideTransformBox(ctx: Context, transformBoxId: EntityId): void {
  if (!hasComponent(ctx, transformBoxId, TransformBox)) return

  if (!hasComponent(ctx, transformBoxId, Opacity)) {
    addComponent(ctx, transformBoxId, Opacity, { value: 0 })
  } else {
    const opacity = Opacity.write(ctx, transformBoxId)
    opacity.value = 0
  }

  const handles = getBackrefs(ctx, transformBoxId, TransformHandle, 'transformBox')

  for (const handleId of handles) {
    if (!isAlive(ctx, handleId)) continue
    if (!hasComponent(ctx, handleId, Opacity)) {
      addComponent(ctx, handleId, Opacity, { value: 0 })
    } else {
      const opacity = Opacity.write(ctx, handleId)
      opacity.value = 0
    }
  }
}

/**
 * Show transform box and handles.
 */
function showTransformBox(ctx: Context, transformBoxId: EntityId): void {
  if (!hasComponent(ctx, transformBoxId, TransformBox)) return

  // Don't show if current selection is not transformable
  const selectedBlocks = selectedBlocksQuery.current(ctx)
  if (selectedBlocks.length === 0) return
  if (selectedBlocks.length === 1) {
    if (getBlockResizeMode(ctx, selectedBlocks[0]) === ResizeMode.GroupOnly) return
  }

  if (hasComponent(ctx, transformBoxId, Opacity)) {
    removeComponent(ctx, transformBoxId, Opacity)
  }

  const handles = getBackrefs(ctx, transformBoxId, TransformHandle, 'transformBox')

  for (const handleId of handles) {
    if (!isAlive(ctx, handleId)) continue
    if (hasComponent(ctx, handleId, Opacity)) {
      removeComponent(ctx, handleId, Opacity)
    }
  }

  // Update transform box to reflect any changes
  updateTransformBox(ctx, transformBoxId)
}

/**
 * Start transform box edit mode.
 */
function startTransformBoxEdit(ctx: Context, transformBoxId: EntityId): void {
  if (hasComponent(ctx, transformBoxId, TransformBox)) {
    const handles = getBackrefs(ctx, transformBoxId, TransformHandle, 'transformBox')
    for (const handleId of handles) {
      removeEntity(ctx, handleId)
    }
  }

  // Mark selected blocks as edited
  for (const blockId of selectedBlocksQuery.current(ctx)) {
    if (!hasComponent(ctx, blockId, Edited)) {
      addComponent(ctx, blockId, Edited, {})
    }
  }
}

/**
 * End transform box edit mode.
 */
function endTransformBoxEdit(ctx: Context): void {
  // Remove edited from blocks
  for (const blockId of editedBlocksQuery.current(ctx)) {
    if (hasComponent(ctx, blockId, Edited)) {
      removeComponent(ctx, blockId, Edited)
    }
  }
}
