import { createApp, defineComponent, h, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, isNavigationFailure, RouterView } from 'vue-router'
import ElementPlus, { ElMessage } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { User } from '@/api/types'
import type { DeviceAuthorizationDetails, OAuthAuthorizationDetails } from '@/api/oauth'
import { useSessionStore } from '@/stores/session'
import { useAuthorizationConsent, useDeviceConsent } from '../useOAuthConsent'
import OAuthDeviceView from '@/views/OAuthDeviceView.vue'
import {
  approval,
  authorizationDetails,
  authorizationPath,
  authorizationRequest,
  consentPermissions,
  deniedURL,
  deviceDetails,
  knownFailure,
  nextUserCode,
  userCode,
} from './fixtures/consentRequests'

const api = vi.hoisted(() => ({
  getOAuthAuthorizationDetails: vi.fn(),
  approveOAuthAuthorization: vi.fn(),
  getDeviceAuthorization: vi.fn(),
  decideDeviceAuthorization: vi.fn(),
}))
vi.mock('@/api/oauth', () => api)

const cleanup: Array<() => void> = []
beforeEach(() => {
  vi.resetAllMocks()
  api.getOAuthAuthorizationDetails.mockResolvedValue({ data: authorizationDetails })
  api.approveOAuthAuthorization.mockResolvedValue({ data: approval })
  api.getDeviceAuthorization.mockResolvedValue({ data: deviceDetails })
  api.decideDeviceAuthorization.mockResolvedValue({ data: undefined })
  vi.spyOn(ElMessage, 'warning').mockImplementation(() => ({ close: vi.fn() }))
})
afterEach(() => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  vi.restoreAllMocks()
})

describe('authorization request lifecycle', () => {
  it('reads the exact request without granting anything', async () => {
    const page = await mountAuthorization()
    expect(api.getOAuthAuthorizationDetails).toHaveBeenCalledExactlyOnceWith(authorizationRequest)
    expect(page.flow.details.value).toEqual(authorizationDetails)
    expect(page.flow.canDecide.value).toBe(true)
    expect(api.approveOAuthAuthorization).not.toHaveBeenCalled()
    expect(page.navigate).not.toHaveBeenCalled()
    expect(unload()).toBe(false)
  })

  it('discards the previous query read and cannot confirm while reading', async () => {
    const old = deferred<{ data: OAuthAuthorizationDetails }>()
    api.getOAuthAuthorizationDetails.mockReturnValueOnce(old.promise)
    const page = await mountAuthorization()
    await page.flow.approve()
    page.flow.deny()
    expect(api.approveOAuthAuthorization).not.toHaveBeenCalled()
    expect(page.navigate).not.toHaveBeenCalled()
    expect(unload()).toBe(false)
    await page.router.push({ query: { ...authorizationRequest, state: 'next-state' } })
    await flushUI()
    expect(api.getOAuthAuthorizationDetails).toHaveBeenNthCalledWith(2, {
      ...authorizationRequest,
      state: 'next-state',
    })
    old.resolve({ data: { ...authorizationDetails, state: 'stale-state' } })
    await flushUI()
    expect(page.flow.details.value).toEqual(authorizationDetails)
    expect(page.flow.loading.value).toBe(false)
  })

  it('locks refresh, both decisions and navigation until the approved handoff', async () => {
    const pending = deferred<{ data: typeof approval }>()
    api.approveOAuthAuthorization.mockReturnValueOnce(pending.promise)
    const page = await mountAuthorization()
    const command = page.flow.approve()
    await page.flow.approve()
    page.flow.deny()
    await page.flow.loadDetails()
    expect(api.approveOAuthAuthorization).toHaveBeenCalledExactlyOnceWith(authorizationRequest)
    expect(api.getOAuthAuthorizationDetails).toHaveBeenCalledTimes(1)
    expect(page.navigate).not.toHaveBeenCalled()
    expect(unload()).toBe(true)
    const rejected = await page.router.push({ query: { ...authorizationRequest, state: 'other' } })
    expect(isNavigationFailure(rejected)).toBe(true)
    expect(page.router.currentRoute.value.fullPath).toBe(authorizationPath)
    pending.resolve({ data: approval })
    await command
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(approval.redirect_url)
    expect(page.flow.completed.value).toBe(true)
    expect(unload()).toBe(false)
    await page.flow.approve()
    expect(api.approveOAuthAuthorization).toHaveBeenCalledTimes(1)
  })

  it('returns denial only to the verified callback with the original state', async () => {
    const page = await mountAuthorization()
    page.flow.deny()
    page.flow.deny()
    await page.flow.approve()
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(deniedURL)
    expect(api.approveOAuthAuthorization).not.toHaveBeenCalled()
    expect(unload()).toBe(false)
  })

  it('keeps a failed approval retryable without changing the confirmed details', async () => {
    api.approveOAuthAuthorization.mockRejectedValueOnce(knownFailure)
    const page = await mountAuthorization()
    await page.flow.approve()
    expect(page.flow.message.value).toBe('test failure')
    expect(page.flow.details.value).toEqual(authorizationDetails)
    expect(page.flow.canDecide.value).toBe(true)
    expect(unload()).toBe(false)
    await page.flow.approve()
    expect(api.approveOAuthAuthorization).toHaveBeenCalledTimes(2)
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(approval.redirect_url)
  })

  it('does not repeat a successful approval if external navigation throws', async () => {
    const page = await mountAuthorization()
    page.navigate.mockImplementationOnce(() => {
      throw new Error('navigation failed')
    })
    await page.flow.approve()
    expect(page.flow.message.value).toBe('授权已完成，但返回应用失败，请从应用重新发起请求')
    expect(page.flow.completed.value).toBe(true)
    expect(page.flow.canDecide.value).toBe(false)
    expect(unload()).toBe(false)
    await page.flow.approve()
    page.flow.deny()
    expect(api.approveOAuthAuthorization).toHaveBeenCalledTimes(1)
    expect(page.navigate).toHaveBeenCalledTimes(1)
  })

  it.each(['account', 'generation', 'permission', 'unmount'] as const)(
    'ignores a decision response after %s changes',
    async (change) => {
      const pending = deferred<{ data: typeof approval }>()
      api.approveOAuthAuthorization.mockReturnValueOnce(pending.promise)
      const page = await mountAuthorization()
      const command = page.flow.approve()
      if (change === 'account') page.session.user = actor('other-user')
      if (change === 'generation') page.session.generation++
      if (change === 'permission') page.session.user!.permissions = []
      if (change === 'unmount') page.unmount()
      await flushUI()
      pending.resolve({ data: approval })
      await command
      expect(page.navigate).not.toHaveBeenCalled()
      expect(page.flow.completed.value).toBe(false)
      expect(page.flow.deciding.value).toBe(false)
      expect(unload()).toBe(false)
    },
  )

  it('does not display details for a different application', async () => {
    api.getOAuthAuthorizationDetails.mockResolvedValueOnce({
      data: {
        ...authorizationDetails,
        client: { ...authorizationDetails.client, client_id: 'other' },
      },
    })
    const page = await mountAuthorization()
    expect(page.flow.details.value).toBeNull()
    expect(page.flow.message.value).toBe('授权应用与当前请求不一致，请重新发起授权')
    await page.flow.approve()
    expect(api.approveOAuthAuthorization).not.toHaveBeenCalled()
    await page.flow.loadDetails()
    expect(page.flow.details.value).toEqual(authorizationDetails)
  })
})

describe('device consent lifecycle', () => {
  it('clears the old details as soon as the code changes and submits only the newly loaded code', async () => {
    const page = await mountDevice()
    expect(api.getDeviceAuthorization).toHaveBeenCalledExactlyOnceWith(userCode)
    page.flow.userCode.value = ' efgh-5678 '
    expect(page.flow.details.value).toBeNull()
    await page.flow.decide(true)
    expect(api.decideDeviceAuthorization).not.toHaveBeenCalled()
    await page.flow.loadDetails()
    expect(api.getDeviceAuthorization).toHaveBeenNthCalledWith(2, nextUserCode)
    await page.flow.decide(true)
    expect(api.decideDeviceAuthorization).toHaveBeenCalledExactlyOnceWith(nextUserCode, true)
    expect(page.flow.message.value).toBe('已批准授权，可返回设备继续登录')
    expect(page.flow.details.value).toBeNull()
  })

  it('drops an old code response without unlocking a new read', async () => {
    const old = deferred<{ data: DeviceAuthorizationDetails }>()
    const fresh = deferred<{ data: DeviceAuthorizationDetails }>()
    api.getDeviceAuthorization.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    const page = await mountDevice()
    page.flow.userCode.value = nextUserCode
    const reading = page.flow.loadDetails()
    old.resolve({ data: deviceDetails })
    await flushUI()
    expect(page.flow.details.value).toBeNull()
    expect(page.flow.loading.value).toBe(true)
    fresh.resolve({ data: deviceDetails })
    await reading
    expect(page.flow.details.value).toEqual(deviceDetails)
    expect(page.flow.loading.value).toBe(false)
  })

  it('locks decisions, read and departure and makes a terminal result non-repeatable', async () => {
    const pending = deferred<{ data: undefined }>()
    api.decideDeviceAuthorization.mockReturnValueOnce(pending.promise)
    const page = await mountDevice()
    const command = page.flow.decide(false)
    await page.flow.decide(true)
    await page.flow.decide(false)
    await page.flow.loadDetails()
    expect(api.decideDeviceAuthorization).toHaveBeenCalledExactlyOnceWith(userCode, false)
    expect(api.getDeviceAuthorization).toHaveBeenCalledTimes(1)
    expect(unload()).toBe(true)
    expect(isNavigationFailure(await page.router.push('/other'))).toBe(true)
    pending.resolve({ data: undefined })
    await command
    expect(page.flow.message.value).toBe('已拒绝授权')
    expect(page.flow.messageType.value).toBe('warning')
    expect(unload()).toBe(false)
    await page.flow.decide(true)
    expect(api.decideDeviceAuthorization).toHaveBeenCalledTimes(1)
  })

  it.each(['approved', 'denied', 'expired'])(
    'does not offer a new decision for status %s',
    async (status) => {
      api.getDeviceAuthorization.mockResolvedValueOnce({ data: { ...deviceDetails, status } })
      const page = await mountDevice()
      expect(page.flow.canDecide.value).toBe(false)
      await page.flow.decide(true)
      await page.flow.decide(false)
      expect(api.decideDeviceAuthorization).not.toHaveBeenCalled()
    },
  )

  it('rechecks expiry immediately before writing', async () => {
    api.getDeviceAuthorization.mockResolvedValueOnce({ data: { ...deviceDetails, expires_at: 1 } })
    const page = await mountDevice()
    await page.flow.decide(true)
    expect(api.decideDeviceAuthorization).not.toHaveBeenCalled()
    expect(page.flow.details.value).toBeNull()
    expect(page.flow.message.value).toBe('设备授权已过期，请从设备重新发起授权')
  })

  it('preserves the current request after an unknown write failure with an honest message', async () => {
    api.decideDeviceAuthorization.mockRejectedValueOnce(new Error('offline'))
    const page = await mountDevice()
    await page.flow.decide(true)
    expect(page.flow.message.value).toBe('offline；未能确认写入结果，请核对后再重试')
    expect(page.flow.details.value).toEqual(deviceDetails)
    expect(page.flow.canDecide.value).toBe(true)
    expect(api.decideDeviceAuthorization).toHaveBeenCalledTimes(1)
  })

  it('disables the real input and conflicting controls while deciding', async () => {
    const pending = deferred<{ data: undefined }>()
    api.decideDeviceAuthorization.mockReturnValueOnce(pending.promise)
    const page = await mountFlow(
      'device',
      () => null,
      `/oauth/device?user_code=${userCode}`,
      OAuthDeviceView,
    )
    const approve = [...page.host.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('批准'),
    )!
    approve.click()
    await nextTick()
    expect(page.host.querySelector('input')?.disabled).toBe(true)
    const buttons = [...page.host.querySelectorAll('button')]
    expect(
      buttons
        .filter((button) =>
          ['查询', '拒绝', '批准'].some((text) => button.textContent?.includes(text)),
        )
        .every((button) => button.disabled),
    ).toBe(true)
    pending.resolve({ data: undefined })
    await flushUI()
    expect(page.host.textContent).toContain('已批准授权，可返回设备继续登录')
    expect(page.host.querySelector('input')?.disabled).toBe(false)
  })
})

function actor(id = 'user-1') {
  return { id, permissions: [...consentPermissions] } as unknown as User
}

async function mountAuthorization() {
  const navigate = vi.fn()
  return {
    ...(await mountFlow('authorize', () => useAuthorizationConsent(navigate), authorizationPath)),
    navigate,
  }
}

function mountDevice() {
  return mountFlow('device', useDeviceConsent, `/oauth/device?user_code=${userCode}`)
}

async function mountFlow<T>(
  kind: 'authorize' | 'device',
  setup: () => T,
  path: string,
  view?: typeof OAuthDeviceView,
) {
  let flow!: T
  const component =
    view ??
    defineComponent({
      setup() {
        flow = setup()
        return () => h('div')
      },
    })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/oauth/' + kind, component },
      { path: '/other', component: { render: () => h('div', 'Other') } },
    ],
  })
  const app = createApp({ render: () => h(RouterView) })
  const pinia = createPinia()
  app.use(pinia).use(router).use(ElementPlus)
  const session = useSessionStore(pinia)
  session.user = actor()
  session.authReady = true
  await router.push(path)
  const host = document.createElement('div')
  document.body.append(host)
  app.mount(host)
  let mounted = true
  const unmount = () => {
    if (!mounted) return
    mounted = false
    app.unmount()
    host.remove()
  }
  cleanup.push(unmount)
  await flushUI()
  return { flow, router, session, host, unmount }
}

async function flushUI() {
  await Promise.resolve()
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
}

function unload() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
