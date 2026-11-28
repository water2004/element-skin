import { createApp, defineComponent, h, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/stores/session'
import type { ExternalIdentity } from '@/api/types'
import { useIdentityManagement } from '../useIdentityManagement'
import {
  externalIdentity,
  identityAuthorization,
  identityManager,
  identityProvider,
  identityRename,
  invalidIdentityAuthorization,
} from './fixtures/identityManagement'

const api = vi.hoisted(() => ({
  getIdentityProviders: vi.fn(),
  getExternalIdentities: vi.fn(),
  getOfficialProfileBindings: vi.fn(),
  startIdentityAuthorization: vi.fn(),
  patchExternalIdentity: vi.fn(),
  deleteExternalIdentity: vi.fn(),
}))
vi.mock('@/api/identity', () => api)
vi.mock('@/api/official-profiles', () => ({
  getOfficialProfileBindings: api.getOfficialProfileBindings,
}))

const cleanup: Array<() => void> = []
beforeEach(() => {
  Object.values(api).forEach((mock) => mock.mockReset())
  api.getIdentityProviders.mockResolvedValue({
    data: { items: [structuredClone(identityProvider)] },
  })
  api.getExternalIdentities.mockResolvedValue({
    data: { items: [structuredClone(externalIdentity)] },
  })
  api.getOfficialProfileBindings.mockResolvedValue({ data: { items: [] } })
  api.startIdentityAuthorization.mockResolvedValue({
    data: { authorization_url: identityAuthorization },
  })
  api.patchExternalIdentity.mockResolvedValue({ data: undefined })
  api.deleteExternalIdentity.mockResolvedValue({ data: undefined })
  for (const tone of ['success', 'error', 'warning'] as const)
    vi.spyOn(ElMessage, tone).mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessageBox, 'close').mockImplementation(() => {})
})
afterEach(() => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  vi.restoreAllMocks()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}
async function flush() {
  for (let index = 0; index < 8; index++) await Promise.resolve()
  await nextTick()
}

async function mountFlow(loggedIn = true) {
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  session.user = loggedIn ? structuredClone(identityManager) : null
  const navigate = vi.fn()
  let flow!: ReturnType<typeof useIdentityManagement>
  const component = defineComponent({
    setup() {
      flow = useIdentityManagement(navigate)
      return () => h('div')
    },
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/identities', component },
      { path: '/other', component: { render: () => h('div') } },
    ],
  })
  await router.push('/identities')
  const app = createApp({ render: () => h(RouterView) })
    .use(pinia)
    .use(router)
  const host = document.createElement('div')
  app.mount(host)
  let mounted = true
  const unmount = () => {
    if (mounted) app.unmount()
    mounted = false
    host.remove()
  }
  cleanup.push(unmount)
  await flush()
  return { flow, session, navigate, router, unmount }
}

describe('external identity management commands', () => {
  it('waits for the account and reads only permitted data exactly once', async () => {
    const { flow, session } = await mountFlow(false)
    expect(api.getIdentityProviders).not.toHaveBeenCalled()
    expect(flow.blocked.value).toBe(true)
    session.user = {
      ...structuredClone(identityManager),
      permissions: ['external_identity.create.owned'],
    }
    await flush()
    expect(api.getIdentityProviders).toHaveBeenCalledExactlyOnceWith()
    expect(api.getExternalIdentities).not.toHaveBeenCalled()
    expect(api.getOfficialProfileBindings).not.toHaveBeenCalled()
    expect(flow.identities.value).toEqual([])
    expect(flow.linkProviders.value).toEqual([identityProvider])
    expect(flow.blocked.value).toBe(false)
  })

  it('locks before the label prompt, blocks competing commands and navigation, then saves one target', async () => {
    const pending = deferred<{ value: string; action: 'confirm' }>()
    const prompt = vi.spyOn(ElMessageBox, 'prompt').mockReturnValue(pending.promise)
    const { flow, router } = await mountFlow()
    const save = flow.renameIdentity(externalIdentity)
    await flow.renameIdentity(externalIdentity)
    await flow.removeIdentity(externalIdentity)
    await flow.connectProvider(identityProvider.id)
    flow.openAddIdentity()
    expect(prompt).toHaveBeenCalledTimes(1)
    expect(flow.showAddIdentityDialog.value).toBe(false)
    expect(flow.busy.value).toBe(true)
    await router.push('/other')
    expect(router.currentRoute.value.path).toBe('/identities')
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(true)
    pending.resolve({ value: identityRename.value, action: 'confirm' })
    await save
    expect(api.patchExternalIdentity).toHaveBeenCalledExactlyOnceWith(externalIdentity.id, {
      label: identityRename.expected,
    })
    expect(api.deleteExternalIdentity).not.toHaveBeenCalled()
    expect(api.startIdentityAuthorization).not.toHaveBeenCalled()
    expect(api.getExternalIdentities).toHaveBeenCalledTimes(2)
    expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('身份标签已更新')
    expect(flow.busy.value).toBe(false)
  })

  it.each(['cancel', 'close'])(
    'treats %s as a cancelled command without mutation or errors',
    async (reason) => {
      vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue(reason)
      const { flow } = await mountFlow()
      await flow.removeIdentity(externalIdentity)
      expect(api.deleteExternalIdentity).not.toHaveBeenCalled()
      expect(ElMessage.error).not.toHaveBeenCalled()
      expect(flow.identities.value).toEqual([externalIdentity])
      expect(flow.busy.value).toBe(false)
    },
  )

  it('drops a confirmation after permission loss and never writes the stale target', async () => {
    const pending = deferred<'confirm'>()
    vi.spyOn(ElMessageBox, 'confirm').mockReturnValue(pending.promise)
    const { flow, session } = await mountFlow()
    const remove = flow.removeIdentity(externalIdentity)
    session.user!.permissions = ['external_identity.read.owned']
    await flush()
    pending.resolve('confirm')
    await remove
    expect(ElMessageBox.close).toHaveBeenCalledTimes(1)
    expect(api.deleteExternalIdentity).not.toHaveBeenCalled()
    expect(flow.identities.value).toEqual([externalIdentity])
    expect(flow.busy.value).toBe(false)
    expect(ElMessage.success).not.toHaveBeenCalled()
  })

  it('keeps the new session command locked when an older confirmation resolves', async () => {
    const old = deferred<'confirm'>()
    const fresh = deferred<'confirm'>()
    vi.spyOn(ElMessageBox, 'confirm')
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(fresh.promise)
    const { flow, session } = await mountFlow()
    const previous = flow.removeIdentity(externalIdentity)
    session.generation++
    await flush()
    const current = flow.removeIdentity(externalIdentity)
    old.resolve('confirm')
    await previous
    expect(flow.busy.value).toBe(true)
    expect(api.deleteExternalIdentity).not.toHaveBeenCalled()
    fresh.reject('cancel')
    await current
    expect(flow.busy.value).toBe(false)
    expect(ElMessage.error).not.toHaveBeenCalled()
  })

  it('preserves the known write result and blocks more writes after a failed refresh', async () => {
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm')
    const { flow } = await mountFlow()
    api.getExternalIdentities.mockRejectedValueOnce(new Error('read unavailable'))
    await flow.removeIdentity(externalIdentity)
    expect(api.deleteExternalIdentity).toHaveBeenCalledExactlyOnceWith(externalIdentity.id)
    expect(flow.identities.value).toEqual([])
    expect(flow.readError.value).toBe('read unavailable')
    expect(flow.busy.value).toBe(false)
    expect(flow.blocked.value).toBe(true)
    expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('身份已删除')
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith(
      '身份已删除，但页面信息刷新失败，请重新加载后继续操作',
    )
    expect(ElMessage.error).not.toHaveBeenCalled()
    await flow.connectProvider(identityProvider.id)
    expect(api.startIdentityAuthorization).not.toHaveBeenCalled()
    api.getExternalIdentities.mockResolvedValueOnce({ data: { items: [] } })
    await flow.reload()
    expect(flow.readError.value).toBe('')
    expect(flow.blocked.value).toBe(false)
    expect(flow.identities.value).toEqual([])
  })

  it('retains records and unlocks after an uncertain write failure', async () => {
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm')
    api.deleteExternalIdentity.mockRejectedValueOnce(new Error('connection lost'))
    const { flow } = await mountFlow()
    await flow.removeIdentity(externalIdentity)
    expect(api.getExternalIdentities).toHaveBeenCalledTimes(1)
    expect(flow.identities.value).toEqual([externalIdentity])
    expect(flow.blocked.value).toBe(false)
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith(
      '删除失败: connection lost；未能确认写入结果，请核对后再重试',
    )
  })

  it.each(['generation', 'unmount'] as const)(
    'does not apply a late deletion or refresh its old account after %s',
    async (change) => {
      vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm')
      const pending = deferred<{ data: undefined }>()
      api.deleteExternalIdentity.mockReturnValueOnce(pending.promise)
      const { flow, session, unmount } = await mountFlow()
      const deleting = flow.removeIdentity(externalIdentity)
      await flush()
      expect(api.deleteExternalIdentity).toHaveBeenCalledExactlyOnceWith(externalIdentity.id)
      if (change === 'generation') session.generation++
      else unmount()
      await flush()
      pending.resolve({ data: undefined })
      await deleting
      expect(api.getExternalIdentities).toHaveBeenCalledTimes(change === 'generation' ? 2 : 1)
      expect(flow.identities.value).toEqual(change === 'generation' ? [externalIdentity] : [])
      expect(ElMessage.success).not.toHaveBeenCalled()
      expect(ElMessage.error).not.toHaveBeenCalled()
    },
  )

  it('does not patch unchanged or oversized labels', async () => {
    vi.spyOn(ElMessageBox, 'prompt')
      .mockResolvedValueOnce({ value: externalIdentity.label, action: 'confirm' })
      .mockResolvedValueOnce({ value: 'a'.repeat(81), action: 'confirm' })
    const { flow } = await mountFlow()
    await flow.renameIdentity(externalIdentity)
    await flow.renameIdentity(externalIdentity)
    expect(api.patchExternalIdentity).not.toHaveBeenCalled()
    expect(api.getExternalIdentities).toHaveBeenCalledTimes(1)
    expect(flow.busy.value).toBe(false)
  })

  it('requires an allowed provider and the matching identity state for reconnecting', async () => {
    const { flow } = await mountFlow()
    await flow.connectProvider('missing-provider')
    await flow.reconnectIdentity(externalIdentity)
    await flow.reconnectIdentity({ ...externalIdentity, id: 'missing-identity' })
    expect(api.startIdentityAuthorization).not.toHaveBeenCalled()
    expect(flow.busy.value).toBe(false)
  })

  it('hands off one reconnect with the exact identity while releasing its own browser-leave guard', async () => {
    const reconnectable = { ...externalIdentity, authorization_status: 'reauthorization_required' }
    api.getExternalIdentities.mockResolvedValueOnce({ data: { items: [reconnectable] } })
    const { flow, navigate } = await mountFlow()
    await flow.reconnectIdentity(reconnectable as ExternalIdentity)
    await flow.connectProvider(identityProvider.id)
    expect(api.startIdentityAuthorization).toHaveBeenCalledExactlyOnceWith({
      provider_id: identityProvider.id,
      intent: 'link',
      identity_id: externalIdentity.id,
    })
    expect(navigate).toHaveBeenCalledExactlyOnceWith(identityAuthorization)
    expect(flow.reconnectingIdentityId.value).toBe(externalIdentity.id)
    expect(flow.blocked.value).toBe(true)
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(false)
  })

  it.each(['generation', 'unmount'] as const)(
    'drops a late authorization response after %s',
    async (change) => {
      const pending = deferred<{ data: { authorization_url: string } }>()
      api.startIdentityAuthorization.mockReturnValueOnce(pending.promise)
      const { flow, session, navigate, unmount } = await mountFlow()
      const connecting = flow.connectProvider(identityProvider.id)
      if (change === 'generation') session.generation++
      else unmount()
      await flush()
      pending.resolve({ data: { authorization_url: identityAuthorization } })
      await connecting
      expect(navigate).not.toHaveBeenCalled()
      expect(flow.busy.value).toBe(false)
      expect(flow.authorizingProviderId.value).toBe('')
      expect(ElMessage.error).not.toHaveBeenCalled()
    },
  )

  it('unlocks after an invalid external URL or a failed browser handoff', async () => {
    api.startIdentityAuthorization.mockResolvedValueOnce({
      data: { authorization_url: invalidIdentityAuthorization },
    })
    const { flow, navigate } = await mountFlow()
    await flow.connectProvider(identityProvider.id)
    expect(navigate).not.toHaveBeenCalled()
    expect(ElMessage.error).toHaveBeenLastCalledWith('无法连接身份: 身份授权跳转地址无效')
    expect(flow.blocked.value).toBe(false)
    navigate.mockImplementationOnce(() => {
      throw new Error('handoff failed')
    })
    await flow.connectProvider(identityProvider.id)
    expect(ElMessage.error).toHaveBeenLastCalledWith('无法连接身份: handoff failed')
    expect(flow.busy.value).toBe(false)
    expect(flow.authorizingProviderId.value).toBe('')
  })

  it('drops an old list failure without clearing a new session read lock', async () => {
    const old = deferred<{ data: { items: ExternalIdentity[] } }>()
    const fresh = deferred<{ data: { items: ExternalIdentity[] } }>()
    api.getExternalIdentities.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    const { flow, session } = await mountFlow()
    session.generation++
    await flush()
    old.reject(new Error('old failure'))
    await flush()
    expect(flow.loading.value).toBe(true)
    expect(flow.readError.value).toBe('')
    expect(ElMessage.error).not.toHaveBeenCalled()
    fresh.resolve({ data: { items: [] } })
    await flush()
    expect(flow.loading.value).toBe(false)
    expect(flow.identities.value).toEqual([])
    expect(flow.blocked.value).toBe(false)
  })
})
