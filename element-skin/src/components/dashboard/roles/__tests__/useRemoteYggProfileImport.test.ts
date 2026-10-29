import { ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import { describe, expect, it, vi } from 'vitest'
import {
  remoteYggImportPayload,
  remoteYggImportResultMessage,
  selectedRemoteYggProfiles,
  useRemoteYggProfileImport,
  type RemoteYggImportDeps,
} from '../useRemoteYggProfileImport'
import { beforeUnload, deferred, mountRoleFlow } from './roleFlowHarness'
import {
  importResult,
  invalidations,
  knownFailure,
  remoteCredentials,
  remoteProfiles,
  selectedPayload,
} from './fixtures/roleCreationFlows'

async function mountImport(overrides: Partial<RemoteYggImportDeps> = {}) {
  const actorKey = ref<string | null>('1:owner')
  const allowed = ref(true)
  const blocked = ref(false)
  const getProfiles = vi
    .fn()
    .mockResolvedValue({ data: { items: structuredClone(remoteProfiles) } })
  const importProfiles = vi.fn().mockResolvedValue({ data: importResult() })
  const onImported = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const success = vi.fn(),
    warning = vi.fn(),
    error = vi.fn()
  const mounted = await mountRoleFlow(() =>
    useRemoteYggProfileImport({
      actorKey,
      allowed,
      blocked,
      getProfiles,
      importProfiles,
      onImported,
      success,
      warning,
      error,
      ...overrides,
    }),
  )
  mounted.flow.showYggImportDialog.value = true
  function credentials() {
    mounted.flow.yggApiUrl.value = remoteCredentials.api_url
    mounted.flow.yggUsername.value = remoteCredentials.username
    mounted.flow.yggPassword.value = remoteCredentials.password
  }
  async function preview(selection: string[] = []) {
    credentials()
    await mounted.flow.getYggProfiles()
    mounted.flow.selectedYggProfiles.value = selection
  }
  return {
    ...mounted,
    actorKey,
    allowed,
    blocked,
    getProfiles,
    importProfiles,
    onImported,
    success,
    warning,
    error,
    credentials,
    preview,
  }
}

describe('remote Ygg import data helpers', () => {
  it('selects in source order and builds exact payloads without stale ids', () => {
    expect(selectedRemoteYggProfiles(remoteProfiles, ['missing', 'p2', 'p1'])).toEqual(
      remoteProfiles.slice(0, 2),
    )
    expect(remoteYggImportPayload(remoteProfiles.slice(0, 2))).toEqual(selectedPayload)
  })
  it('formats success and partial results exactly', () => {
    expect(remoteYggImportResultMessage(importResult())).toEqual({
      type: 'success',
      message: '成功导入 2 个角色',
    })
    expect(remoteYggImportResultMessage(importResult(1, 3))).toEqual({
      type: 'warning',
      message: '已导入 1 个角色，3 个失败',
    })
  })
})

describe('remote Ygg import protected workflow', () => {
  it('rejects incomplete input and protects only an actual draft', async () => {
    const { flow, getProfiles, warning } = await mountImport()
    expect(beforeUnload()).toBe(false)
    await flow.getYggProfiles()
    expect(warning).toHaveBeenCalledExactlyOnceWith('请填写完整信息')
    expect(getProfiles).not.toHaveBeenCalled()
    expect(flow.yggStep.value).toBe('input')
    expect(flow.yggLoading.value).toBe(false)
  })
  it('previews once, clears all credential inputs and leaves every profile unselected', async () => {
    const pending = deferred<{ data: { items: typeof remoteProfiles } }>()
    const { flow, getProfiles, credentials } = await mountImport()
    getProfiles.mockReturnValueOnce(pending.promise)
    credentials()
    const request = flow.getYggProfiles()
    await flow.getYggProfiles()
    expect(getProfiles).toHaveBeenCalledExactlyOnceWith(remoteCredentials)
    expect(beforeUnload()).toBe(true)
    pending.resolve({ data: { items: structuredClone(remoteProfiles) } })
    await request
    expect(flow.yggProfiles.value).toEqual(remoteProfiles)
    expect(flow.selectedYggProfiles.value).toEqual([])
    expect(flow.yggStep.value).toBe('select')
    expect(flow.yggApiUrl.value).toBe('')
    expect(flow.yggUsername.value).toBe('')
    expect(flow.yggPassword.value).toBe('')
    expect(beforeUnload()).toBe(true)
  })
  it('keeps an empty preview on the input step and clears on close', async () => {
    const { flow, getProfiles, preview, warning } = await mountImport()
    getProfiles.mockResolvedValueOnce({ data: { items: [] } })
    await preview()
    expect(warning).toHaveBeenCalledExactlyOnceWith('该账户下没有角色')
    expect(flow.yggStep.value).toBe('input')
    expect(flow.yggProfiles.value).toEqual([])
    expect(flow.yggApiUrl.value).toBe('')
    expect(flow.yggUsername.value).toBe('')
    expect(flow.yggPassword.value).toBe('')
    expect(beforeUnload()).toBe(false)
    flow.showYggImportDialog.value = false
    expect(flow.yggApiUrl.value).toBe('')
    expect(flow.yggUsername.value).toBe('')
    expect(flow.yggPassword.value).toBe('')
    expect(flow.selectedYggProfiles.value).toEqual([])
    expect(beforeUnload()).toBe(false)
  })
  it('does not preview again on the selection step and clears its source context on close', async () => {
    const { flow, preview, getProfiles, importProfiles, warning } = await mountImport()
    await preview()
    flow.selectedYggProfiles.value = ['p2']
    await flow.getYggProfiles()
    expect(flow.yggStep.value).toBe('select')
    expect(flow.selectedYggProfiles.value).toEqual(['p2'])
    expect(getProfiles).toHaveBeenCalledTimes(1)
    expect(warning).not.toHaveBeenCalled()
    flow.showYggImportDialog.value = false
    flow.showYggImportDialog.value = true
    expect(flow.yggStep.value).toBe('input')
    expect(flow.yggProfiles.value).toEqual([])
    expect(flow.selectedYggProfiles.value).toEqual([])
    flow.yggProfiles.value = structuredClone(remoteProfiles)
    flow.selectedYggProfiles.value = ['p2']
    await flow.importYggProfile()
    expect(importProfiles).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalledExactlyOnceWith('请重新获取角色并选择有效角色')
  })
  it('ignores a preview if its input changed before the response', async () => {
    const pending = deferred<{ data: { items: typeof remoteProfiles } }>()
    const { flow, credentials, getProfiles } = await mountImport()
    credentials()
    getProfiles.mockReturnValueOnce(pending.promise)
    const request = flow.getYggProfiles()
    flow.yggApiUrl.value = 'https://another.example/api'
    pending.resolve({ data: { items: structuredClone(remoteProfiles) } })
    await request
    expect(flow.yggStep.value).toBe('input')
    expect(flow.yggProfiles.value).toEqual([])
    expect(flow.yggApiUrl.value).toBe('https://another.example/api')
    expect(flow.yggUsername.value).toBe(remoteCredentials.username)
    expect(flow.yggPassword.value).toBe(remoteCredentials.password)
    expect(flow.yggLoading.value).toBe(false)
  })
  it('sends one import snapshot and clears credentials before refreshing', async () => {
    const pending = deferred<{ data: ReturnType<typeof importResult> }>()
    const { flow, preview, importProfiles, onImported, success, router } = await mountImport()
    await preview()
    flow.selectedYggProfiles.value = ['p2', 'p1']
    importProfiles.mockReturnValueOnce(pending.promise)
    const request = flow.importYggProfile()
    await flow.importYggProfile()
    expect(flow.yggStep.value).toBe('select')
    expect(importProfiles).toHaveBeenCalledExactlyOnceWith({
      api_url: remoteCredentials.api_url,
      profiles: selectedPayload,
    })
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm')
    await router.push('/other')
    expect(router.currentRoute.value.path).toBe('/')
    onImported.mockImplementation(async () => {
      expect(flow.showYggImportDialog.value).toBe(false)
      expect(flow.yggPassword.value).toBe('')
      expect(flow.yggProfiles.value).toEqual([])
    })
    pending.resolve({ data: importResult() })
    await request
    expect(success).toHaveBeenCalledExactlyOnceWith('成功导入 2 个角色')
    expect(onImported).toHaveBeenCalledExactlyOnceWith()
    expect(flow.yggLoading.value).toBe(false)
    expect(beforeUnload()).toBe(false)
  })
  it('rejects missing or stale selections and refuses requests without permission', async () => {
    const { flow, preview, importProfiles, allowed } = await mountImport()
    await preview()
    flow.selectedYggProfiles.value = []
    await flow.importYggProfile()
    flow.selectedYggProfiles.value = ['p1', 'missing']
    await flow.importYggProfile()
    expect(importProfiles).not.toHaveBeenCalled()
    allowed.value = false
    expect(flow.showYggImportDialog.value).toBe(false)
    expect(flow.yggPassword.value).toBe('')
    await flow.importYggProfile()
    expect(importProfiles).not.toHaveBeenCalled()
  })
  it.each([
    { success: 1, failure: 1, closed: true },
    { success: 0, failure: 2, closed: false },
  ])(
    'preserves confirmed partial results ($success succeeded, $failure failed)',
    async (result) => {
      const { flow, preview, importProfiles, onImported, warning } = await mountImport()
      await preview(['p1', 'p2'])
      importProfiles.mockResolvedValueOnce({ data: importResult(result.success, result.failure) })
      await flow.importYggProfile()
      expect(warning).toHaveBeenCalledExactlyOnceWith(
        `已导入 ${result.success} 个角色，${result.failure} 个失败`,
      )
      expect(flow.showYggImportDialog.value).toBe(!result.closed)
      expect(onImported).toHaveBeenCalledTimes(result.closed ? 1 : 0)
      expect(flow.yggApiUrl.value).toBe('')
      expect(flow.yggUsername.value).toBe('')
      expect(flow.yggPassword.value).toBe('')
      expect(flow.selectedYggProfiles.value).toEqual(result.closed ? [] : ['p1', 'p2'])
      if (!result.closed) {
        expect(importProfiles).toHaveBeenCalledTimes(1)
        importProfiles.mockResolvedValueOnce({ data: importResult() })
        await flow.importYggProfile()
        expect(importProfiles).toHaveBeenLastCalledWith({
          api_url: remoteCredentials.api_url,
          profiles: selectedPayload,
        })
        expect(flow.showYggImportDialog.value).toBe(false)
      }
    },
  )
  it('preserves failed drafts and distinguishes unknown write results without automatic retry', async () => {
    const { flow, credentials, getProfiles, importProfiles, error } = await mountImport()
    credentials()
    getProfiles.mockRejectedValueOnce(knownFailure)
    await flow.getYggProfiles()
    expect(flow.yggPassword.value).toBe(remoteCredentials.password)
    expect(flow.yggStep.value).toBe('input')
    await flow.getYggProfiles()
    flow.selectedYggProfiles.value = ['p1', 'p2']
    importProfiles.mockRejectedValueOnce(new Error('network lost'))
    await flow.importYggProfile()
    expect(error).toHaveBeenLastCalledWith(
      '导入失败: network lost；未能确认写入结果，请核对后再重试',
    )
    expect(flow.yggStep.value).toBe('select')
    expect(flow.selectedYggProfiles.value).toEqual(['p1', 'p2'])
    expect(flow.yggPassword.value).toBe('')
    expect(flow.yggLoading.value).toBe(false)
    expect(importProfiles).toHaveBeenCalledTimes(1)
  })
  it('reports post-import read failure separately without restoring a successful draft', async () => {
    const { flow, preview, onImported, success, warning, error, importProfiles } =
      await mountImport()
    await preview(['p1', 'p2'])
    onImported.mockRejectedValueOnce(new Error('read failed'))
    await flow.importYggProfile()
    expect(success).toHaveBeenCalledExactlyOnceWith('成功导入 2 个角色')
    expect(warning).toHaveBeenCalledExactlyOnceWith('导入结果已确认，但页面信息刷新失败')
    expect(error).not.toHaveBeenCalled()
    expect(flow.yggPassword.value).toBe('')
    await flow.importYggProfile()
    expect(importProfiles).toHaveBeenCalledTimes(1)
  })
  it.each(['preview', 'import'] as const)(
    'isolates late %s responses from a newer request',
    async (phase) => {
      for (const change of invalidations) {
        const {
          flow,
          actorKey,
          allowed,
          credentials,
          preview,
          getProfiles,
          importProfiles,
          onImported,
          success,
          error,
          unmount,
        } = await mountImport()
        const old = deferred<{ data: unknown }>(),
          newer = deferred<{ data: unknown }>()
        const api = phase === 'preview' ? getProfiles : importProfiles
        if (phase === 'import') await preview(['p1', 'p2'])
        else credentials()
        api.mockReturnValueOnce(old.promise)
        const request = phase === 'preview' ? flow.getYggProfiles() : flow.importYggProfile()
        if (change === 'unmount') unmount()
        else if (change === 'permission') allowed.value = false
        else if (change === 'close') flow.showYggImportDialog.value = false
        else actorKey.value = change === 'account' ? '1:other' : '2:owner'
        expect(flow.yggPassword.value).toBe('')
        if (change !== 'unmount') {
          allowed.value = true
          flow.showYggImportDialog.value = true
          if (phase === 'import') await preview(['p1', 'p2'])
          else credentials()
          api.mockReturnValueOnce(newer.promise)
          const next = phase === 'preview' ? flow.getYggProfiles() : flow.importYggProfile()
          old.resolve({
            data: phase === 'preview' ? { items: structuredClone(remoteProfiles) } : importResult(),
          })
          await request
          expect(flow.yggLoading.value).toBe(true)
          expect(flow.showYggImportDialog.value).toBe(true)
          expect(onImported).not.toHaveBeenCalled()
          expect(success).not.toHaveBeenCalled()
          newer.resolve({
            data: phase === 'preview' ? { items: structuredClone(remoteProfiles) } : importResult(),
          })
          await next
        } else {
          old.reject(knownFailure)
          await request
          expect(error).not.toHaveBeenCalled()
          expect(onImported).not.toHaveBeenCalled()
        }
        unmount()
      }
    },
  )
})
