# @woven-canvas/vue

## 2.1.1

### Patch Changes

- 4c5c05e: Require `@woven-ecs/canvas-store` ^3.0.1 so initial snapshots run component and singleton migrations even when local persistence is disabled.
- Updated dependencies [4c5c05e]
- Updated dependencies [4c5c05e]
  - @woven-canvas/core@2.1.1

## 2.1.0

### Minor Changes

- 890b56e: Add image cropping. Select an image and use the new crop button in the floating menu to enter crop mode: corner and edge handles crop the image in place, dragging inside the crop slides the image underneath it, Shift keeps the aspect ratio, and the rest of the image shows dimmed while you work. A popup above the crop button has a slider that scales the image inside the crop and a button to finish; Enter, Escape and the crop button finish too.
  - `Image` has a new `crop` field, `[left, top, right, bottom]` as fractions of the full image. Existing images default to `[0, 0, 1, 1]`, the whole image.
  - Block definitions take a `canCrop` option, on for the built-in `image` block. Any block with the `Image` component can opt in.
  - New commands `StartCrop`, `EndCrop` and `ToggleCrop`, with `Enter` and `Escape` bound to `EndCrop` by default, a `TransformBoxState.Cropping` state, and crop helpers (`cropByHandle`, `panCrop`, `scaleCrop`, `getCropScale`, `setCropScale`, `uncrop`, `applyCrop`, `resetCrop`, `isCropping`, `canCropBlock`).
  - New Vue components `CropButton` and `CropHandle`. `ImageBlock` renders the crop; a custom `block:image` slot needs to apply `Image.crop` itself to show it.
  - New Vue component `MenuPopup`, the small bar that pops up beside a floating menu button for its follow-up controls. The crop button uses it for its scale slider and done, and the text link button's URL popup is now built on it: its `.wov-link-input-container` wrapper is gone. Inside a floating menu a `MenuPopup` renders into the menu's own element (`popupContainer` on the floating menu context), so it moves and fades in with the menu.
  - A floating menu button no longer shows its tooltip over its own open popup.
  - A transform box is now rebuilt at most once per frame, which fixes duplicated handles when several updates landed in the same frame.

### Patch Changes

- Updated dependencies [890b56e]
  - @woven-canvas/core@2.1.0

## 2.0.4

### Patch Changes

- bfc186c: Pass the canvas's `AssetManager` as a third argument to `ready`, and add a `loaded` event that fires once the document has loaded and the loading overlay lifts. UI rendered outside the canvas can now upload assets and wait for the document without reaching into the in-canvas context.

## 2.0.3

### Patch Changes

- 07ba2f3: Return null from component hooks when an entity is deleted before Vue mounts or updates its subscriptions. A stale entity ID no longer throws or prevents subscriptions for other selected entities.

## 2.0.2

### Patch Changes

- 4c4acc9: Keep the last valid component snapshot in useQuery when a removal notification arrives before the ECS query's membership update. The query continues to own row removal and subscription cleanup. This prevents null-reference errors in synchronous query consumers during Undo and remote edits, while preserving normal updates and remove/re-add behavior without changing ECS timing or allocating additional state.

## 2.0.1

### Patch Changes

- 8d8a719: Release the canvas-store 3 credential-provider migration as 2.0.1 because npm
  reserves the previously published 2.0.0 version. No additional runtime changes.

## 2.0.0

### Major Changes

- c849539: Upgrade to `@woven-ecs/canvas-store` 3. WebSocket authentication now uses
  `getCredentials: async () => ({ token, expiresAt })` instead of `token` and
  `store.setToken()`. The store handles credential refresh and retries; `expiresAt`
  is optional and uses Unix seconds. Update applications using the removed API
  and install canvas-store 3 alongside the Vue package.

### Patch Changes

- Updated dependencies [c849539]
  - @woven-canvas/core@2.0.0
  - @woven-canvas/plugin-arrows@2.0.0
  - @woven-canvas/plugin-canvas-controls@2.0.0
  - @woven-canvas/plugin-eraser@2.0.0
  - @woven-canvas/plugin-pen@2.0.0
  - @woven-canvas/plugin-tapes@2.0.0

## 1.7.6

### Patch Changes

- 77db329: Use standard block placement when creating images so dropped images join the frame under their center and trigger application layer assignment. Preserve image size and world position while assigning the normal stacking rank.

## 1.7.5

### Patch Changes

- 10d4b07: Distinguish locally saved assets with `UploadState.CompleteLocal` (`complete-local`).
  Providers can declare `storage: 'local' | 'remote'`, defaulting to remote.
  LocalAssetProvider declares local storage. Vue selects the matching state
  after successful uploads, including resumed uploads. Upload results and
  AssetManager's completion callbacks are unchanged.
  Other providers continue to complete as `complete` by default. Local images remain
  renderable while applications can require `complete` before publishing.

  Consumers reading numeric ECS enum values must update their mapping: adding
  `complete-local` shifts the indices of `failed`, `pending`, and `uploading`.

- Updated dependencies [10d4b07]
  - @woven-canvas/core@1.3.4
  - @woven-canvas/asset-sync@1.0.9

## 1.7.4

### Patch Changes

- 77330e2: Prevent native canvas drags from interrupting drawing and activating the image drop zone. Preserve text editing and external image drops, clamp unmatched drag leaves, and clear the overlay after cancelled or interrupted drags.

## 1.7.3

### Patch Changes

- 211858f: Depend on `@woven-ecs/core` ^1.0.7, which preserves the entity generation across ID reclaim so stale `field.ref()` values no longer resolve to the entity that reuses the ID.
- 04494fe: Preserve image proportions when dropping files or using the image tool, including with grid snapping enabled. Scale both dimensions uniformly without rounding, and snap only the image's position.
- Updated dependencies [211858f]
- Updated dependencies [13600e2]
  - @woven-canvas/core@1.3.3
  - @woven-canvas/plugin-canvas-controls@1.1.1

## 1.7.2

### Patch Changes

- e06ccb5: Fix text blocks creeping by a fraction of a pixel every time formatting (highlight, bold, italic, marks) was applied to a selected block. `computeBlockDimensions` mixed a sub-pixel rect center with integer `offsetWidth`/`offsetHeight`; it now uses the fractional computed size.

## 1.7.1

### Patch Changes

- ac6aec0: Draw a white halo under the drag, resize, rotate and crosshair cursors (and widen the hand cursor's halo) so they stay visible over dark backgrounds
- Updated dependencies [ac6aec0]
  - @woven-canvas/core@1.3.2

## 1.7.0

### Minor Changes

- 0354e72: The font-size menu can work in a unit other than stored px, for canvases whose page is bigger than screen scale. On a print-pixel page where body text is stored as 100px, every number in the menu reads inflated — presets running 67 / 100 / 167 / 400, and `400` in the custom box for what a person thinks of as 96pt. `TextFontSizeButton` now takes `pxPerUnit`, and multiplies by it on the way to the text:

  ```vue
  <!-- menu reads 16 / 24 / 40 / 96; text is written as 67 / 100 / 167 / 400 px -->
  <TextFontSizeButton :entity-ids="entityIds" :px-per-unit="100 / 24" />
  ```

  Presets, the custom box, and the steppers all work in menu units; preset matching tolerates the rounding the unit round-trip introduces. Stored sizes are untouched — the conversion happens on display and on the way in, so existing text keeps whatever `fontSizePx` it already had.

  `TextButtonGroup` forwards `pxPerUnit` to the button it renders, so an app can set the unit without rebuilding the whole text strip, and it is exported from the package root now. The `button:text` slot passes `showVerticalAlign` alongside `entityIds` — overriding that slot previously dropped the vertical-align button, since the flag it depends on wasn't reachable from outside.

  `FontSizeOption` drops `displayValue`, leaving `{ label, value }`. It only controlled the size a preset's own label is drawn at in the menu — a preview of where that size sits in the ladder — which is derivable from the values themselves, so requiring it of every caller was busywork and let a hand-set row drift out of step with the rest. Previews are now interpolated between the ladder's smallest and largest values on a log scale, since sizes grow multiplicatively and a linear map bunches the small end against the floor. Two consequences: passing `displayValue` is now a type error (it was introduced one release ago, in 1.6.1), and the built-in ladder's previews shift by a pixel on one row, to `10 / 12 / 15 / 20` from `10 / 12 / 16 / 20`.

## 1.6.1

### Patch Changes

- 74c7d56: `TextFontSizeButton` now takes a `sizeOptions` prop, so the Small / Medium / Large / Huge ladder is no longer hardcoded. The built-in values are tuned for text defaulting to 24px, which reads as almost nothing on a canvas working at another page scale — previously the only way out was to fork the component. The default ladder is exported as `DEFAULT_FONT_SIZE_OPTIONS` (with a `FontSizeOption` type) so an app can rebase it while keeping woven's relative ratios:

  ```ts
  const scale = 100 / 24;
  const sizeOptions = DEFAULT_FONT_SIZE_OPTIONS.map((o) => ({
    ...o,
    value: Math.round(o.value * scale),
  }));
  ```

## 1.6.0

### Minor Changes

- c698c44: Upgrade `@woven-ecs/canvas-store` from `^1.4.1` to `^2.0.1`. Because it is a peer dependency of `@woven-canvas/vue`, consumers must install `@woven-ecs/canvas-store@^2` alongside this release.

  The 2.0 release fixes silent data loss when a sync socket drops mid-flight. Previously, document patches that had been sent but not yet acknowledged were discarded on reconnect — they lived only in the in-flight map, which `flush()` had already drained out of the send buffer and which the `reconnect` frame never carried. Worse than one lost edit, the ECS adapter had already advanced its `prevState` optimistically, so every later edit to that component went out as a partial diff against a key the server had never seen; an entity whose create was lost this way could never be recovered. In-flight patches now fold back into the offline buffer, persist to IndexedDB, and replay on the next connect, making document delivery at-least-once.

  No API surface changed, and no `@woven-canvas` code needed updating.

- 434f131: Add up/down steppers to the custom font-size box in the text menu. Clicking an arrow — or pressing ArrowUp / ArrowDown in the box — changes the size by 1px and applies it right away, starting from whatever the box shows so an uncommitted entry is picked up. Stepping down stops at 1px.

### Patch Changes

- 434f131: Fix the custom font-size box in the text menu destroying the text it was meant to resize. Its keystrokes reached the canvas keybinds, so Backspace — editing `24` down to `2` on the way to `28` — fired `RemoveSelected` and deleted the selected block; the dropdown now stops keydown propagation like the link input does. The box also applied the font on every keystroke, so that same `2` briefly set a 2px font; it now commits once on Enter or blur, and an unusable entry reverts to the applied size.
- Updated dependencies [c698c44]
  - @woven-canvas/core@1.3.0

## 1.5.0

### Minor Changes

- fe17725: Images can now have their aspect ratio unlocked. Selecting an image reveals an aspect lock toggle in the floating menu (`AspectLockButton`, overridable via the `button:image` slot). Unlocking sets `resizeMode` to `ResizeMode.Free` on the block, which swaps its scale handles for stretch handles so width and height drag independently; locking clears the override so the block follows its block def again. The state lives on the block, so it persists and syncs.

  `MenuButton` now keeps its tooltip in sync when its `title` changes while the pointer is still over it. The text was previously captured on mouseenter, so a button that relabelled itself on click kept showing the old label until the pointer left and came back.

## 1.4.0

### Minor Changes

- f411c0b: Add a block operations (…) button to the floating menu with duplicate, bring forward, send backward, and delete actions
  - New `showOperations` block def option (default `true`) shows the button on the right side of the floating menu; set it to `false` on a block def to opt out. The button is hidden when any selected block opts out.
  - The `DuplicateSelected` command now has a handler: it clones the selection in place (clones keep connector attachments) and offsets the still-selected originals by one grid cell.
  - Fixed a latent double-offset bug in clone handling: when a selection contained both a parent and its child, the child's clone was offset twice (its position is parent-relative). Clone offsets now apply only to roots of the cloned set, via the new `filterRoots` helper.
  - New `BlockOperationsButton` component exported from `@woven-canvas/vue`; override it via the `button:operations` slot on `FloatingMenuBar`

### Patch Changes

- Updated dependencies [f411c0b]
  - @woven-canvas/core@1.1.0

## 1.3.0

### Minor Changes

- f91b7f9: Keep the loading overlay up until the document has loaded.

  Bumps `@woven-ecs/canvas-store` to `^1.4.1` and uses its new `synced` signal: the `WovenCanvas` loading overlay now stays visible while connected and awaiting the server's first sync, instead of clearing as soon as the store finishes initializing. It clears on the first sync, immediately for a local-only/seeded store, or when offline (so the user can work offline rather than spin forever). Customize via the `loading` slot.

### Patch Changes

- Updated dependencies [f91b7f9]
  - @woven-canvas/core@1.0.13

## 1.2.1

### Patch Changes

- 9caa3f6: Require `@woven-ecs/canvas-store` `^1.3.1`, which fixes documents sometimes loading blank after an interrupted or laggy initial sync (the resume cursor could advance ahead of applied document state, or on ephemeral acks, so a reload/reconnect mid-load fetched an empty diff).
- Updated dependencies [9caa3f6]
  - @woven-canvas/core@1.0.12

## 1.2.0

### Minor Changes

- 573c0dd: Let host apps add custom TipTap marks to text blocks

  `TextEditingOptions` gains an `extensions` field — extra TipTap extensions (typically marks) registered both in the live editor schema and in the parser used for selected-but-not-editing blocks, so app-defined marks survive batch edits instead of being stripped:

  ```ts
  <WovenCanvas :text-options="{ extensions: [Highlight.configure({ multicolor: true })] }" />
  ```

  Drive them generically via `useTextFormatting`, which now exposes:
  - `commands.setMark(type, attrs?)` / `commands.unsetMark(type)` — apply/clear a mark by name, working in both edit mode (TipTap selection) and batch mode (HTML rewrite across selected blocks), like `setColor`.
  - `getMarkAttrs(type)` — read a mark's attributes on the current selection / selected blocks (null if absent or mixed); reactive, call inside a `computed`.

  woven-canvas stays formatting-agnostic — apps register the mark and drive it by name (e.g. a text-highlight color via a `highlight` mark). Internally the batch controller's HTML helpers were refactored to pure JSON-doc transforms with a single parse/serialize boundary, so the extension list is no longer threaded through every helper.

## 1.1.0

### Minor Changes

- 2b8d913: Add `autoRender` prop and exposed `render()` method to `WovenCanvas`

  `WovenCanvas` drives itself with an internal `requestAnimationFrame` loop by default. Set `:auto-render="false"` to own the loop yourself — the component then schedules no frames, and you advance each cycle by calling the exposed `render()` method via a template ref. The prop is reactive, so flipping it back to `true` resumes the internal loop.

  This is intended for headless / offscreen rendering (e.g. server-side page capture), where a continuous loop is wasteful and, with a WebGPU `render-layer`, an on-screen present can race a GPU readback — owning the loop lets you step until content has settled, stop, then read pixels back with nothing presenting mid-capture.

## 1.0.17

### Patch Changes

- b1c7434: Update `@woven-ecs/canvas-store` to ^1.3.0 (server-rollback recovery / reverse resync).
- Updated dependencies [b1c7434]
  - @woven-canvas/core@1.0.11

## 1.0.16

### Patch Changes

- 6f5d755: Update `@woven-ecs/canvas-store` to ^1.2.0
- d8ea969: Resume pending asset uploads when connectivity is regained, not just on the next load. `AssetManager.resumePendingUploads()` is now idempotent (skips in-flight uploads, reuses existing blob URLs) and resets each job's retry budget, and `WovenCanvas` calls it whenever it transitions back online. So an image queued while offline — or one that exhausted its retries during a long outage — uploads as soon as there's a connection instead of waiting for a reload.
- Updated dependencies [6f5d755]
- Updated dependencies [d8ea969]
  - @woven-canvas/core@1.0.10
  - @woven-canvas/asset-sync@1.0.8

## 1.0.15

### Patch Changes

- e7bc435: Add a `createBlock` core helper and `PlaceBlockEvent` command so plugins can spawn and place a block in one call — core parents it to the frame under its position, and other plugins (e.g. a paged-document layer system) can react to attach per-block state. Built-in placement systems and the pen plugin now route through it. Asset resolution gains a `ResolveDimensions` argument on `AssetProvider.resolveUrl`/`AssetManager.getDisplayUrl` so resizing CDN providers can return an appropriately sized variant, with image and tape blocks requesting device-pixel render sizes that only ever grow.
- Updated dependencies [e7bc435]
- Updated dependencies [561a703]
  - @woven-canvas/asset-sync@1.0.7
  - @woven-canvas/core@1.0.9
  - @woven-canvas/plugin-pen@1.0.7

## 1.0.14

### Patch Changes

- 566fba4: Add a Layer z-order system (named layers with per-layer rank, lock, and hide folded into the shared block sort and hit-testing), configurable per-canvas text editing options (`textOptions` prop to toggle links and underline) with creation defaults, and reject non-finite pen stroke samples so strokes no longer spring a stray vertex at the world origin on reload.
- Updated dependencies [566fba4]
  - @woven-canvas/core@1.0.8
  - @woven-canvas/plugin-pen@1.0.6

## 1.0.13

### Patch Changes

- dbb05a6: Add polygon hit geometry with even-odd containment and capsule intersection, pen presets, and related pen tool improvements
- Updated dependencies [dbb05a6]
  - @woven-canvas/asset-sync@1.0.6
  - @woven-canvas/core@1.0.7
  - @woven-canvas/math@1.0.4
  - @woven-canvas/plugin-pen@1.0.5

## 1.0.12

### Patch Changes

- 7fb6351: readonly state and bug fixes
- Updated dependencies [7fb6351]
  - @woven-canvas/asset-sync@1.0.5
  - @woven-canvas/core@1.0.6

## 1.0.11

### Patch Changes

- 38f8455: Added frames
- 5f5300f: shape drawing and arrow bug fixing
- Updated dependencies [38f8455]
- Updated dependencies [5f5300f]
  - @woven-canvas/plugin-canvas-controls@1.0.6
  - @woven-canvas/plugin-arrows@1.0.5
  - @woven-canvas/plugin-tapes@1.0.4
  - @woven-canvas/plugin-pen@1.0.4
  - @woven-canvas/core@1.0.5

## 1.0.10

### Patch Changes

- 3ef22ce: patch
- ec755ea: initialize default font

## 1.0.9

### Patch Changes

- 9021855: track default font

## 1.0.8

### Patch Changes

- ba61fc2: Improved text handling
  - Added `useClipboard` composable to handle clipboard operations for the canvas.
  - Implemented serialization and deserialization of selected blocks for clipboard use.
  - Introduced `useKeyboardAvoidance` to manage camera position when the mobile keyboard opens.
  - Created `DoubleClickState` singleton to track double-click actions and manage block placement.
  - Added `doubleClickCreateSystem` to place blocks on double-click events.
  - Enhanced text handling with `plainTextToHtml` utility for converting plain text to HTML.
  - Updated various components to use consistent single quotes for string literals.
  - Refactored existing code for improved readability and maintainability.

- Updated dependencies [ba61fc2]
  - @woven-canvas/plugin-selection@1.0.5

## 1.0.7

### Patch Changes

- 0b828ff: fix changesets release
- Updated dependencies [0b828ff]
  - @woven-canvas/asset-sync@1.0.4
  - @woven-canvas/core@1.0.4
  - @woven-canvas/math@1.0.3
  - @woven-canvas/plugin-arrows@1.0.4
  - @woven-canvas/plugin-canvas-controls@1.0.5
  - @woven-canvas/plugin-eraser@1.0.3
  - @woven-canvas/plugin-pen@1.0.3
  - @woven-canvas/plugin-selection@1.0.4
  - @woven-canvas/plugin-tapes@1.0.3

## 1.0.6

### Patch Changes

- 3fb7ea6: syncing versions
- Updated dependencies [3fb7ea6]
  - @woven-canvas/plugin-canvas-controls@1.0.4
  - @woven-canvas/asset-sync@1.0.3
  - @woven-canvas/core@1.0.3
  - @woven-canvas/math@1.0.2
  - @woven-canvas/plugin-arrows@1.0.3
  - @woven-canvas/plugin-eraser@1.0.2
  - @woven-canvas/plugin-pen@1.0.2
  - @woven-canvas/plugin-selection@1.0.3
  - @woven-canvas/plugin-tapes@1.0.2
