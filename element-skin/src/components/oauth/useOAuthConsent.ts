import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { onBeforeRouteUpdate, useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  approveOAuthAuthorization,
  decideDeviceAuthorization,
  getDeviceAuthorization,
  getOAuthAuthorizationDetails,
  type DeviceAuthorizationDetails,
  type OAuthAuthorizationDetails,
  type OAuthAuthorizationRequest,
} from '@/api/oauth'
import { useSessionStore } from '@/stores/session'
import { canAccessSitePath } from '@/permissions/sitePages'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { getErrorMessage, getErrorStatus, isApiError } from '@/utils/error'

function useConsentContext<T>(requestKey: Readonly<Ref<string>>, path: string) {
  const session = useSessionStore()
  const actorKey = computed(() =>
    JSON.stringify([
      session.generation,
      session.user?.id,
      [...(session.user?.permissions ?? [])].sort(),
    ]),
  )
  const allowed = computed(
    () => !!session.user && canAccessSitePath(path, session.user.permissions ?? []),
  )
  const sessionPending = computed(() => !session.authReady && !session.user)
  const context = computed(() => JSON.stringify([actorKey.value, requestKey.value]))
  const details = shallowRef<T | null>(null)
  const operation = ref<'' | 'read' | 'approve' | 'deny'>('')
  const loading = computed(() => sessionPending.value || operation.value === 'read')
  const deciding = computed(() => operation.value === 'approve' || operation.value === 'deny')
  const busy = computed(() => operation.value !== '')
  const message = ref('')
  const messageType = ref<'success' | 'warning' | 'info' | 'error'>('info')
  const handoff = ref(false)
  const completed = ref(false)
  const protectedPage = computed(() => deciding.value && !handoff.value)
  let revision = 0
  let disposed = false

  useUnsavedChangesGuard({ dirty: ref(false), busy: protectedPage })
  onBeforeRouteUpdate(() => {
    if (!protectedPage.value || operation.value === 'read') return true
    ElMessage.warning('授权操作正在进行，请完成后再切换请求')
    return false
  })
  watch(
    [context, sessionPending],
    () => {
      revision++
      details.value = null
      operation.value = ''
      handoff.value = false
      completed.value = false
      message.value = sessionPending.value || allowed.value ? '' : '当前账号无权处理此授权请求'
      messageType.value = 'error'
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    revision++
    details.value = null
    message.value = ''
    operation.value = ''
  })

  function start(next: Exclude<typeof operation.value, ''>) {
    if (disposed || !allowed.value || busy.value || completed.value) return null
    const version = ++revision
    const scope = context.value
    operation.value = next
    message.value = ''
    return () => !disposed && revision === version && context.value === scope && allowed.value
  }

  function finish(current: () => boolean) {
    if (current() && !handoff.value) operation.value = ''
  }

  function fail(error: unknown, fallback: string, writing = false) {
    messageType.value = 'error'
    message.value =
      (isApiError(error, 'permission', 'check', 'denied')
        ? '你无权授权此应用'
        : getErrorMessage(error, fallback)) +
      (writing && !getErrorStatus(error) ? '；未能确认写入结果，请核对后再重试' : '')
  }

  return {
    actorKey,
    allowed,
    context,
    details,
    loading,
    deciding,
    busy,
    completed,
    handoff,
    message,
    messageType,
    start,
    finish,
    fail,
  }
}

function queryString(value: unknown) {
  if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : ''
  return typeof value === 'string' ? value : ''
}

export function useAuthorizationConsent(
  navigate: (url: string) => void = (url) => window.location.assign(url),
) {
  const route = useRoute()
  const request = computed<OAuthAuthorizationRequest>(() => ({
    response_type: queryString(route.query.response_type),
    client_id: queryString(route.query.client_id),
    redirect_uri: queryString(route.query.redirect_uri),
    scope: queryString(route.query.scope),
    state: queryString(route.query.state) || undefined,
    nonce: queryString(route.query.nonce) || undefined,
    code_challenge: queryString(route.query.code_challenge),
    code_challenge_method: queryString(route.query.code_challenge_method),
  }))
  const flow = useConsentContext<OAuthAuthorizationDetails>(
    computed(() => JSON.stringify(request.value)),
    '/oauth/authorize',
  )
  const canDecide = computed(
    () => !!flow.details.value && !flow.busy.value && !flow.completed.value,
  )

  async function loadDetails() {
    const current = flow.start('read')
    if (!current) return
    const payload = { ...request.value }
    flow.details.value = null
    try {
      const response = await getOAuthAuthorizationDetails(payload)
      if (!current()) return
      if (response.data.client.client_id !== payload.client_id)
        throw new Error('授权应用与当前请求不一致，请重新发起授权')
      flow.details.value = response.data
    } catch (error) {
      if (current()) flow.fail(error, '授权请求无效或已过期')
    } finally {
      flow.finish(current)
    }
  }

  async function approve() {
    if (!canDecide.value) return
    const current = flow.start('approve')
    if (!current) return
    const payload = { ...request.value }
    let approved = false
    try {
      const response = await approveOAuthAuthorization(payload)
      if (!current()) return
      approved = true
      flow.completed.value = true
      flow.messageType.value = 'success'
      flow.message.value = '授权已完成，正在返回应用'
      flow.handoff.value = true
      navigate(response.data.redirect_url)
    } catch (error) {
      if (!current()) return
      flow.handoff.value = false
      if (approved) {
        flow.messageType.value = 'error'
        flow.message.value = '授权已完成，但返回应用失败，请从应用重新发起请求'
      } else flow.fail(error, '提交授权失败', true)
    } finally {
      flow.finish(current)
    }
  }

  function deny() {
    if (!canDecide.value) return
    const details = flow.details.value!
    const current = flow.start('deny')
    if (!current) return
    try {
      const url = new URL(details.redirect_uri)
      url.searchParams.set('error', 'access_denied')
      if (details.state) url.searchParams.set('state', details.state)
      flow.handoff.value = true
      navigate(url.toString())
    } catch (error) {
      if (!current()) return
      flow.handoff.value = false
      flow.fail(error, '返回应用失败')
    } finally {
      flow.finish(current)
    }
  }

  watch([flow.context, flow.allowed], () => void loadDetails(), { immediate: true })
  return { ...flow, request, canDecide, loadDetails, approve, deny }
}

export function useDeviceConsent() {
  const route = useRoute()
  const userCode = ref('')
  const normalizedUserCode = computed(() => userCode.value.trim().toUpperCase())
  const routeCode = computed(() => queryString(route.query.user_code))
  const flow = useConsentContext<DeviceAuthorizationDetails>(normalizedUserCode, '/oauth/device')
  const canDecide = computed(
    () =>
      !!flow.details.value &&
      flow.details.value.status === 'pending' &&
      !flow.busy.value &&
      !flow.completed.value,
  )

  async function loadDetails() {
    if (!normalizedUserCode.value) {
      if (!flow.busy.value) ElMessage.warning('请输入用户代码')
      return
    }
    const current = flow.start('read')
    if (!current) return
    const code = normalizedUserCode.value
    flow.details.value = null
    try {
      const response = await getDeviceAuthorization(code)
      if (current()) flow.details.value = response.data
    } catch (error) {
      if (current()) flow.fail(error, '设备授权不存在或已过期')
    } finally {
      flow.finish(current)
    }
  }

  async function decide(approve: boolean) {
    if (!canDecide.value) return
    if (flow.details.value!.expires_at <= Date.now()) {
      flow.details.value = null
      flow.messageType.value = 'error'
      flow.message.value = '设备授权已过期，请从设备重新发起授权'
      return
    }
    const current = flow.start(approve ? 'approve' : 'deny')
    if (!current) return
    const code = normalizedUserCode.value
    try {
      await decideDeviceAuthorization(code, approve)
      if (!current()) return
      flow.completed.value = true
      flow.messageType.value = approve ? 'success' : 'warning'
      flow.message.value = approve ? '已批准授权，可返回设备继续登录' : '已拒绝授权'
      flow.details.value = null
    } catch (error) {
      if (current()) flow.fail(error, '提交授权结果失败', true)
    } finally {
      flow.finish(current)
    }
  }

  watch(
    [flow.actorKey, routeCode],
    () => {
      userCode.value = routeCode.value
      if (normalizedUserCode.value) void loadDetails()
    },
    { immediate: true },
  )
  return { ...flow, userCode, normalizedUserCode, canDecide, loadDetails, decide }
}
