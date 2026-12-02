import { afterEach, expect, it, vi } from 'vitest'
import { createHeroScene } from '../useHeroScene'

const calls = vi.hoisted(() => [] as unknown[][])
vi.mock('three', async (load) => ({
  ...(await load<typeof import('three')>()),
  WebGLRenderer: class {
    setDrawingBufferSize(...size: number[]) {
      calls.push(['size', ...size])
    }
    setClearColor() {}
    clear() {
      calls.push(['draw'])
    }
    dispose() {}
  },
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  calls.length = 0
})

it('coalesces resize events and draws at the new size even inside the frame limit', () => {
  let frame: FrameRequestCallback
  let now = 100
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frame = callback
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.stubGlobal('devicePixelRatio', 1)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const canvas = document.createElement('canvas')
  const rect = vi.spyOn(canvas, 'getBoundingClientRect')
  rect.mockReturnValue(new DOMRect(0, 0, 1280, 720))
  const scene = createHeroScene({ maxFps: 10 })
  try {
    scene.setTarget(canvas)
    scene.start()
    frame!(now)
    expect(calls.splice(0)).toEqual([['size', 1280, 720, 1], ['draw']])

    window.dispatchEvent(new Event('resize'))
    rect.mockReturnValue(new DOMRect(0, 0, 390, 844))
    window.dispatchEvent(new Event('resize'))
    expect(calls).toEqual([])
    frame!(++now)
    expect(calls.splice(0)).toEqual([['size', 390, 844, 1], ['draw']])

    window.dispatchEvent(new Event('resize'))
    frame!(++now)
    expect(calls).toEqual([])
    vi.stubGlobal('devicePixelRatio', 2)
    window.dispatchEvent(new Event('resize'))
    frame!(++now)
    expect(calls).toEqual([['size', 390, 844, 1.5], ['draw']])
  } finally {
    scene.destroy()
  }
})
