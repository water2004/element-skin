import { createApp, defineComponent, h, ref } from 'vue'
import { createPinia } from 'pinia'
import { ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/stores/session'
import { useViewerSession } from '../useViewerSession'
import { viewerActor, viewerInvalidations } from './fixtures/viewerSession'

vi.mock('../useUnsavedChangesGuard', () => ({ useUnsavedChangesGuard: vi.fn() }))

const cleanup: Array<() => void> = []
beforeEach(() => {
  vi.spyOn(ElMessage, 'error').mockImplementation(() => ({ close: vi.fn() }))
})
afterEach(() => {
  cleanup.splice(0).forEach((dispose) => dispose())
  vi.restoreAllMocks()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function mountViewer() {
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  session.user = structuredClone(viewerActor)
  const open = ref(true)
  const key = ref('role-a')
  let flow!: ReturnType<typeof useViewerSession>
  const app = createApp(
    defineComponent({
      setup() {
        flow = useViewerSession(open, key)
        return () => h('div')
      },
    }),
  )
  const host = document.createElement('div')
  app.use(pinia).mount(host)
  const dispose = () => {
    app.unmount()
    host.remove()
  }
  cleanup.push(dispose)
  return { flow, session, open, key, dispose }
}

describe('viewer command lifetime', () => {
  it.each(viewerInvalidations)(
    'drops pending work and name drafts on %s changes',
    async (change) => {
      const { flow, session, open } = mountViewer()
      const pending = deferred<void>()
      const applied = vi.fn()
      flow.dirty.value = true
      const result = flow.run(
        async (current) => {
          await pending.promise
          if (current()) applied()
        },
        '更新失败',
        true,
      )
      expect(flow.busy.value).toBe(true)
      if (change === 'generation') session.generation++
      else if (change === 'account') session.user!.id = 'other-user'
      else session.user!.permissions = ['profile.read.owned']
      expect(open.value).toBe(false)
      expect(flow.dirty.value).toBe(false)
      expect(flow.busy.value).toBe(false)
      pending.resolve()
      expect(await result).toBe(false)
      expect(applied).not.toHaveBeenCalled()
      expect(ElMessage.error).not.toHaveBeenCalled()
    },
  )

  it('keeps a reopened viewer locked when an older command fails', async () => {
    const { flow, open, key } = mountViewer()
    const old = deferred<void>()
    const fresh = deferred<void>()
    const previous = flow.run(() => old.promise, '旧操作失败')
    open.value = false
    key.value = 'role-b'
    open.value = true
    const current = flow.run(() => fresh.promise, '新操作失败')
    old.reject(new Error('late failure'))
    expect(await previous).toBe(false)
    expect(flow.busy.value).toBe(true)
    expect(ElMessage.error).not.toHaveBeenCalled()
    const duplicate = vi.fn()
    expect(await flow.run(duplicate, '重复操作')).toBe(false)
    expect(duplicate).not.toHaveBeenCalled()
    fresh.resolve()
    expect(await current).toBe(true)
    expect(flow.busy.value).toBe(false)
  })

  it('does not use an old discard confirmation to close a new account viewer', async () => {
    const { flow, open, session } = mountViewer()
    const pending = deferred<'confirm'>()
    vi.spyOn(ElMessageBox, 'confirm').mockReturnValue(pending.promise)
    flow.dirty.value = true
    const allowed = flow.allowChange()
    session.generation++
    open.value = true
    flow.dirty.value = true
    pending.resolve('confirm')
    expect(await allowed).toBe(false)
    expect(open.value).toBe(true)
    expect(flow.dirty.value).toBe(true)
  })

  it('blocks other writes during name editing and allows exactly one name save', async () => {
    const { flow } = mountViewer()
    flow.dirty.value = true
    const otherWrite = vi.fn()
    expect(await flow.run(otherWrite, '更新失败')).toBe(false)
    expect(otherWrite).not.toHaveBeenCalled()
    const pending = deferred<void>()
    const saving = flow.run(() => pending.promise, '保存名称失败', true)
    expect(await flow.allowChange()).toBe(false)
    expect(await flow.run(otherWrite, '更新失败', true)).toBe(false)
    pending.resolve()
    expect(await saving).toBe(true)
    expect(flow.busy.value).toBe(false)
  })

  it('drops late errors and callback updates after unmount', async () => {
    const { flow, dispose } = mountViewer()
    const pending = deferred<void>()
    const saved = flow.run(() => pending.promise, '更新失败')
    dispose()
    cleanup.pop()
    pending.reject(new Error('late failure'))
    expect(await saved).toBe(false)
    expect(flow.busy.value).toBe(false)
    expect(ElMessage.error).not.toHaveBeenCalled()
  })
})
