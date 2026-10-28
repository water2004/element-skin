import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTextureUpload } from '../useTextureUpload'
import { createDefaultUploadForm } from '../uploadForm'
import {
  rejectedUpload,
  selectedFile,
  sessionChanges,
  uploadRequests,
} from './fixtures/uploadFlowCases'

const api = vi.hoisted(() => ({ uploadTexture: vi.fn() }))
vi.mock('@/api/textures', () => api)

const cleanup: Array<() => void> = []
const revoke = vi.fn()
const createUrl = vi.fn()

beforeEach(() => {
  api.uploadTexture.mockReset().mockResolvedValue({ data: { hash: 'uploaded', type: 'skin' } })
  revoke.mockReset()
  createUrl.mockReset().mockImplementation((file: File) => `blob:${file.name}`)
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = revoke
    },
  )
  for (const type of ['success', 'warning', 'error'] as const) {
    vi.spyOn(ElMessage, type).mockImplementation(() => ({ close: vi.fn() }))
  }
})

afterEach(() => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

function deferred() {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

async function mountFlow() {
  const actorKey = ref<string | null>('1:user-a')
  const allowed = ref(true)
  const onUploaded = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  let flow!: ReturnType<typeof useTextureUpload>
  const page = defineComponent({
    setup() {
      flow = useTextureUpload({ actorKey, allowed, onUploaded })
      return () => null
    },
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: page },
      { path: '/other', component: { render: () => null } },
    ],
  })
  await router.push('/')
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(RouterView) }).use(router)
  app.mount(host)
  let disposed = false
  const unmount = () => {
    if (disposed) return
    disposed = true
    app.unmount()
    host.remove()
  }
  cleanup.push(unmount)
  flow.open.value = true
  return { flow, actorKey, allowed, onUploaded, router, unmount }
}

function unload() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('texture upload flow protection', () => {
  it('starts publicly visible and protects only actual draft changes', async () => {
    const { flow } = await mountFlow()
    expect(flow.form.value).toEqual(createDefaultUploadForm())
    expect(unload()).toBe(false)
    flow.form.value.is_public = false
    expect(unload()).toBe(true)
    flow.form.value.is_public = true
    expect(unload()).toBe(false)
    flow.handleFileChange(selectedFile())
    flow.form.value.note = 'Keep this note'
    flow.form.value.is_public = false
    flow.handleFileRemove()
    expect(flow.previewUrl.value).toBeNull()
    expect(flow.form.value).toEqual({
      ...createDefaultUploadForm(),
      note: 'Keep this note',
      is_public: false,
    })
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:texture.png')
    expect(api.uploadTexture).not.toHaveBeenCalled()
  })

  it.each(uploadRequests)('sends exactly one request for $name', async ({ changes, expected }) => {
    const { flow, onUploaded } = await mountFlow()
    const file = selectedFile()
    flow.handleFileChange(file)
    Object.assign(flow.form.value, changes)
    await flow.submit()
    expect(api.uploadTexture).toHaveBeenCalledTimes(1)
    const payload = api.uploadTexture.mock.calls[0]![0] as FormData
    expect(Object.fromEntries(payload.entries())).toEqual({ file: file.raw, ...expected })
    expect(onUploaded).toHaveBeenCalledExactlyOnceWith()
    expect(flow.open.value).toBe(false)
    expect(flow.uploading.value).toBe(false)
    expect(flow.form.value).toEqual(createDefaultUploadForm())
    expect(flow.previewUrl.value).toBeNull()
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:texture.png')
    expect(unload()).toBe(false)
  })

  it('rejects missing files, invalid types and lost permissions without a request', async () => {
    const { flow, allowed } = await mountFlow()
    await flow.submit()
    expect(ElMessage.error).toHaveBeenLastCalledWith('请选择文件')
    flow.handleFileChange(selectedFile())
    flow.form.value.texture_type = ''
    await flow.submit()
    expect(ElMessage.error).toHaveBeenLastCalledWith('请选择纹理类型')
    allowed.value = false
    await flow.submit()
    flow.open.value = true
    expect(flow.open.value).toBe(false)
    expect(api.uploadTexture).not.toHaveBeenCalled()
    expect(flow.form.value).toEqual(createDefaultUploadForm())
  })

  it('locks duplicate submits and file events while preserving the request snapshot', async () => {
    const pending = deferred()
    api.uploadTexture.mockReturnValueOnce(pending.promise)
    const { flow } = await mountFlow()
    const file = selectedFile()
    flow.handleFileChange(file)
    const request = flow.submit()
    await flow.submit()
    flow.handleFileRemove()
    flow.handleFileChange(selectedFile('another.png'))
    flow.handleFileExceed()
    expect(flow.form.value.file).toBe(file.raw)
    expect(flow.previewUrl.value).toBe('blob:texture.png')
    expect(createUrl).toHaveBeenCalledExactlyOnceWith(file.raw)
    expect(revoke).not.toHaveBeenCalled()
    expect(ElMessage.warning).not.toHaveBeenCalled()
    expect(api.uploadTexture).toHaveBeenCalledTimes(1)
    flow.form.value.is_public = false
    expect((api.uploadTexture.mock.calls[0]![0] as FormData).get('is_public')).toBe('true')
    pending.resolve()
    await request
  })

  it('keeps private input and preview after known failure and retries with the same fields', async () => {
    api.uploadTexture.mockRejectedValueOnce(rejectedUpload)
    const { flow, onUploaded } = await mountFlow()
    const file = selectedFile()
    flow.handleFileChange(file)
    Object.assign(flow.form.value, { note: 'Private cape', texture_type: 'cape', is_public: false })
    const draft = { ...flow.form.value }
    await flow.submit()
    expect(ElMessage.error).toHaveBeenLastCalledWith('上传失败: 提交的内容过大')
    expect(flow.form.value).toEqual(draft)
    expect(flow.previewUrl.value).toBe('blob:texture.png')
    expect(flow.open.value).toBe(true)
    expect(flow.uploading.value).toBe(false)
    expect(revoke).not.toHaveBeenCalled()
    expect(onUploaded).not.toHaveBeenCalled()
    await flow.submit()
    expect(api.uploadTexture).toHaveBeenCalledTimes(2)
    for (const [payload] of api.uploadTexture.mock.calls as [FormData][]) {
      expect(Object.fromEntries(payload.entries())).toEqual({
        file: file.raw,
        texture_type: 'cape',
        note: 'Private cape',
        is_public: 'false',
      })
    }
    expect(onUploaded).toHaveBeenCalledTimes(1)
    flow.open.value = true
    expect(flow.form.value).toEqual(createDefaultUploadForm())
  })

  it('reports an uncertain write without automatically retrying or clearing the draft', async () => {
    api.uploadTexture.mockRejectedValueOnce(new Error('Network Error'))
    const { flow, onUploaded } = await mountFlow()
    flow.handleFileChange(selectedFile())
    const draft = { ...flow.form.value }
    await flow.submit()
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith(
      '上传失败: Network Error；未能确认写入结果，请核对后再重试',
    )
    expect(api.uploadTexture).toHaveBeenCalledTimes(1)
    expect(flow.form.value).toEqual(draft)
    expect(flow.open.value).toBe(true)
    expect(flow.uploading.value).toBe(false)
    expect(onUploaded).not.toHaveBeenCalled()
    expect(revoke).not.toHaveBeenCalled()
  })

  it('separates successful upload from failed list reload', async () => {
    const { flow, onUploaded } = await mountFlow()
    onUploaded.mockRejectedValueOnce(new Error('Read failed'))
    flow.handleFileChange(selectedFile())
    await flow.submit()
    expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('上传成功')
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith('上传已完成，但衣柜列表刷新失败')
    expect(ElMessage.error).not.toHaveBeenCalled()
    expect(flow.open.value).toBe(false)
    expect(flow.form.value).toEqual(createDefaultUploadForm())
    expect(onUploaded).toHaveBeenCalledTimes(1)
    expect(api.uploadTexture).toHaveBeenCalledTimes(1)
  })

  it('keeps a reopened draft intact when the previous upload reload fails late', async () => {
    const reload = deferred()
    const { flow, onUploaded } = await mountFlow()
    onUploaded.mockReturnValueOnce(reload.promise)
    flow.handleFileChange(selectedFile())
    const request = flow.submit()
    await nextTick()
    expect(flow.open.value).toBe(false)
    flow.open.value = true
    flow.handleFileChange(selectedFile('new.png'))
    flow.form.value.is_public = false
    reload.reject(new Error('Read failed'))
    await request
    expect(flow.open.value).toBe(true)
    expect(flow.form.value.file?.name).toBe('new.png')
    expect(flow.form.value.is_public).toBe(false)
    expect(flow.previewUrl.value).toBe('blob:new.png')
    expect(ElMessage.warning).not.toHaveBeenCalled()
    expect(ElMessage.error).not.toHaveBeenCalled()
    expect(api.uploadTexture).toHaveBeenCalledTimes(1)
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:texture.png')
  })

  it('preserves a cancelled navigation draft, then cleans up only on actual departure', async () => {
    const confirm = vi
      .spyOn(ElMessageBox, 'confirm')
      .mockRejectedValueOnce('cancel')
      .mockResolvedValueOnce('confirm')
    const { flow, router } = await mountFlow()
    flow.handleFileChange(selectedFile())
    await router.push('/?tab=preview#file')
    expect(confirm).not.toHaveBeenCalled()
    await router.push('/other')
    expect(router.currentRoute.value.path).toBe('/')
    expect(flow.form.value.file?.name).toBe('texture.png')
    expect(revoke).not.toHaveBeenCalled()
    await router.push('/other')
    await nextTick()
    expect(router.currentRoute.value.path).toBe('/other')
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(flow.form.value).toEqual(createDefaultUploadForm())
    expect(flow.previewUrl.value).toBeNull()
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:texture.png')
    expect(unload()).toBe(false)
  })

  it('blocks app departure and requests a native unload prompt while uploading', async () => {
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    const pending = deferred()
    api.uploadTexture.mockReturnValueOnce(pending.promise)
    const { flow, router } = await mountFlow()
    flow.handleFileChange(selectedFile())
    const request = flow.submit()
    expect(unload()).toBe(true)
    await router.push('/other')
    expect(router.currentRoute.value.path).toBe('/')
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith(
      '操作正在进行，请完成后再离开或重新加载',
    )
    expect(confirm).not.toHaveBeenCalled()
    pending.resolve()
    await request
    expect(unload()).toBe(false)
  })

  for (const result of ['success', 'failure'] as const) {
    it.each(sessionChanges)(
      `ignores old ${result} after %s without unlocking a new upload`,
      async (change) => {
        const oldRequest = deferred()
        const newRequest = deferred()
        api.uploadTexture
          .mockReturnValueOnce(oldRequest.promise)
          .mockReturnValueOnce(newRequest.promise)
        const { flow, actorKey, allowed, onUploaded } = await mountFlow()
        flow.handleFileChange(selectedFile())
        const old = flow.submit()
        if (change === 'permission lost') allowed.value = false
        else actorKey.value = change === 'another account' ? '1:user-b' : '2:user-a'
        expect(flow.open.value).toBe(false)
        expect(flow.form.value).toEqual(createDefaultUploadForm())
        expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:texture.png')
        allowed.value = true
        flow.open.value = true
        flow.handleFileChange(selectedFile('new.png'))
        const current = flow.submit()
        if (result === 'success') oldRequest.resolve()
        else oldRequest.reject(rejectedUpload)
        await old
        expect(flow.uploading.value).toBe(true)
        expect(flow.open.value).toBe(true)
        expect(flow.form.value.file?.name).toBe('new.png')
        expect(flow.previewUrl.value).toBe('blob:new.png')
        expect(ElMessage.success).not.toHaveBeenCalled()
        expect(ElMessage.error).not.toHaveBeenCalled()
        expect(onUploaded).not.toHaveBeenCalled()
        newRequest.resolve()
        await current
        expect(onUploaded).toHaveBeenCalledTimes(1)
        expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('上传成功')
        expect(revoke.mock.calls).toEqual([['blob:texture.png'], ['blob:new.png']])
      },
    )

    it(`ignores late ${result} after unmount and releases the selected file`, async () => {
      const pending = deferred()
      api.uploadTexture.mockReturnValueOnce(pending.promise)
      const { flow, onUploaded, unmount } = await mountFlow()
      flow.handleFileChange(selectedFile())
      const request = flow.submit()
      unmount()
      if (result === 'success') pending.resolve()
      else pending.reject(rejectedUpload)
      await request
      expect(flow.form.value).toEqual(createDefaultUploadForm())
      expect(flow.previewUrl.value).toBeNull()
      expect(flow.uploading.value).toBe(false)
      expect(onUploaded).not.toHaveBeenCalled()
      expect(ElMessage.success).not.toHaveBeenCalled()
      expect(ElMessage.error).not.toHaveBeenCalled()
      expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:texture.png')
      expect(unload()).toBe(false)
    })
  }
})
