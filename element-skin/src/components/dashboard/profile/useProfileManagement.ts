import { computed, onScopeDispose, ref, watch } from 'vue'
import { isNavigationFailure, onBeforeRouteUpdate, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { changePassword, deleteMe, getMe, patchMe } from '@/api/me'
import { useSessionStore } from '@/stores/session'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { getErrorMessage, getErrorStatus } from '@/utils/error'

/** Account form, child email flow and self-deletion share one command boundary. */
export function useProfileManagement() {
  const session = useSessionStore()
  const router = useRouter()
  const context = computed(() =>
    JSON.stringify([
      session.generation,
      session.user?.id,
      [...(session.user?.permissions || [])].sort(),
      !!session.user?.protected,
    ]),
  )
  const canUpdateOwnAccount = computed(
    () => !!session.user?.permissions?.includes('account.update.self'),
  )
  const canChangeOwnPassword = computed(
    () => !!session.user?.permissions?.includes('account_password.update.self'),
  )
  const canDeleteOwnAccount = computed(
    () => !!session.user?.permissions?.includes('account.delete.self') && !session.user.protected,
  )
  const form = ref({ display_name: '', old_password: '', new_password: '', confirm_password: '' })
  const confirmedDisplayName = ref('')
  const showDeleteDialog = ref(false)
  const showEmailChangeDialog = ref(false)
  const deleteConfirmText = ref('')
  const operation = ref<'' | 'save' | 'delete'>('')
  const emailBusy = ref(false)
  const refreshing = ref(false)
  const refreshError = ref('')
  const deleted = ref(false)
  const busy = computed(() => operation.value !== '' || emailBusy.value)
  const saving = computed(() => operation.value === 'save')
  const deletingAccount = computed(() => operation.value === 'delete')
  const dirty = computed(
    () =>
      form.value.display_name !== confirmedDisplayName.value ||
      !!form.value.old_password ||
      !!form.value.new_password ||
      !!form.value.confirm_password,
  )
  const blocked = computed(
    () => busy.value || refreshing.value || !!refreshError.value || deleted.value || !session.user,
  )
  const formBlocked = computed(
    () => blocked.value || showEmailChangeDialog.value || showDeleteDialog.value,
  )
  let revision = 0
  let command = 0
  let read = 0
  let disposed = false

  useUnsavedChangesGuard({ context: context, dirty, busy })
  onBeforeRouteUpdate(() => {
    if (!busy.value) return true
    ElMessage.warning('操作正在进行，请完成后再切换页面')
    return false
  })

  function clearPasswords() {
    form.value.old_password = ''
    form.value.new_password = ''
    form.value.confirm_password = ''
  }

  function reset() {
    revision++
    command++
    read++
    confirmedDisplayName.value = session.user?.display_name || ''
    form.value.display_name = confirmedDisplayName.value
    clearPasswords()
    showDeleteDialog.value = false
    showEmailChangeDialog.value = false
    deleteConfirmText.value = ''
    operation.value = ''
    emailBusy.value = false
    refreshing.value = false
    refreshError.value = ''
    deleted.value = false
  }

  function snapshot() {
    const version = revision
    return () => !disposed && revision === version
  }

  function begin(next: 'save' | 'delete') {
    if (disposed || blocked.value || showEmailChangeDialog.value) return null
    if (next === 'save' && showDeleteDialog.value) return null
    const active = snapshot()
    const owner = ++command
    operation.value = next
    return () => active() && owner === command && !!session.user
  }

  function finish(current: () => boolean) {
    if (current()) operation.value = ''
  }

  function writeFailure(error: unknown, prefix: string) {
    return (
      prefix +
      ': ' +
      getErrorMessage(error, '请稍后再试') +
      (!getErrorStatus(error) ? '；未能确认写入结果，请核对后再重试' : '')
    )
  }

  async function refreshAccount(failure = '账号信息刷新失败，请重新加载后继续操作') {
    if (disposed || !session.user) return false
    const active = snapshot()
    const request = ++read
    const id = session.user.id
    const current = () => active() && request === read && id === session.user?.id
    refreshing.value = true
    refreshError.value = ''
    try {
      const response = await getMe()
      if (!current()) return false
      if (response.data.id !== id) throw new Error('账号信息与当前会话不一致')
      session.user = response.data
      return true
    } catch {
      if (current()) {
        refreshError.value = failure
        ElMessage.warning(failure)
      }
      return false
    } finally {
      if (current()) refreshing.value = false
    }
  }

  async function updateProfile() {
    const current = begin('save')
    if (!current) return
    const payload = { ...form.value }
    const changingPassword =
      !!payload.old_password || !!payload.new_password || !!payload.confirm_password
    const changingName = payload.display_name !== confirmedDisplayName.value
    let passwordSaved = false
    try {
      if (changingPassword) {
        if (!canChangeOwnPassword.value) {
          ElMessage.warning('当前账号无权修改密码')
          return
        }
        if (!payload.old_password) {
          ElMessage.error('请输入旧密码')
          return
        }
        if (!payload.new_password) {
          ElMessage.error('请输入新密码')
          return
        }
        if (payload.new_password !== payload.confirm_password) {
          ElMessage.error('两次输入的新密码不一致')
          return
        }
      }
      if (changingName && !canUpdateOwnAccount.value) {
        ElMessage.warning('当前账号无权修改个人资料')
        return
      }
      if (!changingName && !changingPassword) return
      if (changingPassword) {
        await changePassword({
          old_password: payload.old_password,
          new_password: payload.new_password,
        })
        if (!current()) return
        passwordSaved = true
        clearPasswords()
        ElMessage.success('密码修改成功')
      }
      if (changingName) {
        if (!current() || !canUpdateOwnAccount.value) return
        await patchMe({ display_name: payload.display_name })
        if (!current()) return
        confirmedDisplayName.value = payload.display_name
        ElMessage.success('信息修改成功')
      }
      await refreshAccount('修改已保存，但账号信息刷新失败，请重新加载后继续操作')
    } catch (error) {
      if (current()) {
        ElMessage.error(
          writeFailure(error, passwordSaved ? '密码已修改，但资料保存失败' : '保存失败'),
        )
      }
    } finally {
      finish(current)
    }
  }

  function openEmailChange() {
    if (formBlocked.value || !canUpdateOwnAccount.value) return
    showEmailChangeDialog.value = true
  }

  function openDeleteAccount() {
    if (formBlocked.value || !canDeleteOwnAccount.value) return
    showDeleteDialog.value = true
  }

  async function handleEmailChanged() {
    await refreshAccount('邮箱已重设，但账号信息刷新失败，请重新加载后继续操作')
  }

  function reloadAccount() {
    if (!busy.value && !refreshing.value && !showEmailChangeDialog.value && !showDeleteDialog.value)
      return refreshAccount()
  }

  async function confirmDeleteAccount() {
    if (
      !showDeleteDialog.value ||
      !canDeleteOwnAccount.value ||
      deleteConfirmText.value !== '注销账号'
    )
      return
    const current = begin('delete')
    if (!current) return
    try {
      await deleteMe()
      if (!current()) return
      showDeleteDialog.value = false
      clearPasswords()
      session.clearSession()
      deleted.value = true
      ElMessage.success('账号已注销')
      const active = snapshot()
      try {
        const result = await router.replace('/')
        if (active() && isNavigationFailure(result))
          ElMessage.warning('账号已注销，但返回首页失败，请手动返回首页')
      } catch {
        if (active()) ElMessage.warning('账号已注销，但返回首页失败，请手动返回首页')
      }
    } catch (error) {
      if (current()) ElMessage.error(writeFailure(error, '注销失败'))
    } finally {
      finish(current)
    }
  }

  watch(context, reset, { immediate: true, flush: 'sync' })
  watch(
    () => session.user?.display_name,
    (value) => {
      const changed = form.value.display_name !== confirmedDisplayName.value
      confirmedDisplayName.value = value || ''
      if (!changed) form.value.display_name = confirmedDisplayName.value
    },
    { flush: 'sync' },
  )
  watch(
    showDeleteDialog,
    () => {
      deleteConfirmText.value = ''
      if (operation.value === 'delete') {
        command++
        operation.value = ''
      }
    },
    { flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    reset()
  })

  return {
    form,
    dirty,
    busy,
    saving,
    deletingAccount,
    blocked,
    formBlocked,
    refreshing,
    refreshError,
    showDeleteDialog,
    showEmailChangeDialog,
    deleteConfirmText,
    emailBusy,
    canUpdateOwnAccount,
    canChangeOwnPassword,
    canDeleteOwnAccount,
    updateProfile,
    openEmailChange,
    openDeleteAccount,
    handleEmailChanged,
    reloadAccount,
    confirmDeleteAccount,
  }
}
