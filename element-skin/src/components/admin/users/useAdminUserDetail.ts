import { defaultBanHours } from './userListDisplay'
import { computed, ref, watch, type Ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import * as api from '@/api/admin/users'
import type { PermissionOverrideEffect, Profile, User, UserPermissionsResponse } from '@/api/types'
import { useDialogFlow } from '@/composables/useDialogFlow'
import { useDirtySnapshot } from '@/composables/useDirtySnapshot'
import { useCursorPagination } from '@/composables/useCursorPagination'
import { getErrorMessage, getErrorStatus } from '@/utils/error'

interface Options {
  actorKey: Readonly<Ref<string | null>>
  actor: Readonly<Ref<User | null>>
  refreshUsers: () => Promise<void>
  refreshActor: () => Promise<void>
}

export function useAdminUserDetail(options: Options) {
  const targetId = ref('')
  const currentUser = ref<User | null>(null)
  const currentPermissionState = ref<UserPermissionsResponse | null>(null)
  const permissionsLoading = ref(false)
  const permissionsError = ref('')
  const detailLoading = ref(false)
  const userProfiles = ref<Profile[]>([])
  const profilesLoading = ref(false)
  const profilesPagination = useCursorPagination<Profile>()
  const resetPasswordDialogVisible = ref(false)
  const resetPasswordForm = ref({ new_password: '', confirm_password: '' })
  const banDialogVisible = ref(false)
  const banDurationType = ref('preset')
  const banPresetDuration = ref(defaultBanHours)
  const banCustomHours = ref(defaultBanHours)
  const banReason = ref('')
  const activePermission = ref('')
  const activeCommand = ref('')
  let permissionRead = 0
  let profileRead = 0
  let confirmationOwner: symbol | null = null
  const hasPermission = (code: string) => !!options.actor.value?.permissions?.includes(code)
  const canRead = computed(() => hasPermission('user.read.any'))
  const passwordDirty = computed(
    () => !!resetPasswordForm.value.new_password || !!resetPasswordForm.value.confirm_password,
  )
  const banDirty = useDirtySnapshot(
    computed(() => ({
      duration: banDurationType.value,
      preset: banPresetDuration.value,
      hours: banCustomHours.value,
      reason: banReason.value,
    })),
  )
  const flow = useDialogFlow({
    actorKey: computed(() =>
      options.actorKey.value ? `${options.actorKey.value}:${targetId.value}` : null,
    ),
    allowed: canRead,
    dirty: computed(
      () =>
        (resetPasswordDialogVisible.value && passwordDirty.value) ||
        (banDialogVisible.value && banDirty.hasChanges.value),
    ),
    reset: resetDetail,
  })
  const childOpen = computed(() => resetPasswordDialogVisible.value || banDialogVisible.value)
  const blocked = computed(() => flow.busy.value || childOpen.value || detailLoading.value)
  const resetting = computed(() => flow.busy.value && activeCommand.value === 'password')
  const banning = computed(() => flow.busy.value && activeCommand.value === 'ban')

  watch(
    resetPasswordDialogVisible,
    () => {
      resetPasswordForm.value = { new_password: '', confirm_password: '' }
    },
    { flush: 'sync' },
  )
  watch(banDialogVisible, () => resetBan(), { flush: 'sync' })
  watch(
    () => !activePermission.value || hasPermission(activePermission.value),
    (allowed) => {
      if (!allowed) flow.open.value = false
    },
    { flush: 'sync' },
  )

  function resetBan() {
    banDurationType.value = 'preset'
    banPresetDuration.value = defaultBanHours
    banCustomHours.value = defaultBanHours
    banReason.value = ''
    banDirty.capture()
  }

  function resetDetail() {
    if (confirmationOwner) {
      confirmationOwner = null
      ElMessageBox.close()
    }
    permissionRead++
    profileRead++
    currentUser.value = null
    currentPermissionState.value = null
    userProfiles.value = []
    profilesPagination.reset()
    detailLoading.value = false
    permissionsLoading.value = false
    permissionsError.value = ''
    profilesLoading.value = false
    activePermission.value = ''
    activeCommand.value = ''
    resetPasswordDialogVisible.value = false
    resetPasswordForm.value = { new_password: '', confirm_password: '' }
    banDialogVisible.value = false
    resetBan()
  }

  async function showUserDetailDialog(user: User) {
    if (flow.busy.value || childOpen.value || !canRead.value) return
    flow.open.value = false
    targetId.value = user.id
    flow.open.value = true
    const current = flow.snapshot()
    detailLoading.value = true
    try {
      const [userRes, permissionsRes] = await Promise.all([
        api.getUser(user.id),
        api.getUserPermissions(user.id),
      ])
      if (!current()) return
      currentPermissionState.value = permissionsRes.data
      currentUser.value = {
        ...userRes.data,
        roles: permissionsRes.data.roles,
        protected: permissionsRes.data.protected,
      }
      await fetchUserProfilesAdmin()
    } catch (error) {
      if (current()) {
        flow.open.value = false
        ElMessage.error(getErrorMessage(error, '无法加载用户详情'))
      }
    } finally {
      if (current()) detailLoading.value = false
    }
  }

  async function fetchUserPermissions() {
    const id = currentUser.value?.id
    if (!id) return
    const current = flow.snapshot()
    const request = ++permissionRead
    permissionsLoading.value = true
    permissionsError.value = ''
    try {
      const res = await api.getUserPermissions(id)
      if (!current() || request !== permissionRead) return
      currentPermissionState.value = res.data
      if (currentUser.value?.id === id) {
        currentUser.value.roles = res.data.roles
        currentUser.value.protected = res.data.protected
      }
    } catch (error) {
      if (current() && request === permissionRead)
        permissionsError.value = '权限信息刷新失败，请关闭详情后重新打开'
      throw error
    } finally {
      if (current() && request === permissionRead) permissionsLoading.value = false
    }
  }

  async function fetchUserProfilesAdmin(direction?: 'prev' | 'next') {
    const id = currentUser.value?.id
    if (!id || profilesLoading.value || flow.busy.value || childOpen.value) return
    const current = flow.snapshot()
    const request = ++profileRead
    const active = () => current() && request === profileRead
    profilesLoading.value = true
    const read = async (cursor: string | null, limit: number) =>
      (await api.getUserProfiles(id, { cursor, limit })).data
    try {
      if (direction) {
        const move =
          direction === 'next' ? profilesPagination.goToNextPage : profilesPagination.goToPrevPage
        const page = await move(read, active)
        if (page && active()) userProfiles.value = page.items
      } else {
        const page = await read(
          profilesPagination.currentCursor.value,
          profilesPagination.limit.value,
        )
        if (active()) {
          profilesPagination.setPageData(page)
          userProfiles.value = page.items
        }
      }
    } catch (error) {
      if (active()) ElMessage.error(getErrorMessage(error, '无法加载用户角色列表'))
    } finally {
      if (active()) profilesLoading.value = false
    }
  }

  async function handleProfilesPageSizeChange(value: number) {
    if (blocked.value || profilesLoading.value || !profilesPagination.setLimit(value)) return
    await fetchUserProfilesAdmin()
  }

  function canMutate(permission: string, forbidSelf = false) {
    const target = currentUser.value
    if (
      !flow.open.value ||
      !target ||
      detailLoading.value ||
      permissionsError.value ||
      !hasPermission(permission)
    )
      return false
    if (forbidSelf && target.id === options.actor.value?.id) return false
    return (
      !(currentPermissionState.value?.protected || target.protected) ||
      (!!options.actor.value?.protected && hasPermission('permission_protected.manage.any'))
    )
  }

  interface Command {
    permission: string
    success: string
    failure: string
    write: (id: string) => Promise<unknown>
    confirm?: () => Promise<unknown>
    apply?: () => void
    kind?: 'password' | 'ban'
    close?: boolean
    forbidSelf?: boolean
    refreshPermissions?: boolean
    refreshActor?: boolean
  }

  async function runCommand(command: Command) {
    if (flow.busy.value) return
    if (
      !canMutate(command.permission, command.forbidSelf) ||
      permissionsLoading.value ||
      permissionsError.value
    )
      return
    if (childOpen.value && !command.kind) return
    const id = currentUser.value!.id
    activePermission.value = command.permission
    const token = flow.start()
    if (!token) return
    activeCommand.value = command.kind || 'command'
    const current = () =>
      token() && currentUser.value?.id === id && hasPermission(command.permission)
    try {
      try {
        if (command.confirm) {
          const owner = Symbol('user command confirmation')
          confirmationOwner = owner
          try {
            await command.confirm()
          } finally {
            if (confirmationOwner === owner) confirmationOwner = null
          }
        }
        if (!current() || !canMutate(command.permission, command.forbidSelf)) return
        await command.write(id)
      } catch (error) {
        if (current() && error !== 'cancel' && error !== 'close') {
          ElMessage.error(
            getErrorMessage(error, command.failure) +
              (!getErrorStatus(error) ? '；未能确认写入结果，请核对后再重试' : ''),
          )
        }
        return
      }
      if (!current()) return
      command.apply?.()
      if (command.kind === 'password') resetPasswordDialogVisible.value = false
      if (command.kind === 'ban') banDialogVisible.value = false
      ElMessage.success(command.success)
      if (command.close) flow.open.value = false
      const completed = flow.snapshot()
      try {
        await Promise.all([
          options.refreshUsers(),
          command.refreshPermissions ? fetchUserPermissions() : Promise.resolve(),
          command.refreshActor || id === options.actor.value?.id
            ? options.refreshActor()
            : Promise.resolve(),
        ])
      } catch {
        if (completed()) ElMessage.warning('操作已成功，但页面信息刷新失败')
      }
    } finally {
      if (token()) {
        activePermission.value = ''
        activeCommand.value = ''
      }
      flow.finish(token)
    }
  }

  const grantRole = (roleId: string) =>
    runCommand({
      permission: 'permission.grant.any',
      success: '角色已授予',
      failure: '授予角色失败',
      write: (id) => api.grantUserRole(id, roleId),
      refreshPermissions: true,
    })
  const revokeRole = (roleId: string) =>
    runCommand({
      permission: 'permission.revoke.any',
      success: '角色已撤销',
      failure: '撤销角色失败',
      confirm: () => ElMessageBox.confirm('确定要撤销该角色吗？', '确认', { type: 'warning' }),
      write: (id) => api.revokeUserRole(id, roleId),
      refreshPermissions: true,
    })
  async function transferProtected() {
    if (
      !options.actor.value?.protected ||
      currentPermissionState.value?.protected ||
      currentUser.value?.protected
    )
      return
    const name = currentUser.value?.display_name || currentUser.value?.email
    await runCommand({
      permission: 'permission_protected.manage.any',
      success: '超级管理员已转让',
      failure: '转让失败',
      forbidSelf: true,
      refreshPermissions: true,
      refreshActor: true,
      confirm: () =>
        ElMessageBox.confirm(`确定将超级管理员转让给 ${name} 吗？`, '确认转让', {
          type: 'warning',
        }),
      write: (id) => api.transferProtectedSubject(id),
    })
  }
  const setPermission = (code: string, effect: PermissionOverrideEffect) =>
    runCommand({
      permission: effect === 'allow' ? 'permission.grant.any' : 'permission.revoke.any',
      success: effect === 'allow' ? '权限已允许' : '权限已拒绝',
      failure: '权限更新失败',
      write: (id) => api.setUserPermissionOverride(id, code, effect),
      refreshPermissions: true,
    })
  function clearPermission(code: string) {
    const override = currentPermissionState.value?.overrides.find(
      (item) => item.permission_code === code,
    )
    if (!override) return
    return runCommand({
      permission: override.effect === 'allow' ? 'permission.revoke.any' : 'permission.grant.any',
      success: '权限已恢复继承',
      failure: '恢复权限继承失败',
      write: (id) => api.clearUserPermissionOverride(id, code),
      refreshPermissions: true,
    })
  }
  function deleteUser(user: User) {
    if (user.id !== currentUser.value?.id) return
    return runCommand({
      permission: 'account.delete.any',
      success: '用户已删除',
      failure: '删除用户失败',
      forbidSelf: true,
      close: true,
      confirm: () =>
        ElMessageBox.confirm('永久删除该用户？此操作不可逆！', '极端警告', { type: 'error' }),
      write: api.deleteUser,
    })
  }
  function showResetPasswordDialog() {
    if (!blocked.value && canMutate('account.update.any')) resetPasswordDialogVisible.value = true
  }
  function confirmResetPassword() {
    if (!resetPasswordDialogVisible.value || flow.busy.value) return
    const password = resetPasswordForm.value.new_password
    if (!password) return void ElMessage.error('请输入新密码')
    if (password !== resetPasswordForm.value.confirm_password)
      return void ElMessage.error('两次密码不一致')
    return runCommand({
      permission: 'account.update.any',
      kind: 'password',
      success: '密码已重置',
      failure: '重置失败',
      write: (id) => api.resetUserPassword({ user_id: id, new_password: password }),
    })
  }
  function showBanDialog() {
    if (!blocked.value && canMutate('account.ban.any', true)) banDialogVisible.value = true
  }
  function confirmBanUser() {
    if (!banDialogVisible.value || flow.busy.value) return
    const reason = banReason.value.trim()
    if (!reason) return void ElMessage.error('请填写封禁原因')
    const hours =
      banDurationType.value === 'preset' ? banPresetDuration.value : banCustomHours.value
    if (!Number.isInteger(hours) || hours < 1 || hours > 8760)
      return void ElMessage.error('请选择有效封禁时长')
    const bannedUntil = Date.now() + hours * 3600000
    let appliedBanUntil = bannedUntil
    return runCommand({
      permission: 'account.ban.any',
      kind: 'ban',
      success: '封禁已执行',
      failure: '封禁失败',
      forbidSelf: true,
      write: async (id) => {
        const result = await api.banUser(id, { banned_until: bannedUntil, reason })
        appliedBanUntil = result.data.banned_until
      },
      apply: () => {
        currentUser.value!.banned_until = appliedBanUntil
      },
    })
  }
  function unbanUser(user: User) {
    if (user.id !== currentUser.value?.id) return
    return runCommand({
      permission: 'account.unban.any',
      success: '封禁已解除',
      failure: '解除封禁失败',
      forbidSelf: true,
      write: api.unbanUser,
      apply: () => {
        currentUser.value!.banned_until = 0
      },
    })
  }

  return {
    flow,
    blocked,
    detailLoading,
    currentUser,
    currentPermissionState,
    permissionsLoading,
    permissionsError,
    userProfiles,
    profilesPagination,
    profilesLoading,
    resetPasswordDialogVisible,
    resetPasswordForm,
    resetting,
    banDialogVisible,
    banDurationType,
    banPresetDuration,
    banCustomHours,
    banReason,
    banDirty: banDirty.hasChanges,
    banning,
    showUserDetailDialog,
    handleProfilesPageSizeChange,
    handleProfilesNextPage: () => fetchUserProfilesAdmin('next'),
    handleProfilesPrevPage: () => fetchUserProfilesAdmin('prev'),
    grantRole,
    revokeRole,
    transferProtected,
    setPermission,
    clearPermission,
    deleteUser,
    showResetPasswordDialog,
    confirmResetPassword,
    showBanDialog,
    confirmBanUser,
    unbanUser,
  }
}
