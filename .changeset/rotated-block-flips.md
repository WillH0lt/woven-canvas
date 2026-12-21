---
"@woven-canvas/core": patch
---

Fix `Block.getUvToWorldMatrix()` for rotated blocks flipped horizontally or vertically so transformed points match `Block.uvToWorld()`.
