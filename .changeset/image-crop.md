---
"@woven-canvas/core": minor
"@woven-canvas/vue": minor
---

Add image cropping. Select an image and use the new crop button in the floating menu to enter crop mode: corner and edge handles crop the image in place, dragging inside the crop slides the image underneath it, Shift keeps the aspect ratio, and the rest of the image shows dimmed while you work. A popup above the crop button has a slider that scales the image inside the crop and a button to finish; Enter, Escape and the crop button finish too.

- `Image` has a new `crop` field, `[left, top, right, bottom]` as fractions of the full image. Existing images default to `[0, 0, 1, 1]`, the whole image.
- Block definitions take a `canCrop` option, on for the built-in `image` block. Any block with the `Image` component can opt in.
- New commands `StartCrop`, `EndCrop` and `ToggleCrop`, with `Enter` and `Escape` bound to `EndCrop` by default, a `TransformBoxState.Cropping` state, and crop helpers (`cropByHandle`, `panCrop`, `scaleCrop`, `getCropScale`, `setCropScale`, `uncrop`, `applyCrop`, `resetCrop`, `isCropping`, `canCropBlock`).
- New Vue components `CropButton` and `CropHandle`. `ImageBlock` renders the crop; a custom `block:image` slot needs to apply `Image.crop` itself to show it.
- New Vue component `MenuPopup`, the small bar that pops up beside a floating menu button for its follow-up controls. The crop button uses it for its scale slider and done, and the text link button's URL popup is now built on it: its `.wov-link-input-container` wrapper is gone. Inside a floating menu a `MenuPopup` renders into the menu's own element (`popupContainer` on the floating menu context), so it moves and fades in with the menu.
- A floating menu button no longer shows its tooltip over its own open popup.
- A transform box is now rebuilt at most once per frame, which fixes duplicated handles when several updates landed in the same frame.
