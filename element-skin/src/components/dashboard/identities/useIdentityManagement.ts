import { computed, onScopeDispose, ref, watch } from 'vue'
import { onBeforeRouteUpdate } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  deleteExternalIdentity,
  getExternalIdentities,
  getIdentityProviders,
  patchExternalIdentity,
  startIdentityAuthorization,
} from '@/api/identity'
import { getOfficialProfileBindings } from '@/api/official-profiles'
import type { ExternalIdentity, IdentityProvider, OfficialProfileBinding } from '@/api/types'
import { useSessionStore } from '@/stores/session'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { getErrorMessage, getErrorStatus } from '@/utils/error'

/** One account's external identity commands, read baseline and external handoff. */
export function useIdentityManagement(navigate: (url: string) => void) {
  const session = useSessionStore()
  const context = computed(() =>
    JSON.stringify([
      session.generation,
      session.user?.id,
      [...(session.user?.permissions || [])].sort(),
    ]),
  )
  const permissions = computed(() => new Set(session.user?.permissions || []))
  const canReadIdentity = computed(() => permissions.value.has('external_identity.read.owned'))
  const canReadOfficialProfile = computed(() =>
    permissions.value.has('official_profile.read.owned'),
  )
  const canCreateIdentity = computed(() => permissions.value.has('external_identity.create.owned'))
  const canUpdateIdentity = computed(() => permissions.value.has('external_identity.update.owned'))
  const canDeleteIdentity = computed(() => permissions.value.has('external_identity.delete.owned'))
  const providers = ref<IdentityProvider[]>([])
  const identities = ref<ExternalIdentity[]>([])
  const bindings = ref<OfficialProfileBinding[]>([])
  const loading = ref(false)
  const readError = ref('')
  const ready = ref(false)
  const busy = ref(false)
  const handingOff = ref(false)
  const blocked = computed(() => busy.value || loading.value || !ready.value)
  const protectedPage = computed(() => busy.value && !handingOff.value)
  const showAddIdentityDialog = ref(false)
  const authorizingProviderId = ref('')
  const reconnectingIdentityId = ref('')
  const linkProviders = computed(() => providers.value.filter((provider) => provider.link_enabled))
  let revision = 0
  let read = 0
  let command = 0
  let disposed = false
  let confirmationOwner: symbol | null = null

  useUnsavedChangesGuard({ dirty: ref(false), busy: protectedPage })
  onBeforeRouteUpdate(() => {
    if (!protectedPage.value) return true
    ElMessage.warning('操作正在进行，请完成后再切换页面')
    return false
  })

  function snapshot() {
    const version = revision
    return () => !disposed && version === revision && !!session.user
  }

  function reset() {
    revision++
    read++
    if (confirmationOwner) {
      confirmationOwner = null
      ElMessageBox.close()
    }
    busy.value = false
    handingOff.value = false
    loading.value = false
    ready.value = false
    readError.value = ''
    showAddIdentityDialog.value = false
    authorizingProviderId.value = ''
    reconnectingIdentityId.value = ''
    providers.value = []
    identities.value = []
    bindings.value = []
  }

  async function loadIdentityState(afterWrite?: string) {
    if (disposed || !session.user) return false
    const active = snapshot()
    const request = ++read
    const current = () => active() && request === read
    loading.value = true
    ready.value = false
    readError.value = ''
    try {
      const [providerResponse, identityResponse, bindingResponse] = await Promise.all([
        getIdentityProviders(),
        canReadIdentity.value ? getExternalIdentities() : Promise.resolve(null),
        canReadOfficialProfile.value ? getOfficialProfileBindings() : Promise.resolve(null),
      ])
      if (!current()) return false
      providers.value = providerResponse.data.items
      identities.value = identityResponse?.data.items || []
      bindings.value = bindingResponse?.data.items || []
      ready.value = true
      return true
    } catch (error) {
      if (current()) {
        readError.value = getErrorMessage(error, '加载身份失败')
        if (afterWrite) ElMessage.warning(afterWrite)
        else ElMessage.error('加载身份失败: ' + readError.value)
      }
      return false
    } finally {
      if (current()) loading.value = false
    }
  }

  function begin(permission: string) {
    if (disposed || !session.user || blocked.value || !permissions.value.has(permission))
      return null
    const active = snapshot()
    const owner = ++command
    busy.value = true
    return () => active() && owner === command && permissions.value.has(permission)
  }

  function finish(current: () => boolean) {
    if (!current() || handingOff.value) return
    busy.value = false
    authorizingProviderId.value = ''
    reconnectingIdentityId.value = ''
  }

  async function confirm<T>(action: () => Promise<T>) {
    const owner = Symbol('identity command confirmation')
    confirmationOwner = owner
    try {
      return await action()
    } finally {
      if (confirmationOwner === owner) confirmationOwner = null
    }
  }

  function reportFailure(error: unknown, prefix: string, uncertain = false) {
    if (error === 'cancel' || error === 'close') return
    ElMessage.error(
      prefix +
        ': ' +
        getErrorMessage(error, '请稍后再试') +
        (uncertain && !getErrorStatus(error) ? '；未能确认写入结果，请核对后再重试' : ''),
    )
  }

  function openAddIdentity() {
    if (!canCreateIdentity.value || blocked.value || !linkProviders.value.length) return
    showAddIdentityDialog.value = true
  }

  async function authorize(providerId: string, identityId?: string) {
    if (!linkProviders.value.some((provider) => provider.id === providerId)) return
    if (identityId) {
      const identity = identities.value.find((item) => item.id === identityId)
      if (
        !canReadIdentity.value ||
        !identity ||
        identity.provider_id !== providerId ||
        !identity.provider_enabled ||
        !identity.provider_link_enabled ||
        identity.authorization_status !== 'reauthorization_required'
      )
        return
    }
    const current = begin('external_identity.create.owned')
    if (!current) return
    if (identityId) reconnectingIdentityId.value = identityId
    else authorizingProviderId.value = providerId
    try {
      const response = await startIdentityAuthorization({
        provider_id: providerId,
        intent: 'link',
        ...(identityId ? { identity_id: identityId } : {}),
      })
      if (!current()) return
      const url = new URL(response.data.authorization_url, window.location.origin)
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('身份授权跳转地址无效')
      handingOff.value = true
      navigate(url.href)
    } catch (error) {
      if (current()) {
        handingOff.value = false
        reportFailure(error, identityId ? '无法重新连接' : '无法连接身份')
      }
    } finally {
      finish(current)
    }
  }

  function connectProvider(providerId: string) {
    return authorize(providerId)
  }

  function reconnectIdentity(identity: ExternalIdentity) {
    return authorize(identity.provider_id, identity.id)
  }

  async function renameIdentity(identity: ExternalIdentity) {
    const target = identities.value.find((item) => item.id === identity.id)
    if (!canReadIdentity.value || !target) return
    const current = begin('external_identity.update.owned')
    if (!current) return
    const { id, label, display_name, email, provider_name } = target
    let writing = false
    try {
      const result = await confirm(() =>
        ElMessageBox.prompt('设置一个只在本站显示的标签', '修改身份标签', {
          inputValue: label,
          inputPlaceholder: display_name || email || provider_name,
          inputValidator: (value) =>
            [...String(value || '')].length <= 80 || '标签长度不能超过 80 个字符',
        }),
      )
      if (!current() || !canReadIdentity.value || !identities.value.some((item) => item.id === id))
        return
      const nextLabel = result.value.trim()
      if ([...nextLabel].length > 80 || nextLabel === label) return
      writing = true
      await patchExternalIdentity(id, { label: nextLabel })
      if (!current()) return
      identities.value = identities.value.map((item) =>
        item.id === id ? { ...item, label: nextLabel } : item,
      )
      ElMessage.success('身份标签已更新')
      await loadIdentityState('身份标签已更新，但页面信息刷新失败，请重新加载后继续操作')
    } catch (error) {
      if (current()) reportFailure(error, '更新失败', writing)
    } finally {
      finish(current)
    }
  }

  async function removeIdentity(identity: ExternalIdentity) {
    const target = identities.value.find((item) => item.id === identity.id)
    if (!canReadIdentity.value || !target) return
    const current = begin('external_identity.delete.owned')
    if (!current) return
    const id = target.id
    let writing = false
    try {
      await confirm(() =>
        ElMessageBox.confirm(
          '删除身份会同时解除它关联的正版角色关系，但不会删除任何本站角色。此操作不可撤销。',
          '删除外部身份',
          { type: 'warning', confirmButtonText: '删除身份', cancelButtonText: '取消' },
        ),
      )
      if (!current() || !canReadIdentity.value || !identities.value.some((item) => item.id === id))
        return
      writing = true
      await deleteExternalIdentity(id)
      if (!current()) return
      identities.value = identities.value.filter((item) => item.id !== id)
      bindings.value = bindings.value.filter((item) => item.identity_id !== id)
      ElMessage.success('身份已删除')
      await loadIdentityState('身份已删除，但页面信息刷新失败，请重新加载后继续操作')
    } catch (error) {
      if (current()) reportFailure(error, '删除失败', writing)
    } finally {
      finish(current)
    }
  }

  function reload() {
    if (!busy.value && !loading.value) return loadIdentityState()
  }

  watch(
    context,
    () => {
      reset()
      void loadIdentityState()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    reset()
  })

  return {
    providers,
    identities,
    bindings,
    loading,
    readError,
    busy,
    blocked,
    showAddIdentityDialog,
    authorizingProviderId,
    reconnectingIdentityId,
    linkProviders,
    canCreateIdentity,
    canUpdateIdentity,
    canDeleteIdentity,
    openAddIdentity,
    connectProvider,
    reconnectIdentity,
    renameIdentity,
    removeIdentity,
    reload,
  }
}
