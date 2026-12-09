// Embed helpers

// Block definition helpers (plugin-specific)
export {
  canBlockCrop,
  canBlockEdit,
  canBlockInteract,
  canBlockRotate,
  canBlockScale,
  getBlockDef,
  getBlockDefs,
  getBlockResizeMode,
} from './blockDefs'
// AABB computation
export { computeAabb } from './computeAabb'
// Block creation
export { type CreateBlockInput, createBlock } from './createBlock'
// Image crop helpers
export {
  applyCrop,
  type CropByHandleOptions,
  type CropGeometry,
  type CropRect,
  type CropResult,
  canCropBlock,
  cropByHandle,
  getCropScale,
  isCropping,
  isFullCrop,
  MIN_CROP_SIZE,
  panCrop,
  resetCrop,
  scaleCrop,
  setCropScale,
  uncrop,
} from './crop'
export { detectEmbedProvider, resolveEmbedUrl, validateEmbedUrl } from './embed'
// Frame helpers
export { findFrameAtPoint } from './findFrameAtPoint'
// Held state helpers
export { isHeldByRemote } from './held'
// Hierarchy helpers
export {
  cascadeDelete,
  filterRoots,
  getChildren,
  getDescendants,
  getWorldPosition,
  isAncestor,
  worldToLocal,
} from './hierarchy'
// Intersection helpers
export {
  getTopmostBlockAtPoint,
  intersectAabb,
  intersectPoint,
} from './intersect'
export { intersectCapsule } from './intersectCapsule'
// Layer rank resolution (shared by intersect + vue sort)
export { isLayerInteractive, resolveLayerRank } from './layerRank'
// Ref field helpers
export {
  convertRefsToUuids,
  getEntityUuid,
  getRefFieldNames,
  resolveRefFields,
} from './ref'
// Selection helpers
export { deselectAll, deselectBlock, selectAll, selectBlock } from './select'
// Block sort helpers
export { compareBlockOrder, type SortableBlock } from './sortBlocks'

// User helpers
export { getMyUserEntityId } from './user'
export { generateUuidBySeed } from './uuid'
