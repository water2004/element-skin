import { computed, ref, watch, type Ref } from 'vue'
import { ElMessage } from 'element-plus'
import { createProfile } from '@/api/profiles'
import { createOfficialProfileBinding } from '@/api/official-profiles'
import type { ExternalIdentity, OfficialProfileBinding } from '@/api/types'
import { useDialogFlow } from '@/composables/useDialogFlow'
import { useDirtySnapshot } from '@/composables/useDirtySnapshot'
import {
  getErrorMessage,
  getErrorStatus,
  isExternalIdentityReauthorizationRequired,
} from '@/utils/error'
import { availableOfficialBindingIdentities } from './officialBinding'

interface RoleCreationOptions {
  actorKey: Readonly<Ref<string | null>>
  canCreate: Readonly<Ref<boolean>>
  canBind: Readonly<Ref<boolean>>
  blocked: Readonly<Ref<boolean>>
  identities: Ref<ExternalIdentity[]>
  bindings: Ref<OfficialProfileBinding[]>
  bindingReady: Readonly<Ref<boolean>>
  onCreated: () => Promise<void>
  onBound: () => Promise<void>
}

export function useRoleCreationFlows(options: RoleCreationOptions) {
  const name = ref('')
  const creation = useDialogFlow({
    actorKey: options.actorKey,
    allowed: options.canCreate,
    dirty: computed(() => !!name.value),
    reset: () => {
      name.value = ''
    },
  })

  const identityId = ref('')
  const selection = useDirtySnapshot(identityId)
  const availableIdentities = computed(() =>
    availableOfficialBindingIdentities(options.identities.value, options.bindings.value),
  )
  const binding = useDialogFlow({
    actorKey: options.actorKey,
    allowed: options.canBind,
    dirty: selection.hasChanges,
    reset: () => {
      identityId.value = ''
      selection.capture()
    },
  })
  watch(
    [binding.open, availableIdentities, options.bindingReady],
    ([opened, available, ready]) => {
      if (!opened || !ready || binding.busy.value || selection.hasChanges.value) return
      if (!available.some((identity) => identity.id === identityId.value)) {
        identityId.value = available[0]?.id || ''
        selection.capture()
      }
    },
    { flush: 'sync' },
  )

  async function refreshAfterSuccess(
    flow: typeof creation,
    refresh: () => Promise<void>,
    warning: string,
  ) {
    const current = flow.snapshot()
    try {
      await refresh()
    } catch {
      if (current()) ElMessage.warning(warning)
    }
  }

  function reportFailure(error: unknown, fallback: string) {
    ElMessage.error(
      `${fallback}: ${getErrorMessage(error, fallback)}` +
        (!getErrorStatus(error) ? '；未能确认写入结果，请核对后再重试' : ''),
    )
  }

  async function createRole() {
    if (options.blocked.value || binding.busy.value) return
    const value = name.value.trim()
    if (!value) return void ElMessage.error('请输入角色名称')
    const current = creation.start()
    if (!current) return
    try {
      await createProfile({ name: value })
    } catch (error) {
      if (current()) reportFailure(error, '创建失败')
      return
    } finally {
      creation.finish(current)
    }
    if (!current()) return
    creation.open.value = false
    ElMessage.success('创建成功')
    await refreshAfterSuccess(creation, options.onCreated, '角色已创建，但页面信息刷新失败')
  }

  async function bindOfficialProfile() {
    if (options.blocked.value || creation.busy.value || !options.bindingReady.value) return
    const identity = availableIdentities.value.find((item) => item.id === identityId.value)
    if (!identity) return void ElMessage.warning('请选择当前可用且尚未绑定的 Microsoft 账户')
    const current = binding.start()
    if (!current) return
    try {
      await createOfficialProfileBinding({ identity_id: identity.id })
    } catch (error) {
      if (current()) {
        if (isExternalIdentityReauthorizationRequired(error)) {
          ElMessage.warning('该 Microsoft 身份需要重新连接，请前往身份管理完成授权')
        } else reportFailure(error, '绑定失败')
      }
      return
    } finally {
      binding.finish(current)
    }
    if (!current()) return
    binding.open.value = false
    ElMessage.success('正版角色已绑定；可在角色详情中同步正版数据')
    await refreshAfterSuccess(binding, options.onBound, '正版角色已绑定，但页面信息刷新失败')
  }

  return { creation, name, createRole, binding, identityId, bindOfficialProfile }
}
