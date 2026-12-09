import { type Context, createEntity, defineQuery, type EntityId, hasComponent, removeComponent } from '@woven-ecs/core'
import { and, assign, not, raise, setup } from 'xstate'
import { on } from '../../command'
import {
  AddTransformBox,
  EndCrop,
  HideTransformBox,
  RemoveTransformBox,
  ShowTransformBox,
  StartCrop,
  StartTransformBoxEdit,
  ToggleCrop,
  UpdateTransformBox,
} from '../../commands'
import { Block } from '../../components/Block'
import { EditAfterPlacing } from '../../components/EditAfterPlacing'
import { Selected } from '../../components/Selected'
import { TransformBox } from '../../components/TransformBox'
import { TransformHandle } from '../../components/TransformHandle'
import type { InferStateContext } from '../../EditorStateDef'
import { defineEditorSystem } from '../../EditorSystem'
import type { PointerInput } from '../../events'
import { getPointerInput } from '../../events'
import { canBlockEdit, getBlockResizeMode } from '../../helpers/blockDefs'
import { canCropBlock } from '../../helpers/crop'
import { Controls } from '../../singletons/Controls'
import { TransformBoxStateSingleton } from '../../singletons/TransformBoxStateSingleton'
import { ResizeMode, TransformBoxState } from '../../types'

/**
 * Selection changed event for transform box state machine.
 */
interface SelectionChangedEvent {
  type: 'selectionChanged'
  ctx: Context
  selectedEntityIds: EntityId[]
}

/**
 * Crop mode request, raised from the StartCrop / EndCrop / ToggleCrop commands.
 */
interface CropEvent {
  type: 'startCrop' | 'endCrop' | 'toggleCrop'
  ctx: Context
}

/**
 * Union of events the transform box machine handles.
 */
type TransformBoxEvent = SelectionChangedEvent | CropEvent | PointerInput

/**
 * Transform box state machine context - derived from TransformBoxStateSingleton schema.
 */
type TransformBoxContext = InferStateContext<typeof TransformBoxStateSingleton>

// Query for selected blocks
const selectedBlocksQuery = defineQuery((q) => q.with(Block).tracking(Selected))

/**
 * Transform box state machine - created once at module level.
 *
 * The ECS context is available on events (ctx property) so actions
 * can access entities and other ECS state without recreating the machine.
 *
 * This machine manages the lifecycle of the transform box:
 * - None: No selection, no transform box
 * - Idle: Selection exists, transform box is visible
 * - Editing: Editing mode (e.g., text editing in a selected block)
 * - Cropping: Crop mode - the handles crop the selected image instead of resizing it
 */
const transformBoxMachine = setup({
  types: {
    context: {} as TransformBoxContext,
    events: {} as TransformBoxEvent,
  },
  guards: {
    isSelectionEditable: ({ event }) => {
      return checkSelectionEditable(event.ctx)
    },
    isSelectionCroppable: ({ event }) => {
      return checkSelectionCroppable(event.ctx)
    },
    isOverTransformBox: ({ event }) => {
      if (!('intersects' in event)) return false
      if (event.intersects.length === 0) return false
      return hasComponent(event.ctx, event.intersects[0], TransformBox)
    },
    isOverTransformHandle: ({ event }) => {
      if (!('intersects' in event)) return false
      if (event.intersects.length === 0) return false
      return hasComponent(event.ctx, event.intersects[0], TransformHandle)
    },
    selectionIsTransformable: ({ event }) => {
      if (event.type !== 'selectionChanged') return false
      if (event.selectedEntityIds.length > 1) return true
      if (event.selectedEntityIds.length === 0) return false

      // Check if single block allows transform
      const entityId = event.selectedEntityIds[0]
      return getBlockResizeMode(event.ctx, entityId) !== ResizeMode.GroupOnly
    },
    hasEditAfterPlacing: ({ event }) => {
      if (event.type !== 'selectionChanged') return false
      if (event.selectedEntityIds.length !== 1) return false
      return hasComponent(event.ctx, event.selectedEntityIds[0], EditAfterPlacing)
    },
  },
  actions: {
    addTransformBox: assign(({ context, event }, params?: { skipHandles?: boolean }) => {
      if (context.transformBoxId !== null) {
        RemoveTransformBox.spawn(event.ctx, {
          transformBoxId: context.transformBoxId,
        })
      }

      // Create a new entity for the transform box
      const transformBoxId = createEntity(event.ctx)

      AddTransformBox.spawn(event.ctx, {
        transformBoxId,
        skipHandles: params?.skipHandles,
      })

      return { transformBoxId }
    }),
    updateTransformBox: ({ context, event }) => {
      if (context.transformBoxId === null) return
      UpdateTransformBox.spawn(event.ctx, {
        transformBoxId: context.transformBoxId,
      })
    },
    hideTransformBox: ({ context, event }) => {
      if (context.transformBoxId === null) return
      HideTransformBox.spawn(event.ctx, {
        transformBoxId: context.transformBoxId,
      })
    },
    showTransformBox: ({ context, event }) => {
      if (context.transformBoxId === null) return
      ShowTransformBox.spawn(event.ctx, {
        transformBoxId: context.transformBoxId,
      })
    },
    removeTransformBox: ({ context, event }) => {
      if (context.transformBoxId === null) return
      RemoveTransformBox.spawn(event.ctx, {
        transformBoxId: context.transformBoxId,
      })
    },
    clearTransformBoxId: assign({
      transformBoxId: () => null,
    }),
    startTransformBoxEdit: ({ context, event }) => {
      if (context.transformBoxId === null) return
      StartTransformBoxEdit.spawn(event.ctx, {
        transformBoxId: context.transformBoxId,
      })
    },
    removeEditAfterPlacing: ({ event }) => {
      if (event.type !== 'selectionChanged') return
      for (const entityId of event.selectedEntityIds) {
        if (hasComponent(event.ctx, entityId, EditAfterPlacing)) {
          removeComponent(event.ctx, entityId, EditAfterPlacing)
        }
      }
    },
  },
}).createMachine({
  id: 'transformBox',
  initial: TransformBoxState.None,
  context: {
    transformBoxId: null,
  },
  states: {
    [TransformBoxState.None]: {
      entry: ['removeTransformBox', 'clearTransformBoxId'],
      on: {
        selectionChanged: [
          {
            guard: and(['hasEditAfterPlacing', 'selectionIsTransformable', 'isSelectionEditable']),
            actions: [{ type: 'addTransformBox', params: { skipHandles: true } }, 'removeEditAfterPlacing'],
            target: TransformBoxState.Editing,
          },
          {
            guard: 'selectionIsTransformable',
            target: TransformBoxState.Idle,
          },
        ],
      },
    },
    [TransformBoxState.Idle]: {
      entry: ['addTransformBox'],
      on: {
        selectionChanged: [
          {
            guard: not('selectionIsTransformable'),
            target: TransformBoxState.None,
          },
          {
            guard: 'selectionIsTransformable',
            actions: 'showTransformBox',
          },
          {
            actions: 'updateTransformBox',
          },
        ],
        pointerDown: {
          actions: 'hideTransformBox',
        },
        pointerUp: {
          actions: 'showTransformBox',
        },
        click: {
          guard: and(['isOverTransformBox', 'isSelectionEditable']),
          target: TransformBoxState.Editing,
        },
        startCrop: {
          guard: 'isSelectionCroppable',
          target: TransformBoxState.Cropping,
        },
        toggleCrop: {
          guard: 'isSelectionCroppable',
          target: TransformBoxState.Cropping,
        },
      },
    },
    [TransformBoxState.Editing]: {
      entry: ['hideTransformBox', 'startTransformBoxEdit'],
      on: {
        pointerDown: {
          guard: and([not('isOverTransformBox'), not('isOverTransformHandle')]),
          target: TransformBoxState.None,
        },
        selectionChanged: {
          target: TransformBoxState.None,
          actions: raise(({ event }) => event),
        },
      },
    },
    [TransformBoxState.Cropping]: {
      // The box stays visible while cropping, so it's refreshed on every
      // pointer event to keep the crop handles on the block as it changes.
      entry: ['updateTransformBox'],
      on: {
        selectionChanged: [
          {
            // Still a single croppable block (possibly a different one): keep cropping
            guard: 'isSelectionCroppable',
            actions: 'updateTransformBox',
          },
          {
            target: TransformBoxState.None,
            actions: raise(({ event }) => event),
          },
        ],
        pointerMove: {
          actions: 'updateTransformBox',
        },
        pointerUp: {
          actions: 'updateTransformBox',
        },
        cancel: {
          actions: 'updateTransformBox',
        },
        endCrop: {
          target: TransformBoxState.Idle,
        },
        toggleCrop: {
          target: TransformBoxState.Idle,
        },
      },
    },
  },
})

/**
 * Check if the current selection is editable.
 */
function checkSelectionEditable(ctx: Context): boolean {
  const selected = selectedBlocksQuery.current(ctx)
  if (selected.length !== 1) return false

  const entityId = selected[0]
  const block = Block.read(ctx, entityId)

  return canBlockEdit(ctx, block.tag)
}

/**
 * Check if the current selection can be cropped.
 */
function checkSelectionCroppable(ctx: Context): boolean {
  const selected = selectedBlocksQuery.current(ctx)
  if (selected.length !== 1) return false

  return canCropBlock(ctx, selected[0])
}

/**
 * Transform box capture system - manages transform box lifecycle.
 *
 * Handles:
 * - Creating/updating transform box when selection changes
 * - Showing/hiding transform box during pointer interactions
 * - Transitioning to edit mode on click
 * - Entering crop mode on command, and leaving it again
 *
 * Runs just after the default capture systems (priority: -1). Systems that
 * share a priority don't see each other's new entities, and the crop commands
 * handled here can be spawned by the keybind system earlier in this phase.
 */
export const transformBoxSystem = defineEditorSystem({ phase: 'capture', priority: -1 }, (ctx) => {
  const events: TransformBoxEvent[] = []

  // Check for selection changes
  const added = selectedBlocksQuery.added(ctx)
  const removed = selectedBlocksQuery.removed(ctx)

  if (added.length > 0 || removed.length > 0) {
    // Only include blocks selected by the current session
    const selectedEntityIds = [...selectedBlocksQuery.current(ctx)]

    const selectionEvent: SelectionChangedEvent = {
      type: 'selectionChanged',
      ctx,
      selectedEntityIds,
    }
    events.push(selectionEvent)
  }

  // Crop mode requests from keybinds and UI
  on(ctx, StartCrop, (ctx) => events.push({ type: 'startCrop', ctx }))
  on(ctx, EndCrop, (ctx) => events.push({ type: 'endCrop', ctx }))
  on(ctx, ToggleCrop, (ctx) => events.push({ type: 'toggleCrop', ctx }))

  // Get pointer events with intersection data for select tool
  const buttons = Controls.getButtons(ctx, 'select')
  const pointerEvents = getPointerInput(ctx, buttons)
  events.push(...pointerEvents)

  if (events.length === 0) return

  // Run machine through events - TransformBoxStateSingleton.run() handles
  // reading current state, running the machine, and writing back
  TransformBoxStateSingleton.run(ctx, transformBoxMachine, events)
})
