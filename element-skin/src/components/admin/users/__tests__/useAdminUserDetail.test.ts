import { ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAdminUserDetail } from '../useAdminUserDetail'
import {
  mountRoleFlow,
  beforeUnload,
  deferred,
} from '@/components/dashboard/roles/__tests__/roleFlowHarness'
import {
  operator,
  firstUser,
  secondUser,
  permissionState,
  passwords,
  knownFailure,
  clock,
  userInvalidations,
} from './fixtures/userCommandFlows'
import type { User } from '@/api/types'

const api = vi.hoisted(() => ({
  getUser: vi.fn(),
  getUserPermissions: vi.fn(),
  getUserProfiles: vi.fn(),
  grantUserRole: vi.fn(),
  revokeUserRole: vi.fn(),
  transferProtectedSubject: vi.fn(),
  setUserPermissionOverride: vi.fn(),
  clearUserPermissionOverride: vi.fn(),
  deleteUser: vi.fn(),
  banUser: vi.fn(),
  unbanUser: vi.fn(),
  resetUserPassword: vi.fn(),
}))
vi.mock('@/api/admin/users', () => api)

beforeEach(() => {
  vi.clearAllMocks()
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue({ data: null })
  api.getUser.mockImplementation(async (id) => ({
    data: { ...(id === firstUser.id ? firstUser : secondUser) },
  }))
  api.getUserPermissions.mockResolvedValue({ data: structuredClone(permissionState) })
  api.getUserProfiles.mockResolvedValue({
    data: { items: [], page_size: 20, has_next: false, next_cursor: null },
  })
  vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessage, 'warning').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessage, 'error').mockImplementation(() => ({ close: vi.fn() }))
})

async function mountDetail() {
  const actor = ref<User | null>(structuredClone(operator))
  const actorKey = ref<string | null>('1:operator')
  const refreshUsers = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const refreshActor = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const mounted = await mountRoleFlow(() =>
    useAdminUserDetail({ actor, actorKey, refreshUsers, refreshActor }),
  )
  await mounted.flow.showUserDetailDialog(firstUser)
  return { ...mounted, actor, actorKey, refreshUsers, refreshActor }
}

describe('administrator user command boundaries', () => {
  it('keeps the idle detail clean and makes the newest detail read win', async () => {
    const { flow } = await mountDetail()
    expect(beforeUnload()).toBe(false)
    const older = deferred<{ data: User }>()
    api.getUser.mockReturnValueOnce(older.promise)
    const first = flow.showUserDetailDialog(firstUser)
    await flow.showUserDetailDialog(secondUser)
    older.resolve({ data: firstUser })
    await first
    expect(flow.currentUser.value).toEqual({
      ...secondUser,
      roles: ['moderator'],
      protected: false,
    })
    expect(flow.detailLoading.value).toBe(false)
    flow.flow.open.value = false
    expect(flow.currentUser.value).toBeNull()
    expect(flow.currentPermissionState.value).toBeNull()
  })

  it('locks before confirmation, fixes the target and cancels without writing', async () => {
    const confirmation = deferred<never>()
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockReturnValue(confirmation.promise)
    const { flow, router } = await mountDetail()
    const request = flow.revokeRole('moderator')
    await flow.revokeRole('moderator')
    await flow.grantRole('other')
    await flow.showUserDetailDialog(secondUser)
    expect(flow.currentUser.value?.id).toBe(firstUser.id)
    expect(flow.flow.busy.value).toBe(true)
    expect(beforeUnload()).toBe(true)
    await router.push('/other')
    expect(router.currentRoute.value.path).toBe('/')
    expect(confirm).toHaveBeenCalledExactlyOnceWith('确定要撤销该角色吗？', '确认', {
      type: 'warning',
    })
    confirmation.reject('cancel')
    await request
    expect(api.revokeUserRole).not.toHaveBeenCalled()
    expect(api.grantUserRole).not.toHaveBeenCalled()
    expect(ElMessage.error).not.toHaveBeenCalled()
    expect(flow.flow.open.value).toBe(true)
    expect(flow.flow.busy.value).toBe(false)
    expect(beforeUnload()).toBe(false)
  })

  it('preserves the password draft on failure and immediately clears both fields on exit', async () => {
    const { flow } = await mountDetail()
    flow.showResetPasswordDialog()
    flow.resetPasswordForm.value = { ...passwords }
    expect(beforeUnload()).toBe(true)
    api.resetUserPassword.mockRejectedValueOnce(knownFailure)
    await flow.confirmResetPassword()
    expect(api.resetUserPassword).toHaveBeenCalledExactlyOnceWith({
      user_id: firstUser.id,
      new_password: passwords.new_password,
    })
    expect(flow.resetPasswordDialogVisible.value).toBe(true)
    expect(flow.resetPasswordForm.value).toEqual(passwords)
    expect(flow.resetting.value).toBe(false)
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith('Denied by server')
    flow.resetPasswordDialogVisible.value = false
    expect(flow.resetPasswordForm.value).toEqual({ new_password: '', confirm_password: '' })
    expect(beforeUnload()).toBe(false)
    flow.showResetPasswordDialog()
    expect(flow.resetPasswordForm.value).toEqual({ new_password: '', confirm_password: '' })
  })

  it('shares one lock across password, ban and permission commands', async () => {
    const { flow } = await mountDetail()
    const pending = deferred<{ data: null }>()
    api.resetUserPassword.mockReturnValueOnce(pending.promise)
    flow.showResetPasswordDialog()
    flow.resetPasswordForm.value = { ...passwords }
    const request = flow.confirmResetPassword()
    await flow.confirmResetPassword()
    flow.showBanDialog()
    await flow.grantRole('moderator')
    expect(flow.banDialogVisible.value).toBe(false)
    expect(api.grantUserRole).not.toHaveBeenCalled()
    expect(flow.resetting.value).toBe(true)
    pending.resolve({ data: null })
    await request
    expect(api.resetUserPassword).toHaveBeenCalledTimes(1)
    expect(flow.resetPasswordDialogVisible.value).toBe(false)
    expect(flow.resetPasswordForm.value).toEqual({ new_password: '', confirm_password: '' })
    expect(flow.flow.open.value).toBe(true)
    expect(flow.flow.busy.value).toBe(false)
  })

  it('keeps a known successful write when its follow-up read fails', async () => {
    const { flow, refreshUsers } = await mountDetail()
    refreshUsers.mockRejectedValueOnce(new Error('read failed'))
    await flow.grantRole('moderator')
    expect(api.grantUserRole).toHaveBeenCalledExactlyOnceWith(firstUser.id, 'moderator')
    expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('角色已授予')
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith('操作已成功，但页面信息刷新失败')
    expect(ElMessage.error).not.toHaveBeenCalled()
    expect(flow.flow.busy.value).toBe(false)
  })

  it('labels stale permission data after a failed follow-up read and blocks further commands', async () => {
    const { flow } = await mountDetail()
    api.getUserPermissions.mockRejectedValueOnce(knownFailure)
    await flow.grantRole('moderator')
    expect(flow.permissionsError.value).toBe('权限信息刷新失败，请关闭详情后重新打开')
    expect(flow.currentPermissionState.value).toEqual(permissionState)
    await flow.setPermission('profile.read.any', 'deny')
    expect(api.setUserPermissionOverride).not.toHaveBeenCalled()
    expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('角色已授予')
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith('操作已成功，但页面信息刷新失败')
    await flow.showUserDetailDialog(firstUser)
    expect(flow.permissionsError.value).toBe('')
  })

  it('keeps the confirmed deletion closed if the user-list reload fails', async () => {
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm')
    const { flow, refreshUsers } = await mountDetail()
    refreshUsers.mockRejectedValueOnce(knownFailure)
    await flow.deleteUser(firstUser)
    expect(api.deleteUser).toHaveBeenCalledExactlyOnceWith(firstUser.id)
    expect(flow.flow.open.value).toBe(false)
    expect(flow.currentUser.value).toBeNull()
    expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('用户已删除')
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith('操作已成功，但页面信息刷新失败')
    expect(ElMessage.error).not.toHaveBeenCalled()
  })

  it('snapshots a ban, applies the server timestamp and restores defaults on reopening', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(clock)
    const { flow } = await mountDetail()
    flow.showBanDialog()
    expect(flow.banDirty.value).toBe(false)
    flow.banReason.value = '  repeated violation  '
    expect(flow.banDirty.value).toBe(true)
    api.banUser.mockResolvedValueOnce({ data: { banned_until: clock + 90000000 } })
    await flow.confirmBanUser()
    expect(api.banUser).toHaveBeenCalledExactlyOnceWith(firstUser.id, {
      banned_until: clock + 86400000,
      reason: 'repeated violation',
    })
    expect(flow.currentUser.value?.banned_until).toBe(clock + 90000000)
    expect(flow.banDialogVisible.value).toBe(false)
    flow.showBanDialog()
    expect(flow.banPresetDuration.value).toBe(24)
    expect(flow.banCustomHours.value).toBe(24)
    expect(flow.banDurationType.value).toBe('preset')
    expect(flow.banReason.value).toBe('')
    expect(flow.banDirty.value).toBe(false)
  })

  it('checks capabilities again after confirmation without writing', async () => {
    const confirm = deferred<'confirm'>()
    vi.spyOn(ElMessageBox, 'confirm').mockReturnValue(confirm.promise)
    const { flow, actor } = await mountDetail()
    const request = flow.deleteUser(firstUser)
    actor.value!.permissions = ['user.read.any']
    confirm.resolve('confirm')
    await request
    expect(api.deleteUser).not.toHaveBeenCalled()
    expect(flow.flow.open.value).toBe(false)
    expect(flow.currentUser.value).toBeNull()
  })

  it('reports unknown write results once without retrying or reloading', async () => {
    const { flow, refreshUsers } = await mountDetail()
    api.grantUserRole.mockRejectedValueOnce(new Error('network lost'))
    await flow.grantRole('moderator')
    expect(api.grantUserRole).toHaveBeenCalledExactlyOnceWith(firstUser.id, 'moderator')
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith(
      'network lost；未能确认写入结果，请核对后再重试',
    )
    expect(refreshUsers).not.toHaveBeenCalled()
    expect(flow.flow.busy.value).toBe(false)
    expect(flow.flow.open.value).toBe(true)
  })

  it('sends exact override commands and refreshes only after known success', async () => {
    const { flow, refreshUsers } = await mountDetail()
    await flow.setPermission('profile.read.any', 'deny')
    expect(api.setUserPermissionOverride).toHaveBeenCalledExactlyOnceWith(
      firstUser.id,
      'profile.read.any',
      'deny',
    )
    await flow.clearPermission('profile.read.any')
    expect(api.clearUserPermissionOverride).toHaveBeenCalledExactlyOnceWith(
      firstUser.id,
      'profile.read.any',
    )
    expect(refreshUsers).toHaveBeenCalledTimes(2)
    expect(api.getUserPermissions).toHaveBeenCalledTimes(3)
  })

  it('preserves a failed ban and keeps the parent open when the child is cancelled', async () => {
    const { flow } = await mountDetail()
    flow.showBanDialog()
    flow.banDurationType.value = 'custom'
    flow.banCustomHours.value = 72
    flow.banReason.value = 'reason'
    api.banUser.mockRejectedValueOnce(knownFailure)
    await flow.confirmBanUser()
    expect(flow.banDialogVisible.value).toBe(true)
    expect(flow.banCustomHours.value).toBe(72)
    expect(flow.banReason.value).toBe('reason')
    expect(flow.banning.value).toBe(false)
    flow.banDialogVisible.value = false
    expect(flow.flow.open.value).toBe(true)
    expect(flow.banReason.value).toBe('')
    expect(flow.banDurationType.value).toBe('preset')
    expect(flow.banCustomHours.value).toBe(24)
    expect(beforeUnload()).toBe(false)
  })

  it('rejects foreign, self and unavailable account commands', async () => {
    const { flow, actor } = await mountDetail()
    await flow.deleteUser(secondUser)
    actor.value!.id = firstUser.id
    flow.showBanDialog()
    await flow.deleteUser(firstUser)
    expect(flow.banDialogVisible.value).toBe(false)
    expect(api.deleteUser).not.toHaveBeenCalled()
    actor.value!.permissions = ['user.read.any']
    flow.showResetPasswordDialog()
    flow.showBanDialog()
    await flow.grantRole('moderator')
    expect(flow.resetPasswordDialogVisible.value).toBe(false)
    expect(flow.banDialogVisible.value).toBe(false)
    expect(api.deleteUser).not.toHaveBeenCalled()
    expect(api.grantUserRole).not.toHaveBeenCalled()
  })

  it.each(userInvalidations)('isolates old write responses after %s', async (change) => {
    const { flow, actor, actorKey, unmount, refreshUsers } = await mountDetail()
    flow.showResetPasswordDialog()
    flow.resetPasswordForm.value = { ...passwords }
    const older = deferred<{ data: null }>()
    api.resetUserPassword.mockReturnValueOnce(older.promise)
    const request = flow.confirmResetPassword()
    if (change === 'unmount') unmount()
    else if (change === 'close') flow.flow.open.value = false
    else if (change === 'account') actorKey.value = '1:another'
    else if (change === 'generation') actorKey.value = '2:operator'
    else
      actor.value!.permissions = operator.permissions!.filter(
        (code) => code !== (change === 'readPermission' ? 'user.read.any' : 'account.update.any'),
      )
    expect(flow.resetPasswordForm.value).toEqual({ new_password: '', confirm_password: '' })
    if (change !== 'unmount') {
      actor.value = structuredClone(operator)
      await flow.showUserDetailDialog(secondUser)
      flow.showResetPasswordDialog()
      flow.resetPasswordForm.value = { ...passwords }
      const newer = deferred<{ data: null }>()
      api.resetUserPassword.mockReturnValueOnce(newer.promise)
      const next = flow.confirmResetPassword()
      older.resolve({ data: null })
      await request
      expect(flow.flow.busy.value).toBe(true)
      expect(flow.resetPasswordDialogVisible.value).toBe(true)
      expect(flow.currentUser.value?.id).toBe(secondUser.id)
      expect(refreshUsers).not.toHaveBeenCalled()
      expect(ElMessage.success).not.toHaveBeenCalled()
      newer.resolve({ data: null })
      await next
      expect(api.resetUserPassword).toHaveBeenLastCalledWith({
        user_id: secondUser.id,
        new_password: passwords.new_password,
      })
    } else {
      older.reject(knownFailure)
      await request
      expect(ElMessage.error).not.toHaveBeenCalled()
      expect(refreshUsers).not.toHaveBeenCalled()
    }
  })
})
