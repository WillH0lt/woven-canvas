import { mount, type VueWrapper } from '@vue/test-utils'
import { Block, EndCrop, ToggleCrop, TransformBoxState } from '@woven-canvas/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref, shallowRef } from 'vue'

const { setCropScale } = vi.hoisted(() => ({ setCropScale: vi.fn() }))

// jsdom can't lay anything out, so skip the positioning
vi.mock('@floating-ui/vue', async () => {
  const { ref } = await import('vue')
  return {
    useFloating: () => ({ floatingStyles: ref({}) }),
    offset: () => ({}),
    flip: () => ({}),
    shift: () => ({}),
    autoUpdate: vi.fn(() => () => {}),
  }
})

vi.mock('@woven-canvas/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@woven-canvas/core')>()),
  setCropScale,
}))

const ctx = { fake: 'context' }
const editor = { blockDefs: { image: { canCrop: true }, tape: { canCrop: false } } as Record<string, unknown> }

vi.mock('../src/composables/useEditorContext', () => ({
  useEditorContext: () => ({
    getEditor: () => editor,
    nextEditorTick: (callback: (ctx: unknown) => void) => callback(ctx),
  }),
}))

const blocks = shallowRef(new Map<number, unknown>())
const images = shallowRef(new Map<number, unknown>())

vi.mock('../src/composables/useComponents', () => ({
  useComponents: (_entityIds: unknown, componentDef: unknown) => (componentDef === Block ? blocks : images),
}))

const transformBoxState = ref<{ state: string; transformBoxId: number | null }>({
  state: TransformBoxState.Idle,
  transformBoxId: 7,
})

vi.mock('../src/composables/useSingleton', () => ({
  useSingleton: () => transformBoxState,
}))

import CropButton from '../src/components/buttons/CropButton.vue'
import { useTooltipSingleton } from '../src/composables/useTooltipSingleton'
import { FLOATING_MENU_KEY } from '../src/injection'

const IMAGE = 1

/** A centred crop that magnifies the image by `scale`. */
function cropAtScale(scale: number): number[] {
  const half = 0.5 / scale
  return [0.5 - half, 0.5 - half, 0.5 + half, 0.5 + half]
}

describe('CropButton', () => {
  let container: HTMLDivElement
  let wrapper: VueWrapper
  const toggleCrop = vi.spyOn(ToggleCrop, 'spawn')
  const endCrop = vi.spyOn(EndCrop, 'spawn')

  function mountButton(entityIds: number[] = [IMAGE], provide: Record<string | symbol, unknown> = {}) {
    wrapper = mount(CropButton, {
      props: { entityIds },
      attachTo: container,
      global: { provide: { containerRef: ref(container), ...provide } },
    })
  }

  // The popup is teleported out of the component
  const popup = () => document.querySelector<HTMLElement>('.wov-crop-popup')
  const doneButton = () => popup()!.querySelector<HTMLButtonElement>('button[title="Done"]')!
  const slider = () => popup()!.querySelector<HTMLInputElement>('input[type="range"]')!

  async function setCrop(crop: number[]) {
    images.value = new Map([[IMAGE, { crop }]])
    await nextTick()
  }

  async function startCropping() {
    transformBoxState.value = { state: TransformBoxState.Cropping, transformBoxId: 7 }
    await nextTick()
  }

  async function stopCropping() {
    transformBoxState.value = { state: TransformBoxState.Idle, transformBoxId: 7 }
    await nextTick()
  }

  async function slideTo(position: number) {
    slider().value = String(position)
    slider().dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
  }

  beforeEach(() => {
    container = document.createElement('div')
    container.tabIndex = 0
    document.body.appendChild(container)

    blocks.value = new Map([[IMAGE, { tag: 'image' }]])
    images.value = new Map([[IMAGE, { crop: [0, 0, 1, 1] }]])
    transformBoxState.value = { state: TransformBoxState.Idle, transformBoxId: 7 }

    for (const spy of [toggleCrop, endCrop]) {
      spy.mockReset().mockReturnValue(0)
    }
    setCropScale.mockReset()
  })

  afterEach(() => {
    wrapper?.unmount()
    container.remove()
    useTooltipSingleton().reset()
  })

  describe('visibility', () => {
    it('shows for a single croppable image', () => {
      mountButton()

      expect(wrapper.find('.wov-menu-button').exists()).toBe(true)
    })

    it('hides for a multi-selection', () => {
      blocks.value = new Map([
        [IMAGE, { tag: 'image' }],
        [2, { tag: 'image' }],
      ])
      images.value = new Map([
        [IMAGE, { crop: [0, 0, 1, 1] }],
        [2, { crop: [0, 0, 1, 1] }],
      ])
      mountButton([IMAGE, 2])

      expect(wrapper.find('.wov-menu-button').exists()).toBe(false)
    })

    it('hides for a block that has not opted in to cropping', () => {
      blocks.value = new Map([[IMAGE, { tag: 'tape' }]])
      mountButton()

      expect(wrapper.find('.wov-menu-button').exists()).toBe(false)
    })

    it('hides for a block without an image', () => {
      images.value = new Map([[IMAGE, null]])
      mountButton()

      expect(wrapper.find('.wov-menu-button').exists()).toBe(false)
    })
  })

  it('toggles crop mode when clicked', async () => {
    mountButton()

    await wrapper.find('.wov-menu-button').trigger('click')

    expect(toggleCrop).toHaveBeenCalledWith(ctx)
  })

  it('marks the button active while cropping', async () => {
    mountButton()
    expect(wrapper.find('.wov-menu-button').classes()).not.toContain('wov-active')

    await startCropping()

    expect(wrapper.find('.wov-menu-button').classes()).toContain('wov-active')
  })

  describe('popup', () => {
    it('is only up while cropping', async () => {
      mountButton()
      expect(popup()).toBeNull()

      await startCropping()
      expect(Array.from(popup()!.children, (control) => control.getAttribute('title'))).toEqual(['Scale', 'Done'])

      await stopCropping()
      expect(popup()).toBeNull()
    })

    it('renders into the canvas container on its own', async () => {
      mountButton()
      await startCropping()

      expect(popup()!.parentElement).toBe(container)
    })

    // So that it moves and fades with the menu instead of chasing it
    it('renders into the floating menu when it is in one', async () => {
      const menu = document.createElement('div')
      container.appendChild(menu)
      mountButton([IMAGE], {
        [FLOATING_MENU_KEY as symbol]: {
          selectedIds: computed(() => [IMAGE]),
          commonComponents: computed(() => new Set<string>()),
          popupContainer: ref(menu),
        },
      })
      await startCropping()

      expect(popup()!.parentElement).toBe(menu)
    })

    it('finishes cropping from Done', async () => {
      mountButton()
      await startCropping()

      doneButton().click()

      expect(endCrop).toHaveBeenCalledWith(ctx)
    })

    it('takes the place of the button tooltip', async () => {
      const { activeTooltip } = useTooltipSingleton()
      mountButton()

      await wrapper.find('.wov-menu-button').trigger('mouseenter')
      expect(activeTooltip.value?.text).toBe('Crop')

      // Still hovered when the popup opens right above the button
      await startCropping()
      expect(activeTooltip.value).toBeNull()
    })
  })

  describe('scale slider', () => {
    it('starts at the low end for an image that just fills its crop', async () => {
      mountButton()
      await startCropping()

      expect(Number(slider().value)).toBe(0)
    })

    it('shows how far the image is scaled, logarithmically up to 3x', async () => {
      await setCrop(cropAtScale(2))
      mountButton()
      await startCropping()

      expect(Number(slider().value)).toBeCloseTo(Math.log(2) / Math.log(3), 2)
      expect(slider().getAttribute('aria-valuetext')).toBe('200%')

      await setCrop(cropAtScale(3))
      expect(Number(slider().value)).toBe(1)
    })

    it('scales the image when moved', async () => {
      mountButton()
      await startCropping()

      await slideTo(0.5)
      expect(setCropScale).toHaveBeenLastCalledWith(ctx, IMAGE, expect.closeTo(Math.sqrt(3), 5))

      await slideTo(0)
      expect(setCropScale).toHaveBeenLastCalledWith(ctx, IMAGE, 1)

      await slideTo(1)
      expect(setCropScale).toHaveBeenLastCalledWith(ctx, IMAGE, expect.closeTo(3, 5))
    })

    it('reaches as far as a crop made tighter with the handles', async () => {
      await setCrop(cropAtScale(10))
      mountButton()
      await startCropping()

      expect(Number(slider().value)).toBe(1)

      await slideTo(0.5)
      expect(setCropScale).toHaveBeenLastCalledWith(ctx, IMAGE, expect.closeTo(Math.sqrt(10), 5))
    })

    it('keeps that reach while cropping, and drops it afterwards', async () => {
      await setCrop(cropAtScale(10))
      mountButton()
      await startCropping()

      // Scaled back down, the thumb moves down the same range instead of staying at its end
      await setCrop(cropAtScale(2))
      expect(Number(slider().value)).toBeCloseTo(Math.log(2) / Math.log(10), 2)

      await stopCropping()
      await startCropping()
      expect(Number(slider().value)).toBeCloseTo(Math.log(2) / Math.log(3), 2)
    })

    it('keeps its own position while the thumb is dragged', async () => {
      mountButton()
      await startCropping()

      slider().dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await slideTo(0.4)

      // The crop that comes back lags the pointer; it must not tug the thumb back
      await setCrop(cropAtScale(1.1))
      expect(Number(slider().value)).toBeCloseTo(0.4, 5)

      window.dispatchEvent(new Event('pointerup'))
      await nextTick()
      expect(Number(slider().value)).toBeCloseTo(Math.log(1.1) / Math.log(3), 2)
    })

    it('hands the keyboard back to the canvas after a drag', async () => {
      mountButton()
      await startCropping()

      slider().dispatchEvent(new Event('pointerdown', { bubbles: true }))
      slider().focus()
      window.dispatchEvent(new Event('pointerup'))

      expect(document.activeElement).toBe(container)
    })

    // The canvas ignores key presses in form controls, so these need the slider's help
    it.each(['Enter', 'Escape'])('finishes cropping on %s', async (key) => {
      mountButton()
      await startCropping()
      slider().focus()

      slider().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))

      expect(endCrop).toHaveBeenCalledWith(ctx)
      expect(document.activeElement).toBe(container)
    })

    it('keeps cropping on the keys that move the thumb', async () => {
      mountButton()
      await startCropping()

      slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))

      expect(endCrop).not.toHaveBeenCalled()
    })
  })

  // A focused button would take the Enter that finishes cropping as a click
  // of its own and toggle crop mode straight back on.
  it('leaves keyboard focus on the canvas when a button is clicked', async () => {
    mountButton()
    await startCropping()

    for (const target of [wrapper.find('.wov-menu-button').element, doneButton()]) {
      const mousedown = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      target.dispatchEvent(mousedown)
      expect(mousedown.defaultPrevented).toBe(true)
    }

    // The slider needs its mousedown to be dragged at all
    const mousedown = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    slider().dispatchEvent(mousedown)
    expect(mousedown.defaultPrevented).toBe(false)
  })
})
