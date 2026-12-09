import {
  Aabb,
  addComponent,
  Block,
  type Context,
  createEntity,
  Editor,
  Image,
  Intersect,
  removeComponent,
} from '@woven-canvas/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AddTransformBox,
  EndCrop,
  HideTransformBox,
  RemoveTransformBox,
  ShowTransformBox,
  StartCrop,
  ToggleCrop,
} from '../../../src/commands'
import { Selected, TransformBox } from '../../../src/components'
import { deselectBlock, selectBlock } from '../../../src/helpers'
import { TransformBoxStateSingleton } from '../../../src/singletons'
import { TransformBoxState } from '../../../src/types'
import { createBlock, createPointerSimulator, simulateKeyDown, simulateKeyUp, simulateMouseMove } from '../../testUtils'

// Pointer simulator for consistent pointer events
const pointer = createPointerSimulator()

describe('CaptureTransformBox', () => {
  let editor: Editor
  let domElement: HTMLDivElement

  beforeEach(async () => {
    // Create a fresh DOM element for each test to ensure clean listener state
    domElement = document.createElement('div')
    document.body.appendChild(domElement)

    pointer.reset()
    editor = new Editor(domElement, {})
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

  describe('state machine initialization', () => {
    it('should start in None state', async () => {
      let state: string | undefined

      editor.nextTick((ctx) => {
        state = TransformBoxStateSingleton.read(ctx).state
      })

      await editor.tick()
      expect(state).toBe(TransformBoxState.None)
    })
  })

  describe('selection changes', () => {
    it('should transition to Idle when a block is selected', async () => {
      let state: string | undefined
      let entityId: number | undefined

      // Create a block (not selected)
      editor.nextTick((ctx) => {
        entityId = createBlock(ctx, { selected: false })
      })

      await editor.tick()

      // Directly add Selected component to simulate selection
      editor.nextTick((ctx) => {
        selectBlock(ctx, entityId!)
      })

      await editor.tick()

      // CaptureTransformBox should detect the selection change via query tracking
      editor.nextTick((ctx) => {
        state = TransformBoxStateSingleton.read(ctx).state
      })

      await editor.tick()
      expect(state).toBe(TransformBoxState.Idle)
    })

    it('should spawn AddTransformBox when selection is added', async () => {
      let commandSpawned = false
      let entityId: number | undefined

      // Create a block (not selected)
      editor.nextTick((ctx) => {
        entityId = createBlock(ctx, { selected: false })
      })

      await editor.tick()

      // Directly add Selected component
      editor.nextTick((ctx) => {
        selectBlock(ctx, entityId!)
      })

      await editor.tick()

      // Check if command was spawned
      editor.nextTick((ctx) => {
        commandSpawned = AddTransformBox.didSpawnLastFrame(ctx)
      })

      await editor.tick()
      expect(commandSpawned).toBe(true)
    })

    it('should transition back to None when selection is cleared', async () => {
      let state: string | undefined
      let entityId: number | undefined

      // Create and select a block
      editor.nextTick((ctx) => {
        entityId = createBlock(ctx, { selected: true })
      })

      await editor.tick()

      // Verify it's in Idle state
      editor.nextTick((ctx) => {
        state = TransformBoxStateSingleton.read(ctx).state
      })
      await editor.tick()
      expect(state).toBe(TransformBoxState.Idle)

      // Remove selection
      editor.nextTick((ctx) => {
        removeComponent(ctx, entityId!, Selected)
      })

      await editor.tick()

      // Check the transform box state is back to None
      editor.nextTick((ctx) => {
        state = TransformBoxStateSingleton.read(ctx).state
      })

      await editor.tick()
      expect(state).toBe(TransformBoxState.None)
    })

    it('should spawn RemoveTransformBox when selection is cleared', async () => {
      let commandSpawned = false
      let entityId: number | undefined

      // Create and select a block
      editor.nextTick((ctx) => {
        entityId = createBlock(ctx, { selected: true })
      })

      await editor.tick()

      // Remove selection
      editor.nextTick((ctx) => {
        removeComponent(ctx, entityId!, Selected)
      })

      await editor.tick()

      // Check if RemoveTransformBox command was spawned
      editor.nextTick((ctx) => {
        commandSpawned = RemoveTransformBox.didSpawnLastFrame(ctx)
      })

      await editor.tick()
      expect(commandSpawned).toBe(true)
    })
  })

  describe('pointer interactions in Idle state', () => {
    it('should spawn HideTransformBox on pointerDown', async () => {
      let commandSpawned = false

      // Create and select a block
      editor.nextTick((ctx) => {
        createBlock(ctx, { selected: true })
      })

      await editor.tick()

      // Pointer down
      simulateMouseMove(150, 150)
      pointer.pointerDown(domElement, 150, 150)
      await editor.tick()

      // Check if HideTransformBox command was spawned
      editor.nextTick((ctx) => {
        commandSpawned = HideTransformBox.didSpawnLastFrame(ctx)
      })

      await editor.tick()
      expect(commandSpawned).toBe(true)
    })

    it('should spawn ShowTransformBox on pointerUp', async () => {
      let commandSpawned = false

      // Create and select a block
      editor.nextTick((ctx) => {
        createBlock(ctx, { selected: true })
      })

      await editor.tick()

      // Pointer down then up
      simulateMouseMove(150, 150)
      pointer.pointerDown(domElement, 150, 150)
      await editor.tick()

      pointer.pointerUp(150, 150)
      await editor.tick()

      // Check if ShowTransformBox command was spawned
      editor.nextTick((ctx) => {
        commandSpawned = ShowTransformBox.didSpawnLastFrame(ctx)
      })

      await editor.tick()
      expect(commandSpawned).toBe(true)
    })
  })

  describe('multi-selection', () => {
    it('should transition to Idle with multiple blocks selected', async () => {
      let state: string | undefined

      // Create and select two blocks
      editor.nextTick((ctx) => {
        createBlock(ctx, {
          position: [100, 100],
          size: [50, 50],
          rank: 'a',
          selected: true,
        })
        createBlock(ctx, {
          position: [200, 100],
          size: [50, 50],
          rank: 'b',
          selected: true,
        })
      })

      await editor.tick()

      // Check the transform box state
      editor.nextTick((ctx) => {
        state = TransformBoxStateSingleton.read(ctx).state
      })

      await editor.tick()
      expect(state).toBe(TransformBoxState.Idle)
    })

    it('should update transform box when adding to selection', async () => {
      let state: string | undefined
      let entity2: number | undefined

      // Create two blocks, select only the first
      editor.nextTick((ctx) => {
        createBlock(ctx, {
          position: [100, 100],
          size: [50, 50],
          rank: 'a',
          selected: true,
        })
        entity2 = createBlock(ctx, {
          position: [200, 100],
          size: [50, 50],
          rank: 'b',
          selected: false,
        })
      })

      await editor.tick()

      // Verify it's in Idle state
      editor.nextTick((ctx) => {
        state = TransformBoxStateSingleton.read(ctx).state
      })
      await editor.tick()
      expect(state).toBe(TransformBoxState.Idle)

      // Add second block to selection
      editor.nextTick((ctx) => {
        selectBlock(ctx, entity2!)
      })

      await editor.tick()

      // Still in Idle state
      editor.nextTick((ctx) => {
        state = TransformBoxStateSingleton.read(ctx).state
      })

      await editor.tick()
      expect(state).toBe(TransformBoxState.Idle)
    })
  })

  describe('editing state', () => {
    it('should transition to Editing when clicking transform box with editable block', async () => {
      let state: string | undefined
      let transformBoxEntityId: number | undefined

      // Create and select a block with a tag (editable)
      editor.nextTick((ctx) => {
        createBlock(ctx, { tag: 'text', selected: true })
      })

      await editor.tick()

      // Verify it's in Idle state
      editor.nextTick((ctx) => {
        state = TransformBoxStateSingleton.read(ctx).state
      })
      await editor.tick()
      expect(state).toBe(TransformBoxState.Idle)

      // Create a transform box entity that will be intersected
      editor.nextTick((ctx) => {
        transformBoxEntityId = createEntity(ctx)
        addComponent(ctx, transformBoxEntityId, TransformBox, {})
        addComponent(ctx, transformBoxEntityId, Block, {
          position: [95, 95],
          size: [110, 110],
          rank: 'z',
        })
        addComponent(ctx, transformBoxEntityId, Aabb, {})
        // Add to intersect list so click handler sees it
        Intersect.setAll(ctx, [transformBoxEntityId])
      })

      await editor.tick()

      // Simulate a click event on the transform box
      simulateMouseMove(150, 150)
      pointer.pointerDown(domElement, 150, 150)
      await editor.tick()

      pointer.pointerUp(150, 150)
      await editor.tick()

      // Check the transform box state - should transition to Editing
      editor.nextTick((ctx) => {
        state = TransformBoxStateSingleton.read(ctx).state
      })

      await editor.tick()
      expect(state).toBe(TransformBoxState.Editing)
    })
  })

  describe('non-editable blocks', () => {
    it('should not transition to Editing when block has no tag', async () => {
      let state: string | undefined
      let transformBoxEntityId: number | undefined

      // Create and select a block without a tag (not editable)
      editor.nextTick((ctx) => {
        createBlock(ctx, { tag: '', selected: true })
      })

      await editor.tick()

      // Create transform box entity
      editor.nextTick((ctx) => {
        transformBoxEntityId = createEntity(ctx)
        addComponent(ctx, transformBoxEntityId, TransformBox, {})
        addComponent(ctx, transformBoxEntityId, Block, {
          position: [95, 95],
          size: [110, 110],
          rank: 'z',
        })
        addComponent(ctx, transformBoxEntityId, Aabb, {})
        Intersect.setAll(ctx, [transformBoxEntityId])
      })

      await editor.tick()

      // Click on transform box
      simulateMouseMove(150, 150)
      pointer.pointerDown(domElement, 150, 150)
      await editor.tick()

      pointer.pointerUp(150, 150)
      await editor.tick()

      // Check the transform box state - should stay in Idle, not Editing
      editor.nextTick((ctx) => {
        state = TransformBoxStateSingleton.read(ctx).state
      })

      await editor.tick()
      expect(state).toBe(TransformBoxState.Idle)
    })
  })

  describe('crop mode', () => {
    function createImage(ctx: Context, selected = true): number {
      const entityId = createBlock(ctx, { tag: 'image', selected })
      addComponent(ctx, entityId, Image, {})
      return entityId
    }

    async function readState(): Promise<string | undefined> {
      let state: string | undefined
      editor.nextTick((ctx) => {
        state = TransformBoxStateSingleton.read(ctx).state
      })
      await editor.tick()
      return state
    }

    /** Put a transform box under the pointer, so clicks land on it. */
    async function placeTransformBoxUnderPointer(): Promise<void> {
      editor.nextTick((ctx) => {
        const transformBoxId = createEntity(ctx)
        addComponent(ctx, transformBoxId, TransformBox, {})
        addComponent(ctx, transformBoxId, Block, {
          position: [95, 95],
          size: [110, 110],
          rank: 'z',
        })
        addComponent(ctx, transformBoxId, Aabb, {})
        Intersect.setAll(ctx, [transformBoxId])
      })
      await editor.tick()
    }

    async function click(): Promise<void> {
      simulateMouseMove(150, 150)
      pointer.pointerDown(domElement, 150, 150)
      await editor.tick()
      pointer.pointerUp(150, 150)
      await editor.tick()
    }

    it('should enter crop mode on StartCrop when an image is selected', async () => {
      editor.nextTick((ctx) => {
        createImage(ctx)
      })
      await editor.tick()
      expect(await readState()).toBe(TransformBoxState.Idle)

      editor.nextTick((ctx) => {
        StartCrop.spawn(ctx)
      })
      await editor.tick()

      expect(await readState()).toBe(TransformBoxState.Cropping)
    })

    it('should ignore StartCrop when the selection cannot be cropped', async () => {
      editor.nextTick((ctx) => {
        createBlock(ctx, { tag: 'text', selected: true })
      })
      await editor.tick()

      editor.nextTick((ctx) => {
        StartCrop.spawn(ctx)
      })
      await editor.tick()

      expect(await readState()).toBe(TransformBoxState.Idle)
    })

    it('should ignore StartCrop when more than one image is selected', async () => {
      editor.nextTick((ctx) => {
        createImage(ctx)
        createImage(ctx)
      })
      await editor.tick()

      editor.nextTick((ctx) => {
        StartCrop.spawn(ctx)
      })
      await editor.tick()

      expect(await readState()).toBe(TransformBoxState.Idle)
    })

    it('should toggle crop mode on ToggleCrop', async () => {
      editor.nextTick((ctx) => {
        createImage(ctx)
      })
      await editor.tick()

      editor.nextTick((ctx) => {
        ToggleCrop.spawn(ctx)
      })
      await editor.tick()
      expect(await readState()).toBe(TransformBoxState.Cropping)

      editor.nextTick((ctx) => {
        ToggleCrop.spawn(ctx)
      })
      await editor.tick()
      expect(await readState()).toBe(TransformBoxState.Idle)
    })

    it('should leave crop mode on EndCrop', async () => {
      editor.nextTick((ctx) => {
        createImage(ctx)
      })
      await editor.tick()

      // Outside crop mode there is nothing to end
      editor.nextTick((ctx) => {
        EndCrop.spawn(ctx)
      })
      await editor.tick()
      expect(await readState()).toBe(TransformBoxState.Idle)

      editor.nextTick((ctx) => {
        StartCrop.spawn(ctx)
      })
      await editor.tick()
      expect(await readState()).toBe(TransformBoxState.Cropping)

      editor.nextTick((ctx) => {
        EndCrop.spawn(ctx)
      })
      await editor.tick()
      expect(await readState()).toBe(TransformBoxState.Idle)
    })

    it('should leave crop mode with Enter or Escape, and never enter it from the keyboard', async () => {
      async function press(code: string): Promise<void> {
        simulateKeyDown(domElement, code)
        await editor.tick()
        simulateKeyUp(domElement, code)
        await editor.tick()
      }

      async function startCrop(): Promise<void> {
        editor.nextTick((ctx) => {
          StartCrop.spawn(ctx)
        })
        await editor.tick()
      }

      editor.nextTick((ctx) => {
        createImage(ctx)
      })
      await editor.tick()

      // Neither key starts a crop, and the selection is left alone
      await press('Enter')
      expect(await readState()).toBe(TransformBoxState.Idle)
      await press('Escape')
      expect(await readState()).toBe(TransformBoxState.Idle)

      await startCrop()
      expect(await readState()).toBe(TransformBoxState.Cropping)
      await press('Enter')
      expect(await readState()).toBe(TransformBoxState.Idle)

      await startCrop()
      expect(await readState()).toBe(TransformBoxState.Cropping)
      await press('Escape')
      expect(await readState()).toBe(TransformBoxState.Idle)
    })

    it('should leave crop mode when the selection is cleared', async () => {
      let entityId: number | undefined

      editor.nextTick((ctx) => {
        entityId = createImage(ctx)
      })
      await editor.tick()

      editor.nextTick((ctx) => {
        StartCrop.spawn(ctx)
      })
      await editor.tick()
      expect(await readState()).toBe(TransformBoxState.Cropping)

      editor.nextTick((ctx) => {
        deselectBlock(ctx, entityId!)
      })
      await editor.tick()

      expect(await readState()).toBe(TransformBoxState.None)
    })

    it('should keep cropping when another image is selected instead', async () => {
      let firstId: number | undefined
      let secondId: number | undefined

      editor.nextTick((ctx) => {
        firstId = createImage(ctx)
        secondId = createImage(ctx, false)
      })
      await editor.tick()

      editor.nextTick((ctx) => {
        StartCrop.spawn(ctx)
      })
      await editor.tick()

      editor.nextTick((ctx) => {
        deselectBlock(ctx, firstId!)
        selectBlock(ctx, secondId!)
      })
      await editor.tick()

      expect(await readState()).toBe(TransformBoxState.Cropping)
    })

    it('should fall back to Idle when a block that cannot be cropped is selected instead', async () => {
      let imageId: number | undefined
      let textId: number | undefined

      editor.nextTick((ctx) => {
        imageId = createImage(ctx)
        textId = createBlock(ctx, { tag: 'text', selected: false })
      })
      await editor.tick()

      editor.nextTick((ctx) => {
        StartCrop.spawn(ctx)
      })
      await editor.tick()

      editor.nextTick((ctx) => {
        deselectBlock(ctx, imageId!)
        selectBlock(ctx, textId!)
      })
      await editor.tick()

      expect(await readState()).toBe(TransformBoxState.Idle)
    })

    it('should not enter crop mode when an image is double-clicked', async () => {
      editor.nextTick((ctx) => {
        createImage(ctx)
      })
      await editor.tick()
      await placeTransformBoxUnderPointer()

      await click()
      await click()

      expect(await readState()).toBe(TransformBoxState.Idle)
    })

    it('should keep the transform box visible while pointing in crop mode', async () => {
      let hidden = false

      editor.nextTick((ctx) => {
        createImage(ctx)
      })
      await editor.tick()
      await placeTransformBoxUnderPointer()

      editor.nextTick((ctx) => {
        StartCrop.spawn(ctx)
      })
      await editor.tick()

      simulateMouseMove(150, 150)
      pointer.pointerDown(domElement, 150, 150)
      await editor.tick()

      editor.nextTick((ctx) => {
        hidden = HideTransformBox.didSpawnLastFrame(ctx)
      })
      await editor.tick()
      expect(hidden).toBe(false)

      pointer.pointerUp(150, 150)
      await editor.tick()

      // Clicking the image again is not a way out of crop mode
      expect(await readState()).toBe(TransformBoxState.Cropping)
    })
  })
})
