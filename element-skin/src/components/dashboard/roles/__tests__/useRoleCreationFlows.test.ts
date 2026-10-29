import { ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OfficialProfileBinding } from '@/api/types'
import { useRoleCreationFlows } from '../useRoleCreationFlows'
import { beforeUnload, deferred, mountRoleFlow } from './roleFlowHarness'
import {
  invalidations,
  knownFailure,
  reauthorizationFailure,
  unavailableIdentities,
  usableIdentities,
} from './fixtures/roleCreationFlows'
import { binding as existingBinding } from './fixtures/officialBinding'

const api = vi.hoisted(() => ({ create: vi.fn(), bind: vi.fn() }))
vi.mock('@/api/profiles', () => ({ createProfile: api.create }))
vi.mock('@/api/official-profiles', () => ({ createOfficialProfileBinding: api.bind }))

beforeEach(() => {
  api.create.mockReset().mockResolvedValue({ data: { id: 'created' } })
  api.bind.mockReset().mockResolvedValue({ data: existingBinding })
  for (const type of ['success', 'warning', 'error'] as const)
    vi.spyOn(ElMessage, type).mockImplementation(() => ({ close: vi.fn() }))
})

async function mountFlows() {
  const actorKey = ref<string | null>('1:owner')
  const canCreate = ref(true)
  const canBind = ref(true)
  const blocked = ref(false)
  const identities = ref(structuredClone(usableIdentities))
  const bindings = ref<OfficialProfileBinding[]>([])
  const bindingReady = ref(true)
  const onCreated = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const onBound = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const mounted = await mountRoleFlow(() =>
    useRoleCreationFlows({
      actorKey,
      canCreate,
      canBind,
      blocked,
      identities,
      bindings,
      bindingReady,
      onCreated,
      onBound,
    }),
  )
  return {
    ...mounted,
    actorKey,
    canCreate,
    canBind,
    blocked,
    identities,
    bindings,
    bindingReady,
    onCreated,
    onBound,
  }
}

describe('role creation and official binding flow protection', () => {
  it('retains the chosen identity on expired authorization without binding another account', async () => {
    const { flow, onBound } = await mountFlows()
    flow.binding.open.value = true
    flow.identityId.value = 'identity-2'
    api.bind.mockRejectedValueOnce(reauthorizationFailure)
    await flow.bindOfficialProfile()
    expect(api.bind).toHaveBeenCalledExactlyOnceWith({ identity_id: 'identity-2' })
    expect(flow.identityId.value).toBe('identity-2')
    expect(flow.binding.open.value).toBe(true)
    expect(flow.binding.busy.value).toBe(false)
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith(
      '该 Microsoft 身份需要重新连接，请前往身份管理完成授权',
    )
    expect(onBound).not.toHaveBeenCalled()
  })

  it('respects an existing draft/write lock and unavailable binding resources', async () => {
    const { flow, blocked, bindingReady } = await mountFlows()
    flow.creation.open.value = true
    flow.name.value = 'Steve'
    flow.binding.open.value = true
    blocked.value = true
    await flow.createRole()
    await flow.bindOfficialProfile()
    expect(api.create).not.toHaveBeenCalled()
    expect(api.bind).not.toHaveBeenCalled()
    blocked.value = false
    bindingReady.value = false
    await flow.bindOfficialProfile()
    expect(api.bind).not.toHaveBeenCalled()
  })

  it('cleans a creation draft synchronously on close and reopen, tracking only actual input', async () => {
    const { flow } = await mountFlows()
    flow.creation.open.value = true
    expect(beforeUnload()).toBe(false)
    flow.name.value = 'Steve'
    expect(beforeUnload()).toBe(true)
    flow.name.value = ''
    expect(beforeUnload()).toBe(false)
    flow.name.value = 'Draft'
    flow.creation.open.value = false
    expect(flow.name.value).toBe('')
    flow.creation.open.value = true
    expect(flow.name.value).toBe('')
    expect(flow.creation.hasChanges.value).toBe(false)
  })

  it('submits one trimmed snapshot, locks leaving and clears before refreshing', async () => {
    const pending = deferred()
    api.create.mockReturnValueOnce(pending.promise)
    const { flow, router, onCreated } = await mountFlows()
    flow.creation.open.value = true
    flow.name.value = ' Steve '
    const request = flow.createRole()
    flow.name.value = 'Different'
    await flow.createRole()
    expect(api.create).toHaveBeenCalledExactlyOnceWith({ name: 'Steve' })
    await router.push('/other')
    expect(router.currentRoute.value.path).toBe('/')
    expect(beforeUnload()).toBe(true)
    pending.resolve()
    await request
    expect(flow.creation.open.value).toBe(false)
    expect(flow.creation.busy.value).toBe(false)
    expect(flow.name.value).toBe('')
    expect(onCreated).toHaveBeenCalledExactlyOnceWith()
    expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('创建成功')
    expect(beforeUnload()).toBe(false)
  })

  it('asks on dirty navigation and preserves the draft when leaving is declined', async () => {
    const { flow, router } = await mountFlows()
    flow.creation.open.value = true
    flow.name.value = 'Keep'
    vi.spyOn(ElMessageBox, 'confirm')
      .mockRejectedValueOnce('cancel')
      .mockResolvedValueOnce('confirm')
    await router.push('/other')
    expect(router.currentRoute.value.path).toBe('/')
    expect(flow.name.value).toBe('Keep')
    await router.push('/other')
    expect(router.currentRoute.value.path).toBe('/other')
    expect(flow.name.value).toBe('')
    expect(beforeUnload()).toBe(false)
  })

  it.each(['create', 'bind'] as const)(
    'keeps %s failures retryable and reports successful-write refresh failures separately',
    async (kind) => {
      const { flow, onCreated, onBound } = await mountFlows()
      const session = kind === 'create' ? flow.creation : flow.binding
      const submit = kind === 'create' ? flow.createRole : flow.bindOfficialProfile
      const request = kind === 'create' ? api.create : api.bind
      const refresh = kind === 'create' ? onCreated : onBound
      session.open.value = true
      flow.name.value = 'Steve'
      request.mockRejectedValueOnce(knownFailure)
      await submit()
      expect(session.open.value).toBe(true)
      expect(session.busy.value).toBe(false)
      expect(kind === 'create' ? flow.name.value : flow.identityId.value).toBe(
        kind === 'create' ? 'Steve' : 'identity-1',
      )
      expect(refresh).not.toHaveBeenCalled()
      vi.mocked(ElMessage.error).mockClear()
      refresh.mockRejectedValueOnce(new Error('read failed'))
      await submit()
      expect(session.open.value).toBe(false)
      expect(ElMessage.error).not.toHaveBeenCalled()
      expect(ElMessage.warning).toHaveBeenCalledWith(
        kind === 'create' ? '角色已创建，但页面信息刷新失败' : '正版角色已绑定，但页面信息刷新失败',
      )
    },
  )

  it('keeps the automatic identity selection clean and preserves an invalidated user choice for correction', async () => {
    const { flow, identities, bindings, bindingReady } = await mountFlows()
    bindingReady.value = false
    flow.binding.open.value = true
    expect(flow.identityId.value).toBe('')
    bindingReady.value = true
    expect(flow.identityId.value).toBe('identity-1')
    expect(flow.binding.hasChanges.value).toBe(false)
    flow.identityId.value = 'identity-2'
    expect(flow.binding.hasChanges.value).toBe(true)
    identities.value = [structuredClone(usableIdentities[0]!)]
    await flow.bindOfficialProfile()
    expect(api.bind).not.toHaveBeenCalled()
    expect(flow.identityId.value).toBe('identity-2')
    flow.identityId.value = 'identity-1'
    expect(flow.binding.hasChanges.value).toBe(false)
    bindings.value = [structuredClone(existingBinding)]
    await flow.bindOfficialProfile()
    expect(api.bind).not.toHaveBeenCalled()
  })

  it.each(unavailableIdentities)(
    'revalidates unavailable identity $provider_adapter/$authorization_status/$provider_enabled',
    async (unavailable) => {
      const { flow, identities } = await mountFlows()
      flow.binding.open.value = true
      flow.identityId.value = 'identity-2'
      identities.value = [structuredClone(unavailable)]
      flow.identityId.value = unavailable.id
      await flow.bindOfficialProfile()
      expect(api.bind).not.toHaveBeenCalled()
    },
  )

  it('submits the selected identity exactly and makes binding busy protect the whole flow', async () => {
    const pending = deferred()
    api.bind.mockReturnValueOnce(pending.promise)
    const { flow, onBound } = await mountFlows()
    flow.binding.open.value = true
    flow.identityId.value = 'identity-2'
    const request = flow.bindOfficialProfile()
    flow.identityId.value = 'identity-1'
    await flow.bindOfficialProfile()
    expect(api.bind).toHaveBeenCalledExactlyOnceWith({ identity_id: 'identity-2' })
    expect(beforeUnload()).toBe(true)
    pending.resolve()
    await request
    expect(flow.identityId.value).toBe('')
    expect(onBound).toHaveBeenCalledExactlyOnceWith()
  })

  it.each(['create', 'bind'] as const)(
    'ignores stale %s completion for every invalidation without unlocking a newer request',
    async (kind) => {
      for (const change of invalidations) {
        const old = deferred()
        const newer = deferred()
        const requestApi = kind === 'create' ? api.create : api.bind
        requestApi.mockReturnValueOnce(old.promise).mockReturnValueOnce(newer.promise)
        const { flow, actorKey, canCreate, canBind, onCreated, onBound, unmount } =
          await mountFlows()
        const session = kind === 'create' ? flow.creation : flow.binding
        const submit = kind === 'create' ? flow.createRole : flow.bindOfficialProfile
        session.open.value = true
        if (kind === 'create') flow.name.value = 'Old'
        else flow.identityId.value = 'identity-2'
        const request = submit()
        if (change === 'unmount') unmount()
        else if (change === 'permission') (kind === 'create' ? canCreate : canBind).value = false
        else if (change === 'close') session.open.value = false
        else actorKey.value = change === 'account' ? '1:other' : '2:owner'
        expect(flow.name.value).toBe('')
        expect(flow.identityId.value).toBe('')
        if (change !== 'unmount') {
          canCreate.value = true
          canBind.value = true
          session.open.value = true
          if (kind === 'create') flow.name.value = 'New'
          else flow.identityId.value = 'identity-2'
          const next = submit()
          old.resolve()
          await request
          expect(session.busy.value).toBe(true)
          expect(session.open.value).toBe(true)
          expect(kind === 'create' ? flow.name.value : flow.identityId.value).toBe(
            kind === 'create' ? 'New' : 'identity-2',
          )
          expect(onCreated).not.toHaveBeenCalled()
          expect(onBound).not.toHaveBeenCalled()
          newer.resolve()
          await next
        } else {
          old.reject(knownFailure)
          await request
          expect(onCreated).not.toHaveBeenCalled()
          expect(onBound).not.toHaveBeenCalled()
        }
        unmount()
      }
    },
  )

  it('does not let a late refresh failure affect a reopened creation draft', async () => {
    const pending = deferred()
    const { flow, onCreated } = await mountFlows()
    onCreated.mockReturnValueOnce(pending.promise)
    flow.creation.open.value = true
    flow.name.value = 'First'
    const request = flow.createRole()
    await Promise.resolve()
    flow.creation.open.value = true
    flow.name.value = 'New draft'
    pending.reject(new Error('old read'))
    await request
    expect(flow.name.value).toBe('New draft')
    expect(flow.creation.open.value).toBe(true)
    expect(ElMessage.warning).not.toHaveBeenCalled()
  })
})
