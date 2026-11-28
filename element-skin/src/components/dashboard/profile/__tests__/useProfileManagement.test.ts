import { createApp, defineComponent, h, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { ElMessage } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/stores/session'
import { useProfileManagement } from '../useProfileManagement'
import {
  changedProfile,
  invalidProfilePasswords,
  profileAccount,
  profilePermissionCases,
} from './fixtures/profileManagement'

const api = vi.hoisted(() => ({
  getMe: vi.fn(),
  changePassword: vi.fn(),
  patchMe: vi.fn(),
  deleteMe: vi.fn(),
}))
vi.mock('@/api/me', () => api)

const cleanup: Array<() => void> = []
beforeEach(() => {
  Object.values(api).forEach((mock) => mock.mockReset())
  api.getMe.mockImplementation(async () => ({ data: structuredClone(profileAccount) }))
  api.changePassword.mockResolvedValue({ data: undefined })
  api.patchMe.mockResolvedValue({ data: undefined })
  api.deleteMe.mockResolvedValue({ data: undefined })
  for (const tone of ['success', 'error', 'warning'] as const)
    vi.spyOn(ElMessage, tone).mockImplementation(() => ({ close: vi.fn() }))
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
async function mountFlow() {
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  session.user = structuredClone(profileAccount)
  let flow!: ReturnType<typeof useProfileManagement>
  const component = defineComponent({
    setup() {
      flow = useProfileManagement()
      return () => h('div')
    },
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/profile/:section?', component },
      { path: '/', component: { render: () => h('div') } },
    ],
  })
  await router.push('/profile')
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
  return { flow, session, router, unmount }
}
function expectPasswordsCleared(flow: ReturnType<typeof useProfileManagement>) {
  expect(flow.form.value.old_password).toBe('')
  expect(flow.form.value.new_password).toBe('')
  expect(flow.form.value.confirm_password).toBe('')
}

describe('personal profile command boundaries', () => {
  it.each(profilePermissionCases)(
    'uses explicit self permissions: $permissions',
    async (fixture) => {
      const { flow, session } = await mountFlow()
      session.user!.permissions = fixture.permissions
      expect(flow.canUpdateOwnAccount.value).toBe(fixture.update)
      expect(flow.canChangeOwnPassword.value).toBe(fixture.password)
      expect(flow.canDeleteOwnAccount.value).toBe(fixture.deletion)
    },
  )

  it('hides self-deletion for protected accounts and prevents a forged confirmation', async () => {
    const { flow, session } = await mountFlow()
    session.user!.protected = true
    flow.openDeleteAccount()
    expect(flow.canDeleteOwnAccount.value).toBe(false)
    expect(flow.showDeleteDialog.value).toBe(false)
    flow.showDeleteDialog.value = true
    flow.deleteConfirmText.value = '注销账号'
    await flow.confirmDeleteAccount()
    expect(api.deleteMe).not.toHaveBeenCalled()
  })

  it.each(invalidProfilePasswords)('validates $field before either write', async (fixture) => {
    const { flow } = await mountFlow()
    Object.assign(flow.form.value, changedProfile, { [fixture.field]: fixture.value })
    await flow.updateProfile()
    expect(api.changePassword).not.toHaveBeenCalled()
    expect(api.patchMe).not.toHaveBeenCalled()
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith(fixture.message)
    expect(flow.busy.value).toBe(false)
  })

  it('does not write unchanged names or submit passwords without their separate capability', async () => {
    const { flow, session } = await mountFlow()
    await flow.updateProfile()
    expect(api.patchMe).not.toHaveBeenCalled()
    expect(api.getMe).not.toHaveBeenCalled()
    session.user!.permissions = ['account.update.self']
    Object.assign(flow.form.value, changedProfile)
    await flow.updateProfile()
    expect(api.changePassword).not.toHaveBeenCalled()
    expect(api.patchMe).not.toHaveBeenCalled()
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith('当前账号无权修改密码')
  })

  it('validates name capability before changing the password', async () => {
    const { flow, session } = await mountFlow()
    session.user!.permissions = ['account_password.update.self']
    Object.assign(flow.form.value, changedProfile)
    await flow.updateProfile()
    expect(api.changePassword).not.toHaveBeenCalled()
    expect(api.patchMe).not.toHaveBeenCalled()
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith('当前账号无权修改个人资料')
  })

  it('locks before requests, snapshots the payload and blocks other commands and navigation', async () => {
    const pending = deferred<{ data: undefined }>()
    api.changePassword.mockReturnValueOnce(pending.promise)
    api.getMe.mockResolvedValueOnce({
      data: { ...profileAccount, display_name: changedProfile.display_name },
    })
    const { flow, router } = await mountFlow()
    Object.assign(flow.form.value, changedProfile)
    const save = flow.updateProfile()
    await flow.updateProfile()
    flow.openDeleteAccount()
    flow.openEmailChange()
    expect(flow.showDeleteDialog.value).toBe(false)
    expect(flow.showEmailChangeDialog.value).toBe(false)
    expect(flow.busy.value).toBe(true)
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(true)
    await router.push('/')
    await router.push('/profile/other')
    expect(router.currentRoute.value.path).toBe('/profile')
    Object.assign(flow.form.value, {
      display_name: 'changed while pending',
      new_password: 'changed',
    })
    pending.resolve({ data: undefined })
    await save
    expect(api.changePassword).toHaveBeenCalledExactlyOnceWith({
      old_password: changedProfile.old_password,
      new_password: changedProfile.new_password,
    })
    expect(api.patchMe).toHaveBeenCalledExactlyOnceWith({
      display_name: changedProfile.display_name,
    })
    expect(api.deleteMe).not.toHaveBeenCalled()
    expectPasswordsCleared(flow)
    expect(flow.busy.value).toBe(false)
  })

  it('submits a password-only change without rewriting an unchanged name', async () => {
    const { flow } = await mountFlow()
    Object.assign(flow.form.value, changedProfile, { display_name: profileAccount.display_name })
    await flow.updateProfile()
    expect(api.changePassword).toHaveBeenCalledExactlyOnceWith({
      old_password: changedProfile.old_password,
      new_password: changedProfile.new_password,
    })
    expect(api.patchMe).not.toHaveBeenCalled()
    expect(api.getMe).toHaveBeenCalledTimes(1)
    expectPasswordsCleared(flow)
    expect(flow.dirty.value).toBe(false)
  })

  it('retains an uncertain failed password and never proceeds to the name write', async () => {
    api.changePassword.mockRejectedValueOnce(new Error('connection lost'))
    const { flow } = await mountFlow()
    Object.assign(flow.form.value, changedProfile)
    await flow.updateProfile()
    expect(flow.form.value).toEqual(changedProfile)
    expect(api.patchMe).not.toHaveBeenCalled()
    expect(api.getMe).not.toHaveBeenCalled()
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith(
      '保存失败: connection lost；未能确认写入结果，请核对后再重试',
    )
    expect(flow.busy.value).toBe(false)
  })

  it('preserves a successful password change when the name fails and retries only the name', async () => {
    api.patchMe.mockRejectedValueOnce(new Error('connection lost'))
    const { flow } = await mountFlow()
    Object.assign(flow.form.value, changedProfile)
    await flow.updateProfile()
    expectPasswordsCleared(flow)
    expect(flow.form.value.display_name).toBe(changedProfile.display_name)
    expect(flow.dirty.value).toBe(true)
    expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('密码修改成功')
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith(
      '密码已修改，但资料保存失败: connection lost；未能确认写入结果，请核对后再重试',
    )
    api.getMe.mockResolvedValueOnce({
      data: { ...profileAccount, display_name: changedProfile.display_name },
    })
    await flow.updateProfile()
    expect(api.changePassword).toHaveBeenCalledTimes(1)
    expect(api.patchMe).toHaveBeenNthCalledWith(2, { display_name: changedProfile.display_name })
    expect(flow.dirty.value).toBe(false)
  })

  it('keeps the saved result and session when follow-up reading fails, and gates writes until reload', async () => {
    api.getMe.mockRejectedValueOnce(new Error('read unavailable'))
    const { flow, session } = await mountFlow()
    flow.form.value.display_name = changedProfile.display_name
    await flow.updateProfile()
    expect(flow.dirty.value).toBe(false)
    expect(flow.refreshError.value).toBe('修改已保存，但账号信息刷新失败，请重新加载后继续操作')
    expect(flow.blocked.value).toBe(true)
    expect(session.user!.id).toBe(profileAccount.id)
    expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('信息修改成功')
    expect(ElMessage.error).not.toHaveBeenCalled()
    flow.form.value.display_name = 'another name'
    await flow.updateProfile()
    flow.openDeleteAccount()
    expect(api.patchMe).toHaveBeenCalledTimes(1)
    expect(flow.showDeleteDialog.value).toBe(false)
    api.getMe.mockResolvedValueOnce({
      data: { ...profileAccount, display_name: changedProfile.display_name },
    })
    await flow.reloadAccount()
    expect(flow.refreshError.value).toBe('')
    expect(flow.blocked.value).toBe(false)
    expect(flow.form.value.display_name).toBe('another name')
    expect(flow.dirty.value).toBe(true)
  })

  it('isolates the email child and preserves an unsaved name when email reading finishes', async () => {
    const { flow, session } = await mountFlow()
    flow.form.value.display_name = changedProfile.display_name
    flow.openEmailChange()
    flow.openDeleteAccount()
    await flow.updateProfile()
    expect(flow.showDeleteDialog.value).toBe(false)
    expect(flow.formBlocked.value).toBe(true)
    expect(api.patchMe).not.toHaveBeenCalled()
    flow.emailBusy.value = true
    expect(flow.busy.value).toBe(true)
    flow.emailBusy.value = false
    flow.showEmailChangeDialog.value = false
    api.getMe.mockResolvedValueOnce({ data: { ...profileAccount, email: 'changed@example.com' } })
    await flow.handleEmailChanged()
    expect(session.user!.email).toBe('changed@example.com')
    expect(flow.form.value.display_name).toBe(changedProfile.display_name)
    expect(flow.dirty.value).toBe(true)
  })

  it.each(['generation', 'account', 'permissions', 'unmount'] as const)(
    'drops pending writes and clears secrets after %s changes',
    async (change) => {
      const pending = deferred<{ data: undefined }>()
      api.changePassword.mockReturnValueOnce(pending.promise)
      const { flow, session, unmount } = await mountFlow()
      Object.assign(flow.form.value, changedProfile)
      const save = flow.updateProfile()
      if (change === 'generation') session.generation++
      if (change === 'account') session.user = { ...profileAccount, id: 'new-profile-user' }
      if (change === 'permissions') session.user!.permissions = []
      if (change === 'unmount') unmount()
      pending.resolve({ data: undefined })
      await save
      expectPasswordsCleared(flow)
      expect(api.patchMe).not.toHaveBeenCalled()
      expect(api.getMe).not.toHaveBeenCalled()
      expect(ElMessage.success).not.toHaveBeenCalled()
      expect(ElMessage.error).not.toHaveBeenCalled()
    },
  )

  it('does not let an old finally unlock a new session command', async () => {
    const old = deferred<{ data: undefined }>()
    const fresh = deferred<{ data: undefined }>()
    api.patchMe.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    const { flow, session } = await mountFlow()
    flow.form.value.display_name = changedProfile.display_name
    const previous = flow.updateProfile()
    session.generation++
    flow.form.value.display_name = changedProfile.display_name
    const current = flow.updateProfile()
    old.resolve({ data: undefined })
    await previous
    expect(flow.busy.value).toBe(true)
    expect(api.getMe).not.toHaveBeenCalled()
    fresh.resolve({ data: undefined })
    await current
    expect(flow.busy.value).toBe(false)
    expect(api.getMe).toHaveBeenCalledTimes(1)
  })

  it('drops stale follow-up reads instead of replacing the new account', async () => {
    const pending = deferred<{ data: typeof profileAccount }>()
    api.getMe.mockReturnValueOnce(pending.promise)
    const { flow, session } = await mountFlow()
    flow.form.value.display_name = changedProfile.display_name
    const save = flow.updateProfile()
    await flush()
    session.user = { ...profileAccount, id: 'new-profile-user', display_name: 'New user' }
    pending.resolve({ data: { ...profileAccount, display_name: changedProfile.display_name } })
    await save
    expect(session.user.id).toBe('new-profile-user')
    expect(flow.form.value.display_name).toBe('New user')
    expect(flow.refreshError.value).toBe('')
    expect(flow.refreshing.value).toBe(false)
  })

  it('clears a dismissed delete confirmation immediately and rejects inexact confirmation', async () => {
    const { flow } = await mountFlow()
    flow.openDeleteAccount()
    flow.deleteConfirmText.value = '注销账号 '
    await flow.confirmDeleteAccount()
    expect(api.deleteMe).not.toHaveBeenCalled()
    flow.showDeleteDialog.value = false
    expect(flow.deleteConfirmText.value).toBe('')
    flow.openDeleteAccount()
    expect(flow.deleteConfirmText.value).toBe('')
    expect(flow.showDeleteDialog.value).toBe(true)
  })

  it('retains the current confirmation after failed deletion without clearing the session', async () => {
    api.deleteMe.mockRejectedValueOnce({
      response: {
        status: 403,
        data: { error: { object: 'protected_subject', operation: 'delete', reason: 'denied' } },
      },
    })
    const { flow, session } = await mountFlow()
    const clear = vi.spyOn(session, 'clearSession')
    flow.openDeleteAccount()
    flow.deleteConfirmText.value = '注销账号'
    await flow.confirmDeleteAccount()
    expect(flow.showDeleteDialog.value).toBe(true)
    expect(flow.deleteConfirmText.value).toBe('注销账号')
    expect(flow.busy.value).toBe(false)
    expect(clear).not.toHaveBeenCalled()
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith('注销失败: 不允许执行此操作')
  })

  it('does not clear a newer session when an old deletion completes', async () => {
    const pending = deferred<{ data: undefined }>()
    api.deleteMe.mockReturnValueOnce(pending.promise)
    const { flow, session, router } = await mountFlow()
    const clear = vi.spyOn(session, 'clearSession')
    const replace = vi.spyOn(router, 'replace')
    flow.openDeleteAccount()
    flow.deleteConfirmText.value = '注销账号'
    const deletion = flow.confirmDeleteAccount()
    await flow.confirmDeleteAccount()
    expect(api.deleteMe).toHaveBeenCalledTimes(1)
    session.generation++
    session.user = { ...profileAccount, id: 'new-profile-user' }
    pending.resolve({ data: undefined })
    await deletion
    expect(clear).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    expect(session.user.id).toBe('new-profile-user')
    expect(flow.showDeleteDialog.value).toBe(false)
    expect(flow.deleteConfirmText.value).toBe('')
    expect(ElMessage.success).not.toHaveBeenCalled()
  })

  it('preserves deletion success if returning home fails and blocks repeat deletion', async () => {
    const { flow, session, router } = await mountFlow()
    const clear = vi.spyOn(session, 'clearSession').mockImplementation(() => {
      session.generation++
      session.user = null
    })
    vi.spyOn(router, 'replace').mockRejectedValueOnce(new Error('navigation failed'))
    Object.assign(flow.form.value, changedProfile)
    flow.openDeleteAccount()
    flow.deleteConfirmText.value = '注销账号'
    await flow.confirmDeleteAccount()
    await flow.confirmDeleteAccount()
    expect(api.deleteMe).toHaveBeenCalledTimes(1)
    expect(clear).toHaveBeenCalledTimes(1)
    expectPasswordsCleared(flow)
    expect(flow.dirty.value).toBe(false)
    expect(flow.blocked.value).toBe(true)
    expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('账号已注销')
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith(
      '账号已注销，但返回首页失败，请手动返回首页',
    )
    expect(ElMessage.error).not.toHaveBeenCalled()
  })
})
