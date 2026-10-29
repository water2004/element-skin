import { createApp } from 'vue'
import { Box3, PerspectiveCamera, Vector3 } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { PlayerObject } from 'skinview3d'
import { ElIcon, ElRadioButton, ElRadioGroup } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CapeViewer from '../CapeViewer.vue'
import { capeLoadTimings, capeSnapshotFixture as fixture } from './fixtures/capeSnapshot'

const mocks = vi.hoisted(() => ({
  SkinViewer: vi.fn(),
  canvasToBlob: vi.fn(),
  getCachedImageUrl: vi.fn(),
  setCachedImageUrl: vi.fn(),
}))
vi.mock('skinview3d', async (importOriginal) => ({
  ...(await importOriginal<typeof import('skinview3d')>()),
  SkinViewer: mocks.SkinViewer,
}))
vi.mock('@/storage/renderCache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/storage/renderCache')>()),
  canvasToBlob: mocks.canvasToBlob,
  getCachedImageUrl: mocks.getCachedImageUrl,
  setCachedImageUrl: mocks.setCachedImageUrl,
}))

// Retain the installed library's real camera, controls and cape geometry;
// replace only WebGL and image loading so frame timing is deterministic.
class SnapshotViewer {
  readonly camera = new PerspectiveCamera(50, fixture.width / fixture.height, 0.1, 2000)
  readonly playerObject = new PlayerObject()
  readonly controls: OrbitControls
  readonly loaded = Promise.withResolvers<void>()
  readonly loadCape = vi.fn(() => this.loaded.promise)
  readonly dispose = vi.fn(() => this.controls.dispose())
  readonly render = vi.fn(() => {
    this.camera.updateMatrixWorld(true)
    this.playerObject.updateMatrixWorld(true)
    const bounds = new Box3().setFromObject(this.playerObject.cape)
    const ys: number[] = []
    for (const x of [bounds.min.x, bounds.max.x])
      for (const y of [bounds.min.y, bounds.max.y])
        for (const z of [bounds.min.z, bounds.max.z])
          ys.push(((1 - new Vector3(x, y, z).project(this.camera).y) * fixture.height) / 2)
    this.frame = { top: Math.min(...ys), bottom: Math.max(...ys) }
  })
  autoRotate = false
  frame: { top: number; bottom: number } | null = null
  private magnification = 0.9

  constructor(readonly options: { canvas: HTMLCanvasElement; renderPaused?: boolean }) {
    this.controls = new OrbitControls(this.camera, options.canvas)
  }

  set zoom(value: number) {
    this.magnification = value
    // SkinViewer.adjustCameraDistance normalizes the camera position when zoom changes.
    const distance = 4.5 + 16.5 / Math.tan((this.camera.fov * Math.PI) / 360) / value
    this.camera.position.multiplyScalar(distance / this.camera.position.length())
  }

  get zoom() {
    return this.magnification
  }

  advanceAnimationFrame() {
    if (!this.options.renderPaused) this.controls.update()
  }
}

const cleanup: Array<() => void> = []
const viewers: SnapshotViewer[] = []
const blob = new Blob(['stable snapshot'], { type: 'image/png' })

beforeEach(() => {
  vi.clearAllMocks()
  viewers.length = 0
  mocks.getCachedImageUrl.mockResolvedValue(null)
  mocks.canvasToBlob.mockResolvedValue(blob)
  mocks.setCachedImageUrl.mockResolvedValue(fixture.snapshot)
  mocks.SkinViewer.mockImplementation(function (options: SnapshotViewer['options']) {
    const viewer = new SnapshotViewer(options)
    viewers.push(viewer)
    return viewer
  })
})

afterEach(() => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
})

function mountSnapshot() {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(CapeViewer, {
    capeUrl: fixture.url,
    width: fixture.width,
    height: fixture.height,
    isStatic: true,
  })
  app.component('ElIcon', ElIcon)
  app.component('ElRadioButton', ElRadioButton)
  app.component('ElRadioGroup', ElRadioGroup)
  app.mount(host)
  cleanup.push(() => {
    app.unmount()
    host.remove()
  })
  return host
}

describe('static cape snapshot framing', () => {
  it.each(capeLoadTimings)(
    'keeps the complete cape visible when the texture loads $label',
    async ({ advanceFrame }) => {
      const host = mountSnapshot()
      await vi.waitFor(() => expect(viewers).toHaveLength(1))
      const viewer = viewers[0]!
      expect(viewer.loadCape).toHaveBeenCalledExactlyOnceWith(fixture.url, {
        backEquipment: 'cape',
      })
      if (advanceFrame) viewer.advanceAnimationFrame()
      viewer.loaded.resolve()
      await vi.waitFor(() =>
        expect(host.querySelector('img')?.getAttribute('src')).toBe(fixture.snapshot),
      )
      expect(viewer.frame!.top).toBeCloseTo(fixture.projectedTop, 6)
      expect(viewer.frame!.bottom).toBeCloseTo(fixture.projectedBottom, 6)
      expect(viewer.frame!.top).toBeGreaterThan(0)
      expect(viewer.frame!.bottom).toBeLessThan(fixture.height)
      expect(viewer.render).toHaveBeenCalledTimes(1)
      expect(viewer.dispose).toHaveBeenCalledTimes(1)
      expect(mocks.setCachedImageUrl).toHaveBeenCalledExactlyOnceWith(
        'viewer-snapshot',
        expect.any(String),
        blob,
      )
    },
  )
})
