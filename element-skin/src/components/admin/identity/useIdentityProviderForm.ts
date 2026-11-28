import { computed, nextTick, onScopeDispose, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { isNavigationFailure, useRoute, useRouter } from 'vue-router'
import {
  createIdentityProvider,
  getAdminIdentityProvider,
  updateIdentityProvider,
} from '@/api/admin/identity-providers'
import { getIdentityProviders } from '@/api/identity'
import type { AdminIdentityProvider } from '@/api/types'
import { useDirtySnapshot } from '@/composables/useDirtySnapshot'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { canAccessAdminPath } from '@/permissions/adminPages'
import { firstAccessibleSitePath } from '@/permissions/sitePages'
import { useSessionStore } from '@/stores/session'
import { getErrorMessage } from '@/utils/error'
import {
  applyIdentityProviderAdapterDefaults,
  emptyIdentityProviderForm,
  identityProviderPayload,
  identityProviderValidationError,
} from './identityProviderFormState'

export function useIdentityProviderForm() {
  const route = useRoute()
  const router = useRouter()
  const session = useSessionStore()
  const providerId = computed(() => String(route.params.provider_id || ''))
  const permissions = computed(() => session.user?.permissions ?? [])
  const actorKey = computed(() =>
    session.user ? `${session.generation}:${session.user.id}` : null,
  )
  const canRead = computed(() => permissions.value.includes('identity_provider.read.any'))
  const allowed = computed(() =>
    canAccessAdminPath(
      providerId.value
        ? `/admin/identity-providers/${providerId.value}/edit`
        : '/admin/identity-providers/new',
      permissions.value,
    ),
  )
  const returnPath = computed(() =>
    canRead.value
      ? '/admin/identity-providers'
      : (firstAccessibleSitePath(permissions.value) ?? '/'),
  )
  const loading = ref(false)
  const ready = ref(false)
  const saving = ref(false)
  const loadError = ref('')
  const redirectUri = ref('')
  const createdProviderId = ref('')
  const form = reactive(emptyIdentityProviderForm())
  const dirty = useDirtySnapshot(computed(() => ({ ...form })))
  const hasChanges = computed(() => ready.value && dirty.hasChanges.value)
  const canEditCreated = computed(
    () =>
      !!createdProviderId.value &&
      canAccessAdminPath(
        `/admin/identity-providers/${createdProviderId.value}/edit`,
        permissions.value,
      ),
  )
  let revision = 0
  let disposed = false

  useUnsavedChangesGuard({ context: actorKey, dirty: hasChanges, busy: saving })

  function snapshot() {
    const currentRevision = revision
    const actor = actorKey.value
    const target = providerId.value
    return () =>
      !disposed &&
      revision === currentRevision &&
      actorKey.value === actor &&
      !!actor &&
      providerId.value === target &&
      allowed.value
  }

  function applyProvider(provider: AdminIdentityProvider) {
    Object.assign(form, {
      name: provider.name,
      issuer_url: provider.issuer_url,
      client_id: provider.client_id,
      client_secret: '',
      scopes: provider.scopes.join(' '),
      adapter: provider.adapter,
      icon_url: provider.icon_url,
      enabled: provider.enabled,
      login_enabled: provider.login_enabled,
      link_enabled: provider.link_enabled,
      display_order: provider.display_order,
    })
    dirty.capture()
  }

  function reset() {
    revision++
    ready.value = false
    loading.value = false
    saving.value = false
    loadError.value = ''
    redirectUri.value = ''
    createdProviderId.value = ''
    Object.assign(form, emptyIdentityProviderForm())
    dirty.reset()
  }

  async function load() {
    if (loading.value || ready.value || !actorKey.value || !allowed.value) return
    revision++
    const current = snapshot()
    const target = providerId.value
    loading.value = true
    loadError.value = ''
    try {
      // Coalesce synchronous session changes before issuing a new read.
      await nextTick()
      if (!current()) return
      const publicProviders = await getIdentityProviders()
      if (!current()) return
      redirectUri.value = publicProviders.data.redirect_uri
      if (target) {
        const response = await getAdminIdentityProvider(target)
        if (!current()) return
        applyProvider(response.data)
      } else {
        dirty.capture()
      }
      ready.value = true
    } catch (error) {
      if (current()) loadError.value = getErrorMessage(error, '加载提供方配置失败')
    } finally {
      if (current()) loading.value = false
    }
  }

  watch(
    [providerId, actorKey, allowed],
    () => {
      reset()
      void load()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    reset()
  })

  function applyAdapterDefaults() {
    if (ready.value && !saving.value && allowed.value) {
      applyIdentityProviderAdapterDefaults(form)
    }
  }

  async function openCreated() {
    if (!canEditCreated.value || saving.value) return
    const current = snapshot()
    const target = createdProviderId.value
    try {
      const result = await router.replace({
        name: 'admin-identity-provider-edit',
        params: { provider_id: target },
      })
      if (current() && isNavigationFailure(result)) {
        ElMessage.warning('提供方已添加，但未能打开编辑页，请从列表核对')
      }
    } catch {
      if (current()) ElMessage.warning('提供方已添加，但未能打开编辑页，请从列表核对')
    }
  }

  async function saveProvider() {
    if (!ready.value || saving.value || !allowed.value || createdProviderId.value) return
    const detail = identityProviderValidationError(form, !providerId.value)
    if (detail) {
      ElMessage.warning(detail)
      return
    }
    if (!hasChanges.value) return
    const current = snapshot()
    const target = providerId.value
    const payload = identityProviderPayload(form)
    saving.value = true
    try {
      const response = target
        ? await updateIdentityProvider(target, payload)
        : await createIdentityProvider(payload)
      if (!current()) return
      applyProvider(response.data)
      if (!target) createdProviderId.value = response.data.id
      ElMessage.success(target ? '提供方已更新' : '提供方已添加')
    } catch (error) {
      if (current()) {
        ElMessage.error(getErrorMessage(error, target ? '更新提供方失败' : '添加提供方失败'))
      }
    } finally {
      if (current()) saving.value = false
    }
    // Acknowledged creation is never offered again if the route handoff is blocked.
    if (current() && !target && createdProviderId.value) await openCreated()
  }

  function backToList() {
    if (!saving.value) return router.push(returnPath.value)
  }

  function cancel() {
    if (saving.value) return
    Object.assign(form, dirty.baseline.value ?? emptyIdentityProviderForm())
    form.client_secret = ''
    dirty.capture()
    return backToList()
  }

  return {
    providerId,
    canRead,
    allowed,
    loading,
    ready,
    saving,
    loadError,
    redirectUri,
    createdProviderId,
    canEditCreated,
    form,
    hasChanges,
    load,
    applyAdapterDefaults,
    saveProvider,
    openCreated,
    backToList,
    cancel,
  }
}
