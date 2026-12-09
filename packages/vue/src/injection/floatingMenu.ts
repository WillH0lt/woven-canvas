import type { EntityId } from '@woven-canvas/core'
import type { ComputedRef, InjectionKey, Ref } from 'vue'

/** Context provided by FloatingMenu */
export interface FloatingMenuContext {
  selectedIds: ComputedRef<EntityId[]>
  commonComponents: ComputedRef<Set<string>>
  showOperations?: ComputedRef<boolean>
  /**
   * Element inside the menu that popups render into, so they move and fade
   * with the menu instead of chasing it. Null while the menu is hidden.
   */
  popupContainer?: Ref<HTMLElement | null>
}

/** Injection key for FloatingMenu context */
export const FLOATING_MENU_KEY: InjectionKey<FloatingMenuContext> = Symbol.for('__woven_canvas_floating_menu__')
