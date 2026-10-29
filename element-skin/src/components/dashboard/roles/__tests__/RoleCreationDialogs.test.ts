import { h, nextTick, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OfficialProfileBinding } from '@/api/types'
import CreateRoleDialog from '../CreateRoleDialog.vue'
import OfficialBindingDialog from '../OfficialBindingDialog.vue'
import RemoteYggImportDialog from '../RemoteYggImportDialog.vue'
import { useRoleCreationFlows } from '../useRoleCreationFlows'
import { useRemoteYggProfileImport } from '../useRemoteYggProfileImport'
import { beforeUnload, deferred, mountRoleFlow } from './roleFlowHarness'
import {
  importResult,
  remoteCredentials,
  remoteProfiles,
  usableIdentities,
} from './fixtures/roleCreationFlows'

const api = vi.hoisted(() => ({ create: vi.fn(), bind: vi.fn() }))
vi.mock('@/api/profiles', () => ({ createProfile: api.create }))
vi.mock('@/api/official-profiles', () => ({ createOfficialProfileBinding: api.bind }))
beforeEach(() => {
  api.create.mockReset().mockResolvedValue({ data: { id: 'created' } })
  api.bind.mockReset().mockResolvedValue({ data: {} })
  for (const method of ['success', 'warning', 'error'] as const)
    vi.spyOn(ElMessage, method).mockImplementation(() => ({ close: vi.fn() }))
})

async function flushUI() {
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
}
function dialog() {
  return document.body.querySelector<HTMLElement>('.ui-dialog--form')!
}
function button(label: string) {
  const found = [...dialog().querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === label,
  )
  if (!found) throw new Error(`Missing button: ${label}`)
  return found
}
function closeButton() {
  return dialog().querySelector<HTMLButtonElement>('[aria-label="关闭此对话框"]')!
}
function input(value: string) {
  const field = dialog().querySelector<HTMLInputElement>('input')!
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
}
function escape() {
  document.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
  )
}

async function mountCreation(kind: 'create' | 'bind' = 'create') {
  const actorKey = ref<string | null>('1:owner')
  const canCreate = ref(true),
    canBind = ref(true),
    blocked = ref(false),
    ready = ref(true)
  const identities = ref(structuredClone(usableIdentities))
  const bindings = ref<OfficialProfileBinding[]>([])
  const mounted = await mountRoleFlow(
    () =>
      useRoleCreationFlows({
        actorKey,
        canCreate,
        canBind,
        blocked,
        identities,
        bindings,
        bindingReady: ready,
        onCreated: async () => {},
        onBound: async () => {},
      }),
    (flow) =>
      kind === 'create'
        ? h(CreateRoleDialog, {
            visible: flow.creation.open.value,
            name: flow.name.value,
            creating: flow.creation.busy.value,
            dirty: flow.creation.hasChanges.value,
            'onUpdate:visible': (value: boolean) => {
              flow.creation.open.value = value
            },
            'onUpdate:name': (value: string) => {
              flow.name.value = value
            },
            onCreate: flow.createRole,
          })
        : h(OfficialBindingDialog, {
            visible: flow.binding.open.value,
            identityId: flow.identityId.value,
            identities: identities.value,
            bindings: bindings.value,
            loading: flow.binding.busy.value,
            dirty: flow.binding.hasChanges.value,
            resourcesLoading: !ready.value,
            resourcesError: '',
            'onUpdate:visible': (value: boolean) => {
              flow.binding.open.value = value
            },
            'onUpdate:identityId': (value: string) => {
              flow.identityId.value = value
            },
            onConfirm: flow.bindOfficialProfile,
          }),
  )
  if (kind === 'create') mounted.flow.creation.open.value = true
  else mounted.flow.binding.open.value = true
  await flushUI()
  return { ...mounted, actorKey, ready }
}

describe('creation dialogs with their owning flows', () => {
  it('keeps blur local, asks on dirty Escape and makes X explicitly discard without a second prompt', async () => {
    const { flow } = await mountCreation()
    input('Draft')
    await flushUI()
    dialog().querySelector('input')!.dispatchEvent(new FocusEvent('blur'))
    expect(api.create).not.toHaveBeenCalled()
    expect(flow.name.value).toBe('Draft')
    expect(beforeUnload()).toBe(true)
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
    escape()
    await flushUI()
    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      '当前修改尚未保存，确定放弃吗？',
      '放弃修改',
      expect.objectContaining({ cancelButtonText: '继续编辑' }),
    )
    expect(flow.creation.open.value).toBe(true)
    expect(flow.name.value).toBe('Draft')
    closeButton().click()
    await flushUI()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(flow.creation.open.value).toBe(false)
    expect(flow.name.value).toBe('')
    flow.creation.open.value = true
    input('')
    await flushUI()
    expect(flow.name.value).toBe('')
    expect(beforeUnload()).toBe(false)
  })

  it('blocks inputs, cancel, X, Escape and duplicate create while the write is pending', async () => {
    const pending = deferred()
    api.create.mockReturnValueOnce(pending.promise)
    const { flow } = await mountCreation()
    input('Steve')
    await flushUI()
    button('创建').click()
    await flushUI()
    expect(dialog().querySelector<HTMLInputElement>('input')!.disabled).toBe(true)
    expect(button('取消').disabled).toBe(true)
    button('创建').click()
    closeButton().click()
    escape()
    await flushUI()
    expect(flow.creation.open.value).toBe(true)
    expect(api.create).toHaveBeenCalledExactlyOnceWith({ name: 'Steve' })
    pending.resolve()
    await flushUI()
    expect(flow.creation.open.value).toBe(false)
    expect(flow.name.value).toBe('')
  })

  it('keeps binding defaults clean, prevents stale selection submission and resets on cancel', async () => {
    const { flow, ready } = await mountCreation('bind')
    expect(flow.identityId.value).toBe('identity-1')
    expect(beforeUnload()).toBe(false)
    ready.value = false
    await flushUI()
    expect(dialog().querySelector('[role="status"]')?.textContent).toBe('可用身份加载中')
    expect(dialog().textContent).not.toContain('请先在身份管理页绑定')
    expect(button('建立绑定').disabled).toBe(true)
    ready.value = true
    flow.identityId.value = 'missing'
    await flushUI()
    expect(button('建立绑定').disabled).toBe(true)
    expect(api.bind).not.toHaveBeenCalled()
    button('取消').click()
    await flushUI()
    expect(flow.binding.open.value).toBe(false)
    expect(flow.identityId.value).toBe('')
  })

  it('clears import inputs on preview, requires manual selection and only offers cancel or import', async () => {
    const getProfiles = vi
      .fn()
      .mockResolvedValue({ data: { items: structuredClone(remoteProfiles) } })
    const importProfiles = vi.fn().mockResolvedValue({ data: importResult() })
    const mounted = await mountRoleFlow(
      () =>
        useRemoteYggProfileImport({
          actorKey: ref('1:owner'),
          allowed: ref(true),
          blocked: ref(false),
          getProfiles,
          importProfiles,
        }),
      (flow) =>
        h(RemoteYggImportDialog, {
          visible: flow.showYggImportDialog.value,
          apiUrl: flow.yggApiUrl.value,
          username: flow.yggUsername.value,
          password: flow.yggPassword.value,
          step: flow.yggStep.value,
          profiles: flow.yggProfiles.value,
          selectedProfiles: flow.selectedYggProfiles.value,
          loading: flow.yggLoading.value,
          dirty: flow.hasChanges.value,
          'onUpdate:visible': (value: boolean) => {
            flow.showYggImportDialog.value = value
          },
          'onUpdate:apiUrl': (value: string) => {
            flow.yggApiUrl.value = value
          },
          'onUpdate:username': (value: string) => {
            flow.yggUsername.value = value
          },
          'onUpdate:password': (value: string) => {
            flow.yggPassword.value = value
          },
          'onUpdate:selectedProfiles': (value: string[]) => {
            flow.selectedYggProfiles.value = value
          },
          onNext: flow.getYggProfiles,
          onConfirm: flow.importYggProfile,
        }),
    )
    const { flow } = mounted
    flow.showYggImportDialog.value = true
    flow.yggApiUrl.value = remoteCredentials.api_url
    flow.yggUsername.value = remoteCredentials.username
    flow.yggPassword.value = remoteCredentials.password
    await flushUI()
    button('下一步').click()
    await flushUI()
    expect(flow.yggStep.value).toBe('select')
    expect(flow.yggApiUrl.value).toBe('')
    expect(flow.yggUsername.value).toBe('')
    expect(flow.yggPassword.value).toBe('')
    expect(flow.selectedYggProfiles.value).toEqual([])
    expect(button('确认导入').disabled).toBe(true)
    expect(
      Array.from(dialog().querySelectorAll('button')).map((el) => el.textContent?.trim()),
    ).not.toContain('上一步')
    expect(dialog().querySelector('input[type="password"]')).toBeNull()
    const options = dialog().querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    expect(options).toHaveLength(3)
    expect(Array.from(options).map((option) => option.checked)).toEqual([false, false, false])
    options[1]!.click()
    await flushUI()
    expect(flow.selectedYggProfiles.value).toEqual(['p2'])
    expect(button('确认导入').disabled).toBe(false)
    expect(getProfiles).toHaveBeenCalledTimes(1)
    button('取消').click()
    await flushUI()
    expect(flow.showYggImportDialog.value).toBe(false)
    expect(flow.yggPassword.value).toBe('')
    expect(flow.yggApiUrl.value).toBe('')
    expect(flow.selectedYggProfiles.value).toEqual([])
    expect(importProfiles).not.toHaveBeenCalled()
  })
})
