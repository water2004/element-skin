import { computed, ref, watch, type Ref } from 'vue'
import { ElMessage } from 'element-plus'
import { getRemoteYggProfiles, importRemoteYggProfiles } from '@/api/remote-ygg'
import type { YggdrasilImportResult } from '@/api/types'
import { getErrorMessage, getErrorStatus } from '@/utils/error'
import { useDialogFlow } from '@/composables/useDialogFlow'

export interface RemoteYggProfile {
  id: string
  name: string
}

export interface RemoteYggImportDeps {
  actorKey: Readonly<Ref<string | null>>
  allowed: Readonly<Ref<boolean>>
  blocked: Readonly<Ref<boolean>>
  getProfiles?: typeof getRemoteYggProfiles
  importProfiles?: typeof importRemoteYggProfiles
  onImported?: () => Promise<void> | void
  success?: (message: string) => void
  warning?: (message: string) => void
  error?: (message: string) => void
}

export function selectedRemoteYggProfiles(
  profiles: RemoteYggProfile[],
  selectedProfileIds: string[],
) {
  const selected = new Set(selectedProfileIds)
  return profiles.filter((profile) => selected.has(profile.id))
}

export function remoteYggImportPayload(profiles: RemoteYggProfile[]) {
  return profiles.map((profile) => ({
    profile_id: profile.id,
    profile_name: profile.name,
  }))
}

export function remoteYggImportResultMessage(result: Partial<YggdrasilImportResult>) {
  const successCount = result.success_count ?? 0
  const failureCount = result.failure_count ?? 0
  return {
    type: failureCount > 0 ? 'warning' : 'success',
    message:
      failureCount > 0
        ? `已导入 ${successCount} 个角色，${failureCount} 个失败`
        : `成功导入 ${successCount} 个角色`,
  } as const
}

export function useRemoteYggProfileImport(deps: RemoteYggImportDeps) {
  const yggStep = ref<'input' | 'select'>('input')
  const yggApiUrl = ref('')
  const yggUsername = ref('')
  const yggPassword = ref('')
  const yggProfiles = ref<RemoteYggProfile[]>([])
  const selectedYggProfiles = ref<string[]>([])
  let previewRevision = 0
  // The import endpoint still requires the source URL after credentials are cleared.
  let importApiUrl = ''
  const credentials = computed(() => ({
    api_url: yggApiUrl.value,
    username: yggUsername.value,
    password: yggPassword.value,
  }))
  const flow = useDialogFlow({
    actorKey: deps.actorKey,
    allowed: deps.allowed,
    dirty: computed(
      () =>
        !!yggApiUrl.value ||
        !!yggUsername.value ||
        !!yggPassword.value ||
        yggStep.value === 'select',
    ),
    reset: resetYggImport,
  })
  watch(
    credentials,
    () => {
      previewRevision++
      importApiUrl = ''
      yggProfiles.value = []
      selectedYggProfiles.value = []
    },
    { flush: 'sync' },
  )

  const previewProfiles = deps.getProfiles ?? getRemoteYggProfiles
  const importProfiles = deps.importProfiles ?? importRemoteYggProfiles
  const notifySuccess = deps.success ?? ElMessage.success
  const notifyWarning = deps.warning ?? ElMessage.warning
  const notifyError = deps.error ?? ElMessage.error

  async function getYggProfiles() {
    if (
      yggStep.value !== 'input' ||
      !flow.open.value ||
      flow.busy.value ||
      deps.blocked.value ||
      !deps.allowed.value
    )
      return
    if (!yggApiUrl.value || !yggUsername.value || !yggPassword.value) {
      notifyWarning('请填写完整信息')
      return
    }
    const current = flow.start()
    if (!current) return
    const input = { ...credentials.value }
    const version = previewRevision
    try {
      const res = await previewProfiles(input)
      if (!current() || version !== previewRevision) return
      const profiles = res.data.items
      clearCredentials()
      if (profiles.length === 0) {
        notifyWarning('该账户下没有角色')
      } else {
        importApiUrl = input.api_url
        yggProfiles.value = profiles
        yggStep.value = 'select'
        selectedYggProfiles.value = []
      }
    } catch (e: unknown) {
      if (current() && version === previewRevision)
        notifyError('获取失败: ' + getErrorMessage(e, '获取失败'))
    } finally {
      flow.finish(current)
    }
  }

  async function importYggProfile() {
    if (!flow.open.value || flow.busy.value || deps.blocked.value || !deps.allowed.value) return
    const selectedProfiles = selectedRemoteYggProfiles(yggProfiles.value, selectedYggProfiles.value)
    if (selectedProfiles.length === 0) return
    if (
      yggStep.value !== 'select' ||
      !importApiUrl ||
      selectedYggProfiles.value.some(
        (id) => !yggProfiles.value.some((profile) => profile.id === id),
      )
    ) {
      notifyWarning('请重新获取角色并选择有效角色')
      return
    }
    const payload = { api_url: importApiUrl, profiles: remoteYggImportPayload(selectedProfiles) }
    const current = flow.start()
    if (!current) return
    let result: YggdrasilImportResult
    try {
      const res = await importProfiles(payload)
      result = res.data
    } catch (e: unknown) {
      if (current())
        notifyError(
          '导入失败: ' +
            getErrorMessage(e, '导入失败') +
            (!getErrorStatus(e) ? '；未能确认写入结果，请核对后再重试' : ''),
        )
      return
    } finally {
      flow.finish(current)
    }
    if (!current()) return
    const notice = remoteYggImportResultMessage(result)
    if (notice.type === 'warning') notifyWarning(notice.message)
    else notifySuccess(notice.message)
    if (result.success_count === 0) return
    flow.open.value = false
    const completed = flow.snapshot()
    try {
      await deps.onImported?.()
    } catch {
      if (completed()) notifyWarning('导入结果已确认，但页面信息刷新失败')
    }
  }

  function resetYggImport() {
    previewRevision++
    importApiUrl = ''
    yggStep.value = 'input'
    clearCredentials()
    yggProfiles.value = []
    selectedYggProfiles.value = []
  }

  function clearCredentials() {
    yggApiUrl.value = ''
    yggUsername.value = ''
    yggPassword.value = ''
  }

  return {
    showYggImportDialog: flow.open,
    yggStep,
    yggApiUrl,
    yggUsername,
    yggPassword,
    yggProfiles,
    selectedYggProfiles,
    yggLoading: flow.busy,
    hasChanges: flow.hasChanges,
    getYggProfiles,
    importYggProfile,
  }
}
