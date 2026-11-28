import { computed, nextTick, onScopeDispose, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { isNavigationFailure, useRoute, useRouter } from 'vue-router'
import {
  createOAuthApp,
  deleteOAuthApp,
  getOAuthApp,
  getOAuthWebhookEventCatalog,
  getPermissionCatalog,
  rotateOAuthSecret,
  submitOAuthAppReview,
  updateOAuthApp,
  type OAuthClient,
  type OAuthWebhookEventDefinition,
} from '@/api/oauth'
import type { PermissionDefinition } from '@/api/types'
import { useDirtySnapshot } from '@/composables/useDirtySnapshot'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { canAccessSitePath, firstAccessibleSitePath } from '@/permissions/sitePages'
import { useSessionStore } from '@/stores/session'
import { getErrorMessage, getErrorStatus } from '@/utils/error'
import {
  availableOAuthWebhookEvents,
  delegableOAuthPermissions,
  emptyOAuthAppForm,
  endpointsWithAllowedEvents,
  oauthAppValidationError,
  oauthClientPayload,
  permissionsForOAuthClientType,
  type WebhookEndpointForm,
} from './oauthAppFormState'

export function useOAuthAppForm(options: { onSecretRotated?: () => void } = {}) {
  const route = useRoute()
  const router = useRouter()
  const session = useSessionStore()
  const clientId = computed(() => String(route.params.client_id ?? ''))
  const permissions = computed(() => session.user?.permissions ?? [])
  const permissionKey = computed(() => JSON.stringify([...permissions.value].sort()))
  const actorKey = computed(() =>
    session.user ? `${session.generation}:${session.user.id}` : null,
  )
  const context = computed(() =>
    JSON.stringify([actorKey.value, clientId.value, permissionKey.value]),
  )
  const allowed = computed(() =>
    canAccessSitePath(
      clientId.value ? `/dashboard/oauth/apps/${clientId.value}/edit` : '/dashboard/oauth/apps/new',
      permissions.value,
    ),
  )
  const returnPath = computed(() =>
    canAccessSitePath('/dashboard/oauth', permissions.value)
      ? '/dashboard/oauth'
      : (firstAccessibleSitePath(permissions.value) ?? '/'),
  )
  const canCreateApps = computed(() => permissions.value.includes('oauth_app.create.owned'))
  const canUpdateApps = computed(() => permissions.value.includes('oauth_app.update.owned'))
  const canDeleteApps = computed(() => permissions.value.includes('oauth_app.delete.owned'))
  const app = ref<OAuthClient | null>(null)
  const catalog = ref<PermissionDefinition[]>([])
  const webhookCatalog = ref<OAuthWebhookEventDefinition[]>([])
  const form = reactive(emptyOAuthAppForm())
  const loading = ref(false)
  const loadError = ref('')
  const ready = ref(false)
  const deleted = ref(false)
  const operation = ref<'' | 'save' | 'rotate' | 'delete'>('')
  const busy = computed(() => operation.value !== '')
  const saving = computed(() => operation.value === 'save')
  const rotating = computed(() => operation.value === 'rotate')
  const deleting = computed(() => operation.value === 'delete')
  const clientSecret = ref('')
  const endpointSecrets = ref<Record<string, string>>({})
  const dirty = useDirtySnapshot(computed(() => ({ ...form })))
  const hasChanges = computed(() => ready.value && dirty.hasChanges.value)
  const ownedTarget = computed(
    () =>
      !!app.value &&
      app.value.client_id === clientId.value &&
      app.value.owner_user_id === session.user?.id,
  )
  const canEditFields = computed(
    () =>
      ready.value &&
      allowed.value &&
      !deleted.value &&
      (clientId.value
        ? ownedTarget.value && canUpdateApps.value
        : !app.value && canCreateApps.value),
  )
  const canEditCreated = computed(
    () =>
      !!app.value &&
      !clientId.value &&
      canAccessSitePath(`/dashboard/oauth/apps/${app.value.client_id}/edit`, permissions.value),
  )
  const primaryLabel = computed(() => {
    if (!app.value) return '提交审核'
    if (app.value.status === 'pending') return '保存修改'
    return hasChanges.value ? '保存并重新提交' : '重新提交审核'
  })
  const delegablePermissions = computed(() =>
    delegableOAuthPermissions(catalog.value, permissions.value, form.client_type),
  )
  const availableWebhookEvents = computed(() =>
    availableOAuthWebhookEvents(webhookCatalog.value, form.permissions, form.client_type),
  )
  const availableEventSet = computed(
    () => new Set(availableWebhookEvents.value.map((event) => event.type)),
  )
  const visibleEndpointSecrets = computed(() =>
    Object.entries(endpointSecrets.value).map(([id, secret]) => ({
      id,
      secret,
      url: app.value?.webhook_endpoints.find((endpoint) => endpoint.id === id)?.url ?? id,
    })),
  )
  let revision = 0
  let disposed = false
  let hydrating = false
  let endpointSequence = 0
  let confirmationOwner: symbol | null = null
  let handoff: { actor: string | null; permissions: string; target: string } | null = null

  useUnsavedChangesGuard({ context: context, dirty: hasChanges, busy })

  function snapshot() {
    const version = revision
    const scope = context.value
    return () =>
      !disposed &&
      revision === version &&
      context.value === scope &&
      !!actorKey.value &&
      allowed.value
  }

  function clearSecrets() {
    clientSecret.value = ''
    endpointSecrets.value = {}
  }

  function hydrate(next: OAuthClient) {
    if (next.client_type === 'public') clientSecret.value = ''
    else if (next.client_secret) clientSecret.value = next.client_secret
    const secrets: Record<string, string> = {}
    for (const endpoint of next.webhook_endpoints) {
      const secret = endpoint.signing_secret ?? endpointSecrets.value[endpoint.id]
      if (secret) secrets[endpoint.id] = secret
    }
    endpointSecrets.value = secrets
    // Keep revealed secrets in their dedicated memory-only state, outside the form baseline.
    const confirmed = {
      ...next,
      webhook_endpoints: next.webhook_endpoints.map((endpoint) => ({ ...endpoint })),
    }
    delete confirmed.client_secret
    for (const endpoint of confirmed.webhook_endpoints) delete endpoint.signing_secret
    app.value = confirmed
    hydrating = true
    Object.assign(form, {
      name: next.name,
      description: next.description,
      redirect_uri: next.redirect_uri,
      website_url: next.website_url,
      client_type: next.client_type,
      permissions: [...next.permissions],
      webhook_endpoints: next.webhook_endpoints.map((endpoint) => ({
        key: endpoint.id,
        id: endpoint.id,
        url: endpoint.url,
        enabled: endpoint.enabled,
        events: [...endpoint.events],
      })),
    })
    hydrating = false
    dirty.capture()
  }

  function reset() {
    revision++
    if (confirmationOwner) {
      confirmationOwner = null
      ElMessageBox.close()
    }
    operation.value = ''
    loading.value = false
    ready.value = false
    deleted.value = false
    loadError.value = ''
    app.value = null
    catalog.value = []
    webhookCatalog.value = []
    clearSecrets()
    hydrating = true
    Object.assign(form, emptyOAuthAppForm())
    hydrating = false
    dirty.reset()
    endpointSequence = 0
  }

  async function load() {
    if (loading.value || ready.value || !allowed.value || !actorKey.value) return
    revision++
    const current = snapshot()
    const target = clientId.value
    loading.value = true
    loadError.value = ''
    try {
      await nextTick()
      if (!current()) return
      const [permissionResponse, eventResponse] = await Promise.all([
        getPermissionCatalog(),
        getOAuthWebhookEventCatalog(),
      ])
      if (!current()) return
      catalog.value = permissionResponse.data.permissions
      webhookCatalog.value = eventResponse.data.events
      if (target) {
        const response = await getOAuthApp(target)
        if (!current()) return
        if (
          response.data.owner_user_id !== session.user?.id ||
          response.data.client_id !== target
        ) {
          throw new Error('当前应用不属于此账号或与请求目标不一致')
        }
        hydrate(response.data)
      } else dirty.capture()
      ready.value = true
    } catch (error) {
      if (current()) loadError.value = getErrorMessage(error, '加载应用配置失败')
    } finally {
      if (current()) loading.value = false
    }
  }

  watch(
    context,
    () => {
      const adopt =
        handoff &&
        handoff.target === clientId.value &&
        handoff.actor === actorKey.value &&
        handoff.permissions === permissionKey.value &&
        allowed.value &&
        ownedTarget.value
      handoff = null
      if (adopt) {
        revision++
        operation.value = ''
        dirty.capture()
      } else {
        reset()
        void load()
      }
    },
    { immediate: true, flush: 'sync' },
  )

  watch(
    () => form.client_type,
    (type) => {
      if (hydrating || !canEditFields.value || busy.value) return
      form.permissions = permissionsForOAuthClientType(form.permissions, catalog.value, type)
    },
    { flush: 'sync' },
  )
  watch(
    availableEventSet,
    (available) => {
      if (hydrating || !canEditFields.value || busy.value) return
      form.webhook_endpoints = endpointsWithAllowedEvents(form.webhook_endpoints, available)
    },
    { flush: 'sync' },
  )

  onScopeDispose(() => {
    disposed = true
    handoff = null
    reset()
  })

  function addEndpoint() {
    if (!canEditFields.value || busy.value || form.webhook_endpoints.length >= 5) return
    form.webhook_endpoints.push({
      key: `new-${++endpointSequence}`,
      url: '',
      enabled: true,
      events: [],
    })
  }
  function removeEndpoint(index: number) {
    if (canEditFields.value && !busy.value) form.webhook_endpoints.splice(index, 1)
  }
  function updateEndpoint(index: number, patch: Partial<WebhookEndpointForm>) {
    if (!canEditFields.value || busy.value) return
    const endpoint = form.webhook_endpoints[index]
    if (endpoint) Object.assign(endpoint, patch)
  }

  async function openCreated() {
    if (!canEditCreated.value || busy.value) return
    const current = snapshot()
    const target = app.value!.client_id
    handoff = { target, actor: actorKey.value, permissions: permissionKey.value }
    try {
      const result = await router.replace({
        name: 'dashboard-oauth-app-edit',
        params: { client_id: target },
      })
      if (current() && isNavigationFailure(result))
        ElMessage.warning('应用已创建，但未能打开编辑页，请从应用列表核对')
    } catch {
      if (current()) ElMessage.warning('应用已创建，但未能打开编辑页，请从应用列表核对')
    } finally {
      handoff = null
    }
  }

  async function save(resubmit: boolean) {
    if (!canEditFields.value || busy.value) return
    const detail = oauthAppValidationError(form)
    if (detail) {
      ElMessage.warning(detail)
      return
    }
    const target = clientId.value
    const review = !!target && resubmit && app.value?.status !== 'pending'
    if (target && !hasChanges.value && !review) return
    const changed = hasChanges.value
    const payload = oauthClientPayload(form)
    const current = snapshot()
    operation.value = 'save'
    let saved = false
    let created = false
    try {
      if (!target) {
        const response = await createOAuthApp(payload)
        if (!current()) return
        hydrate(response.data)
        created = true
        ElMessage.success('应用已提交审核')
      } else {
        if (changed) {
          const response = await updateOAuthApp(target, payload)
          if (!current()) return
          hydrate(response.data)
          saved = true
        }
        if (review && app.value?.status !== 'pending') {
          const response = await submitOAuthAppReview(target)
          if (!current()) return
          hydrate(response.data)
        }
        ElMessage.success(review ? '应用已重新提交审核' : '应用已保存')
      }
    } catch (error) {
      if (current())
        ElMessage.error(
          saved
            ? `应用已保存，但重新提交审核失败：${writeError(error, '提交审核失败')}`
            : writeError(error, review ? '提交审核失败' : target ? '保存应用失败' : '提交应用失败'),
        )
    } finally {
      if (current()) operation.value = ''
    }
    if (current() && created) await openCreated()
  }

  function independentCommand(permission: boolean) {
    if (
      !ready.value ||
      !allowed.value ||
      !ownedTarget.value ||
      deleted.value ||
      busy.value ||
      !permission
    )
      return false
    if (hasChanges.value) {
      ElMessage.warning('请先保存修改或取消编辑，再执行此操作')
      return false
    }
    return true
  }

  function writeError(error: unknown, fallback: string) {
    return (
      getErrorMessage(error, fallback) +
      (!getErrorStatus(error) ? '；未能确认写入结果，请核对后再重试' : '')
    )
  }

  async function rotateSecret() {
    if (!independentCommand(canUpdateApps.value) || app.value?.client_type !== 'confidential')
      return
    const current = snapshot()
    const target = clientId.value
    operation.value = 'rotate'
    let rotated = false
    try {
      const response = await rotateOAuthSecret(target)
      if (!current()) return
      hydrate(response.data)
      rotated = true
      ElMessage.success('Client Secret 已轮换')
    } catch (error) {
      if (current()) ElMessage.error(writeError(error, '轮换失败'))
    } finally {
      if (current()) operation.value = ''
    }
    if (rotated) {
      await nextTick()
      if (current()) options.onSecretRotated?.()
    }
  }

  async function deleteApp() {
    if (!independentCommand(canDeleteApps.value)) return
    const current = snapshot()
    const target = clientId.value
    const owner = Symbol('delete-app')
    operation.value = 'delete'
    confirmationOwner = owner
    let removed = false
    let writing = false
    try {
      await ElMessageBox.confirm(
        '删除后应用、Webhook endpoints 和授权都会被清除，确认删除？',
        '删除应用',
      )
      if (confirmationOwner === owner) confirmationOwner = null
      if (!current() || !canDeleteApps.value || !ownedTarget.value) return
      writing = true
      await deleteOAuthApp(target)
      if (!current()) return
      removed = true
      deleted.value = true
      dirty.reset()
      clearSecrets()
      ElMessage.success('应用已删除')
    } catch (error) {
      if (current() && error !== 'cancel' && error !== 'close')
        ElMessage.error(
          writing ? writeError(error, '删除失败') : getErrorMessage(error, '删除确认失败'),
        )
    } finally {
      if (confirmationOwner === owner) confirmationOwner = null
      if (current()) operation.value = ''
    }
    if (current() && removed) {
      try {
        const result = await backToList()
        if (current() && isNavigationFailure(result))
          ElMessage.warning('应用已删除，但未能返回列表')
      } catch {
        if (current()) ElMessage.warning('应用已删除，但未能返回列表')
      }
    }
  }

  function backToList() {
    if (!busy.value) return router.push(returnPath.value)
  }
  function cancel() {
    if (busy.value) return
    hydrating = true
    Object.assign(form, dirty.baseline.value ?? emptyOAuthAppForm())
    hydrating = false
    dirty.capture()
    clearSecrets()
    return backToList()
  }

  return {
    clientId,
    app,
    form,
    loading,
    ready,
    allowed,
    loadError,
    deleted,
    busy,
    saving,
    rotating,
    deleting,
    clientSecret,
    visibleEndpointSecrets,
    canEditFields,
    canUpdateApps,
    canDeleteApps,
    canEditCreated,
    primaryLabel,
    delegablePermissions,
    availableWebhookEvents,
    hasChanges,
    load,
    addEndpoint,
    removeEndpoint,
    updateEndpoint,
    save,
    rotateSecret,
    deleteApp,
    openCreated,
    cancel,
    backToList,
  }
}
