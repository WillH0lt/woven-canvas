<script setup lang="ts">
import { ref, reactive, onMounted, onUnmounted, shallowRef, provide, computed, watch, type Ref } from 'vue'
import {
  Editor,
  Camera,
  Asset,
  Block,
  Connector,
  Hovered,
  Edited,
  Opacity,
  User,
  UploadState,
  type ControlsOptionsInput,
  UserData as UserDataZod,
  EventType,
  SINGLETON_ENTITY_ID,
  compareBlockOrder,
  resolveLayerRank,
  type SortableBlock,
  defineQuery,
  getResources,
  Held,
  type EntityId,
  type EditorOptionsInput,
  type EditorResources,
  type AnyCanvasComponentDef,
  type AnyCanvasSingletonDef,
  type EditorPluginInput,
  type InferCanvasComponentType,
  type Context,
  Selected,
  Frame,
  Layer,
} from '@woven-canvas/core'
import { CanvasStore, type CanvasStoreOptions, type ComponentData } from '@woven-ecs/canvas-store'
import { AssetManager, LocalAssetProvider, type AssetProvider } from '@woven-canvas/asset-sync'
import { CanvasControlsPlugin, type CanvasControlsOptionsInput } from '@woven-canvas/plugin-canvas-controls'
import { createEraserPlugin, type EraserPluginOptions } from '@woven-canvas/plugin-eraser'
import { createPenPlugin } from '@woven-canvas/plugin-pen'
import { createArrowsPlugin, type ArrowsPluginOptions } from '@woven-canvas/plugin-arrows'
import { createTapesPlugin } from '@woven-canvas/plugin-tapes'

import {
  TEXT_EDITING_OPTIONS_KEY,
  type TextEditingOptions,
  type UserData,
  WOVEN_CANVAS_KEY,
  type WovenCanvasContext,
} from '../injection'
import SelectionBox from './blocks/SelectionBox.vue'
import TransformBox from './blocks/TransformBox.vue'
import TransformHandle from './blocks/TransformHandle.vue'
import StickyNote from './blocks/StickyNote.vue'
import TextBlock from './blocks/TextBlock.vue'
import FloatingMenu from './FloatingMenu.vue'
import Toolbar from './Toolbar.vue'
import Eraser from './blocks/Eraser.vue'
import PenStroke from './blocks/PenStroke.vue'
import ArcArrow from './blocks/ArcArrow.vue'
import ElbowArrow from './blocks/ElbowArrow.vue'
import ArrowHandle from './blocks/ArrowHandle.vue'
import CropHandle from './blocks/CropHandle.vue'
import ArrowTerminal from './blocks/ArrowTerminal.vue'
import EmbedBlock from './blocks/EmbedBlock.vue'
import ImageBlock from './blocks/ImageBlock.vue'
import ShapeBlock from './blocks/ShapeBlock.vue'
import TapeBlock from './blocks/TapeBlock.vue'
import FrameBlock from './blocks/FrameBlock.vue'
import { EditingPlugin } from '../EditingPlugin'
import { useKeyboardAvoidance } from '../composables/useKeyboardAvoidance'
import type { BlockData, BackgroundOptions } from '../types'
import FileDropZone from './FileDropZone.vue'
import ClipboardHandler from './ClipboardHandler.vue'
import MenuTooltip from './buttons/MenuTooltip.vue'
import UserPresence from './UserPresence.vue'
import UserCursors from './UserCursors.vue'
import OfflineIndicator from './OfflineIndicator.vue'
import VersionMismatch from './VersionMismatch.vue'
import CanvasBackground from './CanvasBackground.vue'
import BackToContentButton from './BackToContentButton.vue'
import LoadingOverlay from './LoadingOverlay.vue'

// Tag → built-in block component, used by the default `block:<tag>` slot
// fallback. Adding a new built-in block type only requires adding one
// entry here — the v-for templates below stay untouched.
const blockComponents = {
  'selection-box':   SelectionBox,
  'transform-box':   TransformBox,
  'transform-handle': TransformHandle,
  'arrow-handle':    ArrowHandle,
  'crop-handle':     CropHandle,
  'crop-edge':       CropHandle,
  'arrow-terminal':  ArrowTerminal,
  'sticky-note':     StickyNote,
  'eraser':          Eraser,
  'pen-stroke':      PenStroke,
  'arc-arrow':       ArcArrow,
  'elbow-arrow':     ElbowArrow,
  'text':            TextBlock,
  'image':           ImageBlock,
  'shape':           ShapeBlock,
  'embed':           EmbedBlock,
  'tape':            TapeBlock,
  'frame':           FrameBlock,
} as Record<string, unknown>

// Queries for tracking blocks and state components
const blockQuery = defineQuery((q) => q.tracking(Block))
const assetQuery = defineQuery((q) => q.with(Asset))
const connectorQuery = defineQuery((q) => q.with(Block).tracking(Connector))
const selectedQuery = defineQuery((q) => q.with(Block).tracking(Selected))
const heldQuery = defineQuery((q) => q.with(Block).tracking(Held))
const hoveredQuery = defineQuery((q) => q.with(Block).tracking(Hovered))
const editedQuery = defineQuery((q) => q.with(Block).tracking(Edited))
const opacityQuery = defineQuery((q) => q.with(Block).tracking(Opacity))
const userQuery = defineQuery((q) => q.tracking(User))
const layerQuery = defineQuery((q) => q.tracking(Layer))

type BlockDef = InferCanvasComponentType<typeof Block.schema>

/**
 * Options for copy/paste behavior.
 */
export interface CopyPasteOptions {
  /** Whether copy/paste is enabled. @default true */
  enabled?: boolean
  /** Whether pasting external text creates a text block. @default true */
  canPasteTextAsBlock?: boolean
}

/**
 * Options for built-in plugins (pass false to disable a plugin)
 */
export interface WovenCanvasPluginOptions {
  controls?: CanvasControlsOptionsInput | false
  eraser?: EraserPluginOptions | false
  pen?: false
  arrows?: ArrowsPluginOptions | false
  tapes?: false
}


/**
 * WovenCanvas component props
 */
export interface WovenCanvasProps {
  // Store options for persistence, history, and multiplayer
  store?: CanvasStoreOptions

  // Editor options (passed through to Editor constructor)
  editor?: EditorOptionsInput

  // Background options (grid, dots, or none)
  background?: BackgroundOptions

  // Asset provider for image uploads (defaults to LocalAssetProvider)
  assetProvider?: AssetProvider

  // Options for built-in plugins (pass false to disable a plugin)
  pluginOptions?: WovenCanvasPluginOptions

  // Initial controls configuration (tool mappings for mouse buttons, wheel, etc.)
  controls?: ControlsOptionsInput

  // JSON snapshot of block to create on double-click (empty string to disable)
  doubleClickSnapshot?: string

  // Copy/paste behavior options
  copyPaste?: CopyPasteOptions

  // Initial state for SSR pre-rendering.
  // When provided, the editor is created headlessly during setup so blocks render server-side.
  // On mount, the DOM is attached and the editor becomes interactive.
  initialState?: Record<string, ComponentData>

  /** Block tags to skip rendering in the DOM. Use when an external renderer
   *  (e.g. a WebGL canvas in the `render-layer` slot) paints those blocks
   *  itself — the wrapper, the inner block component, and the block:<tag>
   *  slot are all suppressed for these tags. Omitted blocks stay fully
   *  interactive (hit testing, hover, drag, selection): pointer input is
   *  hit-tested in ECS against Block/HitGeometry, never against block DOM
   *  (block wrappers are pointer-events: none regardless). Only
   *  DOM-dependent behavior is lost — in-place text editing and anything
   *  the inner component renders or measures. */
  omitBlockTags?: string[]

  /** Text editing behavior. E.g. `{ links: false }` hides the link button and
   *  disables automatic URL formatting. Defaults preserve full link support. */
  textOptions?: TextEditingOptions

  /** Run the internal `requestAnimationFrame` render loop. Defaults to `true`
   *  (the interactive editor drives itself every frame). Set `false` to OWN the
   *  loop from the consumer — the component never schedules a frame on its own,
   *  and you drive each cycle by calling the exposed `render()`. Intended
   *  for headless / offscreen rendering (e.g. server-side page capture) where a
   *  continuous loop is wasteful and an on-screen present can race a GPU readback.
   *  Reactive: flip to `false` to pause, `true` to resume the loop. */
  autoRender?: boolean
}

// `autoRender` defaults to true. It MUST be defaulted explicitly: Vue casts an absent
// Boolean prop to `false`, which would otherwise disable the render loop unless a
// consumer passed `:auto-render="true"`.
const props = withDefaults(defineProps<WovenCanvasProps>(), { autoRender: true })

// Build a Set once per prop change so the per-block v-if check below is
// O(1). Membership is tested for every block on every render, so a linear
// scan over the omit array would scale badly with the omit list size.
const omitBlockTagSet = computed(() => new Set(props.omitBlockTags ?? []))

// Block render layers, painted in array order. Each holds one stratum; the
// consumer `render-layer` slot (e.g. a WebGPU canvas) is emitted before the
// content layer, so it sits between page backgrounds and interactive content.
// Splitting strata into separate DOM layers (rather than one div) is what lets
// an in-place editor on a content block render above the render layer without
// any teleporting. See the single loop in the template.
const blockLayers = [
  { stratum: 'background', class: 'wov-canvas-background' },
  { stratum: 'content', class: 'wov-canvas-content' },
  { stratum: 'overlay', class: 'wov-canvas-overlay' },
] as const

const emit = defineEmits<{
  /**
   * Fires once the editor has finished initializing on the client. `assetManager`
   * is the canvas's own, initialized and with pending uploads resumed — upload
   * through it so `Asset.uploadState` tracks the upload. Handy for UI rendered
   * outside the canvas, where `useEditorContext().getAssetManager()` isn't
   * available.
   */
  ready: [editor: Editor, store: CanvasStore, assetManager: AssetManager]
  /**
   * Fires once, when the document has loaded and the loading overlay lifts: on
   * the store's first sync (immediately for local-only stores, at setup for an
   * `initialState`), or on going offline before that. Independent of `ready` —
   * it can fire before or after it.
   */
  loaded: []
}>()

// Define slots - block slots use "block:<tag>" naming, other slots allow overriding built-in UI
defineSlots<
  {
    default?: () => any
    loading?: (props: { isLoading: boolean }) => any
    background?: (props: { background: BackgroundOptions }) => any
    'floating-menu'?: () => any
    toolbar?: () => any
    'user-cursors'?: (props: {
      users: UserData[]
      currentSessionId: string
      camera: { left: number; top: number; zoom: number }
    }) => any
    'user-presence'?: (props: { users: UserData[] }) => any
    'offline-indicator'?: (props: { isOnline: boolean }) => any
    'version-mismatch'?: (props: { versionMismatch: boolean }) => any
    'back-to-content'?: () => any
    /** Slot for file drag-drop zone. Currently handles images. Set to empty to disable. */
    'file-drop-zone'?: () => any
    /**
     * Custom rendering layer positioned visually between the content
     * stratum and the interactive overlay stratum (selection rings,
     * transform handles). Typical use: drop in a WebGPU canvas that
     * renders content blocks on the GPU; the DOM-rendered overlay
     * handles stay on top automatically. Slot content can reach the
     * live editor + ECS state via `inject(WOVEN_CANVAS_KEY)` (or the
     * `useSingleton` / `useComponent` composables).
     */
    'render-layer'?: () => any
  } & {
    [slotName: `block:${string}`]: (props: BlockData) => any
  } & {
    // Catch-all so layout-driven dynamic slot names (e.g. consumer-defined
    // entries in the `layout` prop) type-check. Specific named slots above
    // narrow to their exact signatures via TS intersection.
    [slotName: string]: ((args?: any) => any) | undefined
  }
>()

// Container ref for editor DOM element
const containerRef = ref<HTMLDivElement | null>(null)

// Editor instance
const editorRef = shallowRef<Editor | null>(null)

// Parse user data from props (userId and sessionId won't change)
const parsedUser = UserDataZod.parse(props.editor?.user ?? {})

// Track which entities exist (for hasEntity check)
const entities = new Set<EntityId>()

// Track users by sessionId for selection highlighting
const usersBySessionId = new Map<string, UserData>()

// Users array for UserPresence component
const usersArray = shallowRef<UserData[]>([])

// Component subscriptions - entityId -> componentName -> Set of callbacks
const componentSubscriptions = new Map<EntityId, Map<string, Set<(value: unknown) => void>>>()

// Singleton subscriptions - singletonName -> Set of callbacks
const singletonSubscriptions = new Map<string, Set<(value: unknown) => void>>()

// Tick callbacks - called after each tick/processEvents
const tickCallbacks = new Set<(ctx: Context) => void>()

// Block data for rendering - entityId -> reactive block data
const blockMap = new Map<EntityId, Ref<BlockData>>()

// Blocks sorted by rank for rendering
const sortedBlocks = shallowRef<Ref<BlockData>[]>([])

// Online status, derived from three signals (because each has a gap):
//   1. navigator.onLine + window 'online'/'offline' — the browser's view.
//      Wins immediately when offline; we never claim online if the OS says
//      otherwise.
//   2. WS onConnectivityChange — flips wsConnected on open/close.
//   3. A grace timer — after 3 seconds, if the WS still hasn't fired its
//      first open, we treat that as offline (covers tabs loaded with no
//      network: the token never mints, no WS ever attempts, no callback
//      ever fires).
const isOnline = ref(true)
const wsConnected = ref(false)
const graceElapsed = ref(false)

function recomputeIsOnline() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    isOnline.value = false
    return
  }
  // No websocket configured → no real-time channel to track. Stay online.
  if (!props.store?.websocket) {
    isOnline.value = true
    return
  }
  // Within the grace window, optimistically report online so we don't
  // flash the indicator during a normal connection handshake.
  if (!graceElapsed.value) {
    isOnline.value = true
    return
  }
  isOnline.value = wsConnected.value
}

// Version mismatch - set when server reports incompatible protocol version
const versionMismatch = ref(false)

// Loading state - shown until the document is loaded.
// When initialState is provided, blocks are pre-populated so no loading needed.
const isLoading = ref(!props.initialState)

// We show the loading overlay while connected and awaiting the first sync, then
// drop it once the document is loaded. Two ways it clears: the server's first
// `synced` signal (see `onSync` below / `store.isSynced` after init), or going
// offline — if the connection never comes up we let the user work offline
// rather than spin forever. (`isLoading` only ever clears, so a mid-session
// disconnect never re-shows the overlay over an already-loaded document.)
watch(isOnline, (online) => {
  if (!online) isLoading.value = false
})

// `isLoading` only ever clears, so `loaded` fires exactly once — right away when
// an `initialState` means there was nothing to load.
watch(
  isLoading,
  (loading) => {
    if (!loading) emit('loaded')
  },
  { immediate: true },
)

// Camera ref for internal rendering - updated via subscription
const cameraRef = shallowRef(Camera.default())

// Subscribe to component changes for an entity
function subscribeComponent(entityId: EntityId, componentName: string, callback: (value: unknown) => void): () => void {
  let entitySubs = componentSubscriptions.get(entityId)
  if (!entitySubs) {
    entitySubs = new Map()
    componentSubscriptions.set(entityId, entitySubs)
  }

  let callbacks = entitySubs.get(componentName)
  if (!callbacks) {
    callbacks = new Set()
    entitySubs.set(componentName, callbacks)
  }

  callbacks.add(callback)

  // Return unsubscribe function
  return () => {
    callbacks!.delete(callback)
    if (callbacks!.size === 0) {
      entitySubs!.delete(componentName)
      if (entitySubs!.size === 0) {
        componentSubscriptions.delete(entityId)
      }
    }
  }
}

// Notify subscribers of a component change (or removal when removed=true)
function notifySubscribers(
  ctx: Context,
  entityId: EntityId,
  componentDef: AnyCanvasComponentDef,
  removed = false,
): void {
  const entitySubs = componentSubscriptions.get(entityId)
  if (!entitySubs) return

  const callbacks = entitySubs.get(componentDef.name)
  if (!callbacks || callbacks.size === 0) return

  let value: unknown = null
  if (!removed) {
    value = componentDef.snapshot(ctx, entityId)
  }

  for (const callback of callbacks) {
    callback(value)
  }
}

// Subscribe to singleton changes
function subscribeSingleton(singletonName: string, callback: (value: unknown) => void): () => void {
  let callbacks = singletonSubscriptions.get(singletonName)
  if (!callbacks) {
    callbacks = new Set()
    singletonSubscriptions.set(singletonName, callbacks)
  }

  callbacks.add(callback)

  // Return unsubscribe function
  return () => {
    callbacks!.delete(callback)
    if (callbacks!.size === 0) {
      singletonSubscriptions.delete(singletonName)
    }
  }
}

// Notify singleton subscribers
function notifySingletonSubscribers(ctx: Context, singletonDef: AnyCanvasSingletonDef): void {
  const callbacks = singletonSubscriptions.get(singletonDef.name)
  if (!callbacks || callbacks.size === 0) return

  const value = singletonDef.snapshot(ctx)

  for (const callback of callbacks) {
    callback(value)
  }
}

// Register a callback to be called on each tick
function registerTickCallback(callback: (ctx: Context) => void): () => void {
  tickCallbacks.add(callback)

  // Return unregister function
  return () => {
    tickCallbacks.delete(callback)
  }
}

// Get current user's sessionId (parsed from props, won't change)
function getSessionId(): string {
  return parsedUser.sessionId
}

// Get user info by session ID
function getUserBySessionId(sessionId: string): UserData | null {
  return usersBySessionId.get(sessionId) ?? null
}

// Provide context to composables
const canvasContext: WovenCanvasContext = {
  hasEntity: (entityId: EntityId) => entities.has(entityId),
  getEditor: () => editorRef.value,
  getAssetManager: () => assetManager,
  getSessionId,
  getUserBySessionId,
  subscribeComponent,
  subscribeSingleton,
  registerTickCallback,
  defaults: reactive({} as Record<string, Record<string, unknown>>),
  setDefaults(component: string, values: Record<string, unknown>) {
    this.defaults[component] = { ...this.defaults[component], ...values }
  },
  getDefaults(component: string) {
    return this.defaults[component] ?? {}
  },
}
provide(WOVEN_CANVAS_KEY, canvasContext)

// Provide container ref for FloatingMenu positioning
provide('containerRef', containerRef)

// Provide text editing options (link support, etc.) to EditableText and the
// floating text menu. Reactive so a consumer can toggle behavior at runtime.
provide(
  TEXT_EDITING_OPTIONS_KEY,
  computed(() => props.textOptions ?? {}),
)

// Pan camera to keep edited blocks visible when mobile keyboard opens
useKeyboardAvoidance((cb) => {
  editorRef.value?.nextTick(cb)
})

let eventIndex = 0
let animationFrameId: number | null = null
let store: CanvasStore | null = null

// Create asset manager eagerly so resolveUrl is available during SSR.
// init() and resumePendingUploads() are deferred to onMounted (they need IndexedDB).
const documentId = props.store?.persistence?.documentId ?? 'default'
const assetProvider = props.assetProvider ?? new LocalAssetProvider()
let assetManager: AssetManager | null = new AssetManager({
  provider: assetProvider,
  documentId,
})

// Build the plugins array from props
function buildPlugins(storeInstance: CanvasStore): EditorPluginInput[] {
  const allPlugins: EditorPluginInput[] = []
  const opts = props.pluginOptions

  if (opts?.controls !== false) {
    allPlugins.push(CanvasControlsPlugin(opts?.controls ?? {}))
  }
  if (opts?.eraser !== false) {
    allPlugins.push(createEraserPlugin(opts?.eraser || undefined))
  }
  if (opts?.pen !== false) {
    allPlugins.push(createPenPlugin())
  }
  if (opts?.arrows !== false) {
    allPlugins.push(createArrowsPlugin(opts?.arrows || undefined))
  }
  if (opts?.tapes !== false) {
    allPlugins.push(createTapesPlugin())
  }
  allPlugins.push(
    EditingPlugin({
      store: storeInstance,
      doubleClickSnapshot: props.doubleClickSnapshot,
      // Live read of the creation-defaults registry so the placement systems can
      // apply them in ECS (e.g. inherit the last-used font when a snapshot omits it).
      getDefaults: (component) => canvasContext.getDefaults(component),
    }),
  )

  if (props.editor?.plugins) {
    allPlugins.push(...props.editor.plugins)
  }

  return allPlugins
}

// Build store options from props, wrapping websocket callbacks
function buildStoreOptions(): CanvasStoreOptions {
  const syncOpts = props.store ?? {}
  const storeOptions: CanvasStoreOptions = {
    history: true,
    ...syncOpts,
  }

  if (syncOpts.websocket) {
    storeOptions.websocket = {
      ...syncOpts.websocket,
      onVersionMismatch: (serverProtocolVersion) => {
        versionMismatch.value = true
        syncOpts.websocket?.onVersionMismatch?.(serverProtocolVersion)
      },
      onConnectivityChange: (online) => {
        wsConnected.value = online
        recomputeIsOnline()
        syncOpts.websocket?.onConnectivityChange?.(online)
      },
      onSync: () => {
        // First sync from the server: the document is loaded — drop the overlay.
        isLoading.value = false
        syncOpts.websocket?.onSync?.()
      },
    }
  }

  return storeOptions
}

// Create editor and store, initialize both, return the editor
async function createEditorAndStore(
  domElement: HTMLElement | null,
  initialState?: Record<string, ComponentData>,
): Promise<Editor> {
  const storeOptions = buildStoreOptions()

  // Strip browser-only options when headless (SSR)
  if (!domElement) {
    delete storeOptions.persistence
    delete storeOptions.websocket
  }

  // Pass initial state to the store for first-tick loading
  if (initialState) {
    storeOptions.initialState = initialState
  }

  store = new CanvasStore(storeOptions)

  const editorOptions: EditorOptionsInput = {
    ...props.editor,
    user: parsedUser,
    plugins: buildPlugins(store),
    controls: props.controls,
  }

  const editor = new Editor(domElement, editorOptions)
  await editor.initialize()

  await store.initialize({
    components: editor.components,
    singletons: editor.singletons,
  })

  return editor
}

// Run one tick cycle: sync store, process ECS events, update block reactive state
async function runTick(editor: Editor): Promise<void> {
  editor.nextTick((ctx) => {
    if (store) {
      store.sync(ctx)
    }
    processEvents(ctx)
    updateBlocks(ctx)

    for (const callback of tickCallbacks) {
      callback(ctx)
    }
  })

  await editor.tick()
}

async function tick() {
  if (!editorRef.value || !store) return

  await runTick(editorRef.value)

  // Re-check after the async cycle: only keep the loop alive while autoRender is on
  // (a consumer may have flipped it off, or it was off all along — manual mode).
  if (props.autoRender !== false) {
    animationFrameId = requestAnimationFrame(tick)
  } else {
    animationFrameId = null
  }
}

/**
 * Run exactly one render cycle (store sync → ECS events → block state → tick
 * callbacks → `editor.tick()`). The manual counterpart to the internal rAF loop:
 * with `autoRender: false`, the consumer calls this to drive rendering itself
 * (e.g. step until content has settled, then capture). A no-op before the editor
 * is ready. Safe to call alongside the auto loop, though that double-ticks — it's
 * meant for `autoRender: false`.
 */
async function render(): Promise<void> {
  if (!editorRef.value || !store) return
  await runTick(editorRef.value)
}

defineExpose({ render })

// Start/stop the internal loop when autoRender is toggled at runtime.
watch(
  () => props.autoRender,
  (auto) => {
    if (auto === false) {
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId)
        animationFrameId = null
      }
    } else if (animationFrameId === null && editorRef.value && store) {
      animationFrameId = requestAnimationFrame(tick)
    }
  },
)

subscribeSingleton(Camera.name, (value) => {
  if (value) {
    cameraRef.value = value as typeof cameraRef.value
  }
})

// When initialState is provided during SSR, create a headless editor during
// setup to populate blocks so they are included in the server-rendered HTML.
// Skip this in the browser — the real editor created on mount will load state
// from the authoritative source (IndexedDB if persisted, otherwise initialState).
if (props.initialState && typeof window === 'undefined') {
  const headlessEditor = await createEditorAndStore(null, props.initialState)
  // Two ticks: first loads initial state into ECS, second lets queries detect
  // the new entities so updateBlocks fully populates sortedBlocks.
  await runTick(headlessEditor)
  await runTick(headlessEditor)
  editorRef.value = headlessEditor
}

// Scroll prevention handler - stored for cleanup
let scrollHandler: (() => void) | null = null

// Network event handlers - stored for cleanup
const handleNetworkChange = () => { recomputeIsOnline() }

// Grace timer handle (cleared on unmount if it hasn't fired yet)
let graceTimeout: ReturnType<typeof setTimeout> | null = null

onMounted(async () => {
  if (!containerRef.value) return

  // Seed from browser state and listen for OS-level changes. recomputeIsOnline
  // checks navigator.onLine on every call, so the listeners just need to
  // re-trigger it.
  recomputeIsOnline()
  window.addEventListener('online', handleNetworkChange)
  window.addEventListener('offline', handleNetworkChange)

  // Prevent scrolling on the canvas container
  scrollHandler = () => {
    containerRef.value?.scrollTo(0, 0)
  }
  containerRef.value.addEventListener('scroll', scrollHandler)

  // Dispose headless editor from setup (keep blockMap populated for smooth transition)
  if (editorRef.value) {
    editorRef.value.dispose()
    store?.close()
    store = null
    eventIndex = 0
  }

  // Create editor with the real DOM element
  const editor = await createEditorAndStore(containerRef.value, props.initialState)
  editorRef.value = editor
  // A local-only/seeded store is synced immediately, so drop the overlay now; a
  // websocket store keeps it up until the server's first sync (onSync above) or
  // until we go offline.
  if (store!.isSynced) {
    isLoading.value = false
  }

  // Initialize asset manager (created during setup for SSR availability)
  await assetManager?.init()

  // Drive Asset.uploadState from AssetManager lifecycle events. This fires for
  // every upload attempt — first-time, retry, and crucially any upload resumed
  // from IndexedDB on this mount — so callers don't need to flip uploadState
  // themselves and resumed jobs correctly transition to Complete/Failed.
  if (assetManager) {
    const patchByIdentifier = (identifier: string, uploadState: (typeof UploadState)[keyof typeof UploadState]) => {
      editor.nextTick((ctx) => {
        // Patch EVERY entity on this identifier, not just the first: a single asset
        // can back multiple blocks (e.g. a duplicated page reuses the same identifier),
        // and stopping at the first would strand the others on a stale uploadState.
        for (const entityId of assetQuery.current(ctx)) {
          if (Asset.read(ctx, entityId).identifier === identifier) {
            Asset.patch(ctx, entityId, { uploadState })
          }
        }
      })
    }
    assetManager.onUploadStart((id) => patchByIdentifier(id, UploadState.Uploading))
    assetManager.onUploadComplete((id) =>
      patchByIdentifier(id, assetProvider.storage === 'local' ? UploadState.CompleteLocal : UploadState.Complete),
    )
    assetManager.onUploadError((id) => patchByIdentifier(id, UploadState.Failed))
  }

  await assetManager?.resumePendingUploads()

  // Re-drain pending uploads whenever connectivity is regained, so an upload
  // queued offline (or one that exhausted its retries during a long outage)
  // completes as soon as we're back online instead of waiting for a reload.
  // resumePendingUploads() is idempotent, so a spurious flap just no-ops.
  watch(isOnline, (online, wasOnline) => {
    if (online && !wasOnline) {
      assetManager?.resumePendingUploads().catch((err) => console.error('Failed to resume uploads:', err))
    }
  })

  // End the optimistic grace window. After this, if the websocket still
  // hasn't fired its first onConnectivityChange(true), we treat the canvas
  // as offline. recomputeIsOnline() handles the read.
  graceTimeout = setTimeout(() => {
    graceElapsed.value = true
    recomputeIsOnline()
  }, 3000)

  // Start the render loop — unless the consumer owns it (autoRender: false), in
  // which case they drive frames via the exposed render().
  if (props.autoRender !== false) {
    animationFrameId = requestAnimationFrame(tick)
  }

  // Seed default font family from first registered font
  const firstFont = editorRef.value?.fonts?.[0]?.name
  if (firstFont) {
    canvasContext.setDefaults('text', { fontFamily: firstFont })
  }

  // Emit ready event with the editor, store and asset manager
  emit('ready', editorRef.value!, store!, assetManager!)
})

onUnmounted(() => {
  if (animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId)
  }
  if (graceTimeout !== null) clearTimeout(graceTimeout)
  window.removeEventListener('online', handleNetworkChange)
  window.removeEventListener('offline', handleNetworkChange)
  assetManager?.close()
  store?.close()
  editorRef.value?.dispose()
})

/**
 * Process ECS events and update reactive state.
 */
function processEvents(ctx: Context) {
  const { events, newIndex } = ctx.eventBuffer.readEvents(eventIndex)
  eventIndex = newIndex

  if (events.length === 0) return

  const { componentsById, singletonsById } = getResources<EditorResources>(ctx)

  for (const { entityId, eventType, componentId } of events) {
    // Handle singleton events (special entity ID)
    if (entityId === SINGLETON_ENTITY_ID) {
      if (eventType === EventType.CHANGED) {
        const singletonDef = singletonsById.get(componentId)
        if (singletonDef) {
          notifySingletonSubscribers(ctx, singletonDef)
        }
      }
      continue
    }

    if (eventType === EventType.ADDED) {
      // Track entity existence
      entities.add(entityId)
    } else if (eventType === EventType.REMOVED) {
      // Entity removed
      entities.delete(entityId)
      componentSubscriptions.delete(entityId)
    } else if (eventType === EventType.COMPONENT_ADDED) {
      // Ensure entity is tracked
      entities.add(entityId)

      const componentDef = componentsById.get(componentId)
      if (componentDef) {
        notifySubscribers(ctx, entityId, componentDef)
      }
    } else if (eventType === EventType.COMPONENT_REMOVED) {
      const componentDef = componentsById.get(componentId)
      if (componentDef) {
        notifySubscribers(ctx, entityId, componentDef, true)
      }
    } else if (eventType === EventType.CHANGED) {
      const componentDef = componentsById.get(componentId)
      if (componentDef) {
        notifySubscribers(ctx, entityId, componentDef)
      }
    }
  }
}

/**
 * Update block state using ECS queries and rebuild sorted array if needed.
 */
function updateBlocks(ctx: Context) {
  let needsResort = false

  // Handle block additions
  for (const entityId of blockQuery.added(ctx)) {
    const snapshot = Block.snapshot(ctx, entityId)
    const blockDef = editorRef.value?.blockDefs[snapshot.tag]
    const stratum = blockDef?.stratum ?? 'content'
    blockMap.set(
      entityId,
      ref({
        entityId,
        block: snapshot,
        stratum,
        selected: false,
        held: null,
        hovered: false,
        edited: false,
        opacity: null,
        connector: null,
      }),
    )
    needsResort = true
  }

  // Handle block removals
  for (const entityId of blockQuery.removed(ctx)) {
    blockMap.delete(entityId)
    needsResort = true
  }

  // Handle block changes (position, size, rank, parentId, etc.)
  for (const entityId of blockQuery.changed(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef) {
      const snapshot = Block.snapshot(ctx, entityId)
      if (
        blockRef.value.block.rank !== snapshot.rank ||
        blockRef.value.block.parentId !== snapshot.parentId ||
        blockRef.value.block.layerId !== snapshot.layerId
      ) {
        needsResort = true
      }
      blockRef.value.block = snapshot
    }
  }

  // Any layer add/change/remove can shift block order (layer rank is part of the
  // sort key, resolved live from ctx below), so trigger a resort.
  if (layerQuery.addedOrChanged(ctx).length > 0 || layerQuery.removed(ctx).length > 0) {
    needsResort = true
  }

  // Update users map for selection color lookup
  let usersChanged = false
  for (const entityId of userQuery.addedOrChanged(ctx)) {
    const userSnapshot = User.snapshot(ctx, entityId)
    usersBySessionId.set(userSnapshot.sessionId, userSnapshot)
    usersChanged = true
  }
  for (const entityId of userQuery.removed(ctx)) {
    const user = User.read(ctx, entityId)
    usersBySessionId.delete(user.sessionId)
    usersChanged = true
  }
  if (usersChanged) {
    usersArray.value = Array.from(usersBySessionId.values())
  }

  // Update selected state (boolean - Selected is an empty component)
  for (const entityId of selectedQuery.added(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef && !blockRef.value.selected) {
      blockRef.value.selected = true
    }
  }
  for (const entityId of selectedQuery.removed(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef?.value.selected) {
      blockRef.value.selected = false
    }
  }

  // Update held state (for remote user presence)
  for (const entityId of heldQuery.addedOrChanged(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef) {
      blockRef.value.held = Held.snapshot(ctx, entityId)
    }
  }
  for (const entityId of heldQuery.removed(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef && blockRef.value.held !== null) {
      blockRef.value.held = null
    }
  }

  // Update hovered state
  for (const entityId of hoveredQuery.added(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef && !blockRef.value.hovered) {
      blockRef.value.hovered = true
    }
  }
  for (const entityId of hoveredQuery.removed(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef?.value.hovered) {
      blockRef.value.hovered = false
    }
  }

  // Update edited state
  for (const entityId of editedQuery.added(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef && !blockRef.value.edited) {
      blockRef.value.edited = true
    }
  }
  for (const entityId of editedQuery.removed(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef?.value.edited) {
      blockRef.value.edited = false
    }
  }

  // Update opacity state
  for (const entityId of opacityQuery.addedOrChanged(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef) {
      blockRef.value.opacity = Opacity.snapshot(ctx, entityId)
    }
  }
  for (const entityId of opacityQuery.removed(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef && blockRef.value.opacity !== null) {
      blockRef.value.opacity = null
    }
  }

  // Update connector state
  for (const entityId of connectorQuery.addedOrChanged(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef) {
      blockRef.value.connector = Connector.snapshot(ctx, entityId)
    }
  }
  for (const entityId of connectorQuery.removed(ctx)) {
    const blockRef = blockMap.get(entityId)
    if (blockRef && blockRef.value.connector !== null) {
      blockRef.value.connector = null
    }
  }

  // Rebuild sorted array only when blocks added/removed or rank/parentId changed
  if (needsResort) {
    const blocks = Array.from(blockMap.values())

    // Lookup function for parent chain resolution from snapshot data. layerRank
    // is omitted here — compareBlockOrder only reads it off the two compared
    // blocks (sa/sb), not off parent-chain lookups.
    const getBlock = (id: unknown): SortableBlock | null => {
      const ref = blockMap.get(id as EntityId)
      if (!ref) return null
      const b = ref.value
      return { rank: b.block.rank, stratum: b.stratum, parentId: b.block.parentId }
    }

    // Sort using shared compareBlockOrder (ascending — behind first, matching DOM
    // paint order). Layer rank is resolved live from ctx (same helper core uses).
    blocks.sort((a, b) => {
      const sa: SortableBlock = {
        rank: a.value.block.rank,
        stratum: a.value.stratum,
        parentId: a.value.block.parentId,
        layerRank: resolveLayerRank(ctx, a.value.entityId),
      }
      const sb: SortableBlock = {
        rank: b.value.block.rank,
        stratum: b.value.stratum,
        parentId: b.value.block.parentId,
        layerRank: resolveLayerRank(ctx, b.value.entityId),
      }
      return compareBlockOrder(getBlock, sa, sb)
    })

    sortedBlocks.value = blocks
  }
}

function getBlockTransform(block: BlockDef): string | undefined {
  const hasRotation = block.rotateZ !== 0
  const hasFlipX = block.flip[0]
  const hasFlipY = block.flip[1]

  if (!hasRotation && !hasFlipX && !hasFlipY) {
    return undefined
  }

  const parts: string[] = []
  if (hasRotation) parts.push(`rotate(${block.rotateZ}rad)`)
  if (hasFlipX) parts.push('scaleX(-1)')
  if (hasFlipY) parts.push('scaleY(-1)')

  return parts.join(' ')
}

function getHeldByColor(data: BlockData): string | null {
  const { held } = data
  if (!held || !held.sessionId) return null
  if (held.sessionId === parsedUser.sessionId) return null
  const otherUser = getUserBySessionId(held.sessionId)
  return otherUser?.color ?? null
}

/**
 * Convert a world-space point into a block's local (pre-CSS-transform) coordinate space.
 * CSS applies: local → rotate(rotateZ) around center → translate(position).
 * (Default transform-origin is 50% 50% = block center.)
 * So inverse: world → subtract position → subtract center → rotate(-rotateZ) → add center.
 */
function worldToBlockLocal(wx: number, wy: number, block: BlockDef, worldPos: [number, number]): [number, number] {
  const dx = wx - worldPos[0]
  const dy = wy - worldPos[1]

  if (block.rotateZ === 0) return [dx, dy]

  const cx = block.size[0] / 2
  const cy = block.size[1] / 2
  const rx = dx - cx
  const ry = dy - cy
  const cos = Math.cos(-block.rotateZ)
  const sin = Math.sin(-block.rotateZ)
  return [rx * cos - ry * sin + cx, rx * sin + ry * cos + cy]
}

/**
 * Resolve the world position of a block by walking up the parentId chain
 * using BlockData snapshots from blockMap.
 */
function resolveWorldPosition(data: BlockData): [number, number] {
  let x = data.block.position[0]
  let y = data.block.position[1]

  let currentParentId = data.block.parentId
  const visited = new Set<EntityId>()

  while (currentParentId !== null) {
    if (visited.has(currentParentId)) break
    visited.add(currentParentId)
    const parentRef = blockMap.get(currentParentId)
    if (!parentRef) break
    x += parentRef.value.block.position[0]
    y += parentRef.value.block.position[1]
    currentParentId = parentRef.value.block.parentId
  }

  return [x, y]
}

/** Check whether a block tag's definition includes the Frame component. */
function blockDefHasFrame(tag: string): boolean {
  const def = editorRef.value?.blockDefs[tag]
  return def?.components?.some((c: AnyCanvasComponentDef) => c === Frame) ?? false
}

/**
 * Walk up the parent chain and compute the intersection of all ancestor
 * frame bounds in world space. Only ancestors whose blockDef includes the
 * Frame component contribute clipping. Returns [left, top, right, bottom]
 * or null if no clipping is needed.
 */
function getAncestorClipBounds(data: BlockData): [number, number, number, number] | null {
  let cl = -Infinity
  let ct = -Infinity
  let cr = Infinity
  let cb = Infinity

  let currentParentId = data.block.parentId
  while (currentParentId !== null) {
    const parentRef = blockMap.get(currentParentId)
    if (!parentRef) break

    // Only clip against ancestors that are frames
    if (blockDefHasFrame(parentRef.value.block.tag)) {
      const frame = parentRef.value.block
      const frameWorldPos = resolveWorldPosition(parentRef.value)
      cl = Math.max(cl, frameWorldPos[0])
      ct = Math.max(ct, frameWorldPos[1])
      cr = Math.min(cr, frameWorldPos[0] + frame.size[0])
      cb = Math.min(cb, frameWorldPos[1] + frame.size[1])
    }

    // Walk up to the parent's parent
    currentParentId = parentRef.value.block.parentId
  }

  if (cl === -Infinity) return null
  return [cl, ct, cr, cb]
}

/**
 * Compute clip-path for a block that belongs to a frame.
 * Recursively intersects all ancestor frame bounds.
 * Uses inset() for axis-aligned blocks (fast) and polygon() for rotated blocks.
 */
function getFrameClipPath(data: BlockData): string | undefined {
  const bounds = getAncestorClipBounds(data)
  if (!bounds) return undefined

  const [cl, ct, cr, cb] = bounds
  const block = data.block
  const worldPos = resolveWorldPosition(data)

  if (block.rotateZ === 0) {
    // Values can be negative — that extends the clip region beyond the element's box,
    // allowing content that overflows (like frame labels) to remain visible as long as
    // it's within the parent frame's bounds.
    const topClip = ct - worldPos[1]
    const leftClip = cl - worldPos[0]
    const bottomClip = (worldPos[1] + block.size[1]) - cb
    const rightClip = (worldPos[0] + block.size[0]) - cr

    if (topClip <= 0 && leftClip <= 0 && bottomClip <= 0 && rightClip <= 0) return undefined

    return `inset(${topClip}px ${rightClip}px ${bottomClip}px ${leftClip}px)`
  }

  // Rotated block: transform clip rect corners into block's local space
  const tl = worldToBlockLocal(cl, ct, block, worldPos)
  const tr = worldToBlockLocal(cr, ct, block, worldPos)
  const br = worldToBlockLocal(cr, cb, block, worldPos)
  const bl = worldToBlockLocal(cl, cb, block, worldPos)

  return `polygon(${tl[0]}px ${tl[1]}px, ${tr[0]}px ${tr[1]}px, ${br[0]}px ${br[1]}px, ${bl[0]}px ${bl[1]}px)`
}

function getBlockStyle(data: BlockData) {
  const { block, opacity } = data
  const heldByColor = getHeldByColor(data)
  const opacityValue = opacity !== null ? opacity.value / 255 : 1
  // Suppress the frame clip while editing so the Tiptap caret stays visible
  // as the text grows past the parent frame's bounds.
  const clipPath = data.edited ? undefined : getFrameClipPath(data)
  const worldPos = resolveWorldPosition(data)

  return {
    position: 'absolute' as const,
    left: `${worldPos[0]}px`,
    top: `${worldPos[1]}px`,
    width: `${block.size[0]}px`,
    height: `${block.size[1]}px`,
    transform: getBlockTransform(block),
    opacity: opacityValue,
    pointerEvents: 'none' as const,
    userSelect: 'none' as const,
    '--wov-held-by-color': heldByColor ?? undefined,
    // Delay fade-in (0→1) to allow dimensions to settle, but hide immediately (1→0)
    transition: opacityValue === 1 ? 'opacity 0ms 32ms' : undefined,
    clipPath,
  }
}
</script>

<template>
  <div
    ref="containerRef"
    class="wov-root"
    :style="{
      position: 'relative',
      width: '100%',
      height: '100%',
      overflow: 'hidden',
    }"
  >
    <!-- Background layer -->
    <slot v-if="background" name="background" :background="background">
      <CanvasBackground :background="background" />
    </slot>

    <template v-for="layer in blockLayers" :key="layer.class">
      <slot v-if="layer.stratum === 'content'" name="render-layer" />
      <div
        :class="layer.class"
        :style="{
          position: 'absolute',
          transformOrigin: '0 0',
          transform: `scale(${cameraRef.zoom}) translate(${-cameraRef.left}px, ${-cameraRef.top}px)`,
          '--wov-zoom': cameraRef.zoom,
        }"
      >
        <template v-for="blockData in sortedBlocks" :key="blockData.value.entityId">
          <div
            v-if="blockData.value.stratum === layer.stratum && !omitBlockTagSet.has(blockData.value.block.tag)"
            :data-entity-id="blockData.value.entityId"
            :style="getBlockStyle(blockData.value)"
            :data-selected="blockData.value.selected || undefined"
            :data-held-by-other="
              getHeldByColor(blockData.value) !== null || undefined
            "
            :data-hovered="blockData.value.hovered || undefined"
            :data-edited="blockData.value.edited || undefined"
            class="wov-block"
          >
            <slot
              :name="`block:${blockData.value.block.tag}`"
              v-bind="blockData.value"
            >
              <component
                :is="blockComponents[blockData.value.block.tag]"
                v-if="blockComponents[blockData.value.block.tag]"
                v-bind="blockData.value"
              />
            </slot>
          </div>
        </template>
      </div>
    </template>

    <!-- User cursors layer -->
    <slot
      v-if="editorRef"
      name="user-cursors"
      :users="usersArray"
      :current-session-id="parsedUser.sessionId"
      :camera="cameraRef"
    >
      <UserCursors
        :users="usersArray"
        :current-session-id="parsedUser.sessionId"
        :camera="cameraRef"
      />
    </slot>

    <!-- Floating menu -->
    <FloatingMenu v-if="editorRef">
      <template #default="menuProps">
        <slot name="floating-menu" v-bind="menuProps" />
      </template>
    </FloatingMenu>

    <!-- User presence -->
    <slot v-if="editorRef" name="user-presence" :users="usersArray">
      <UserPresence :users="usersArray" />
    </slot>

    <!-- Toolbar (wait for editor so Controls has correct initial values) -->
    <slot v-if="editorRef" name="toolbar">
      <Toolbar />
    </slot>

    <!-- Default slot for custom UI overlays -->
    <slot v-if="editorRef" />

    <!-- Offline indicator -->
    <slot name="offline-indicator" :is-online="isOnline">
      <OfflineIndicator :is-online="isOnline" />
    </slot>

    <!-- Version mismatch overlay -->
    <slot name="version-mismatch" :version-mismatch="versionMismatch">
      <VersionMismatch :version-mismatch="versionMismatch" />
    </slot>

    <!-- Back to content button -->
    <slot name="back-to-content">
      <BackToContentButton />
    </slot>

    <!-- Loading overlay -->
    <slot name="loading" :is-loading="isLoading">
      <LoadingOverlay :is-loading="isLoading" />
    </slot>

    <!-- File drag-drop zone (set slot to empty to disable) -->
    <slot v-if="editorRef" name="file-drop-zone">
      <FileDropZone />
    </slot>

    <!-- Clipboard handler (copy, cut, paste) -->
    <ClipboardHandler v-if="editorRef" :options="props.copyPaste" />

    <!-- App-wide tooltip host. Teleports to <body>, driven by the module-level
         tooltip singleton, so it renders tooltips for any button on the page —
         inside the canvas or outside. No need for consumers to mount anything. -->
    <MenuTooltip />
  </div>
</template>

<style>
/* Shared menu button styles */
.wov-menu-button {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 4px;
  padding: 0 8px;
}

.wov-menu-dropdown {
  display: flex;
  background-color: var(--wov-gray-700);
  border-radius: var(--wov-menu-border-radius);
  overflow: hidden;
  box-shadow:
    0px 0px 0.5px rgba(0, 0, 0, 0.18),
    0px 3px 8px rgba(0, 0, 0, 0.1),
    0px 1px 3px rgba(0, 0, 0, 0.1);
}

.wov-menu-option {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  background: transparent;
  color: var(--wov-gray-100);
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.wov-menu-option:hover {
  background-color: var(--wov-gray-600);
}

.wov-menu-option.is-active {
  background-color: var(--wov-primary);
}
</style>
