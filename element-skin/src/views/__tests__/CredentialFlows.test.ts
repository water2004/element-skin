import { createApp, defineComponent, h, nextTick, type ComponentPublicInstance } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, isNavigationFailure, RouterView } from 'vue-router'
import ElementPlus, { ElMessage, type FormInstance } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/stores/session'
import type { useCredentialFlow } from '@/composables/useCredentialFlow'
import LoginView from '../LoginView.vue'
import RegisterView from '../RegisterView.vue'
import ResetPassword from '../ResetPassword.vue'
import {
  credentialFields,
  credentialFailure,
  loginPayload,
  loginProvider,
  registrationPayload,
  registrationSettings,
  resetPayload,
  signedInUser,
} from './fixtures/credentialFlows'

const api = vi.hoisted(() => ({
  siteLogin: vi.fn(),
  register: vi.fn(),
  resetPassword: vi.fn(),
  sendVerificationCode: vi.fn(),
  getPublicSettings: vi.fn(),
  getMe: vi.fn(),
  getIdentityProviders: vi.fn(),
  startIdentityAuthorization: vi.fn(),
}))
const validate = vi.hoisted(() => vi.fn())
vi.mock('@/api/auth', () => api)
vi.mock('@/api/public', () => ({ getPublicSettings: api.getPublicSettings }))
vi.mock('@/api/me', () => ({ getMe: api.getMe }))
vi.mock('@/api/identity', () => ({
  getIdentityProviders: api.getIdentityProviders,
  startIdentityAuthorization: api.startIdentityAuthorization,
}))
vi.mock('@/utils/formValidation', () => ({ validateForm: validate }))

const cleanup: Array<() => void> = []
beforeEach(() => {
  vi.resetAllMocks()
  validate.mockResolvedValue(true)
  api.getPublicSettings.mockResolvedValue({ data: registrationSettings })
  api.getIdentityProviders.mockResolvedValue({ data: { items: [loginProvider] } })
  api.siteLogin.mockResolvedValue({ data: {} })
  api.getMe.mockResolvedValue({ data: signedInUser })
  api.register.mockResolvedValue({ data: { id: 'new-user' } })
  api.resetPassword.mockResolvedValue({ data: undefined })
  api.sendVerificationCode.mockResolvedValue({ data: { ttl: 60 } })
  vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessage, 'error').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessage, 'warning').mockImplementation(() => ({ close: vi.fn() }))
})
afterEach(() => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('password and provider login', () => {
  it('locks before validation and submits the captured credentials only once', async () => {
    const validation = deferred<boolean>()
    validate.mockReturnValueOnce(validation.promise)
    const page = await mountPage('login', '?redirect=%2Ftarget')
    const command = page.state.login()
    await page.state.login()
    await page.state.loginWithProvider(loginProvider.id)
    page.state.form.email = 'changed@example.com'
    expect(api.siteLogin).not.toHaveBeenCalled()
    expect(api.startIdentityAuthorization).not.toHaveBeenCalled()
    expect(unload()).toBe(true)
    expect(isNavigationFailure(await page.router.push('/other'))).toBe(true)
    validation.resolve(true)
    await command
    expect(api.siteLogin).toHaveBeenCalledExactlyOnceWith(loginPayload)
    expect(api.getMe).toHaveBeenCalledTimes(1)
    expect(page.session.user).toEqual(signedInUser)
    expect(page.router.currentRoute.value.path).toBe('/target')
    expect(unload()).toBe(false)
  })

  it('keeps confirmed login non-repeatable when the account read fails', async () => {
    api.getMe.mockRejectedValueOnce(credentialFailure)
    const page = await mountPage('login')
    await page.state.login()
    expect(page.state.form.password).toBe('')
    expect(page.state.flow.completed.value).toBe(true)
    expect(page.session.user).toBeNull()
    expect(page.session.authReady).toBe(true)
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith(
      '登录已成功，但无法读取账号信息，请刷新后确认登录状态',
    )
    await page.state.login()
    await page.state.loginWithProvider(loginProvider.id)
    expect(api.siteLogin).toHaveBeenCalledTimes(1)
    expect(api.startIdentityAuthorization).not.toHaveBeenCalled()
    expect(unload()).toBe(false)
  })

  it('keeps successful login distinct from blocked navigation', async () => {
    const page = await mountPage('login', '?redirect=%2Ftarget')
    page.router.beforeEach((to) => to.path !== '/target')
    await page.state.login()
    expect(page.router.currentRoute.value.path).toBe('/login')
    expect(page.navigation.replace).toHaveBeenCalledExactlyOnceWith('/target')
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith(
      '登录已成功，但页面跳转失败，请手动前往目标页面',
    )
    expect(page.state.flow.completed.value).toBe(true)
    await page.state.login()
    expect(api.siteLogin).toHaveBeenCalledTimes(1)
  })

  it('keeps a failed login editable and preserves the password for manual retry', async () => {
    api.siteLogin.mockRejectedValueOnce(credentialFailure)
    const page = await mountPage('login')
    await page.state.login()
    expect(page.state.form.password).toBe(credentialFields.password)
    expect(page.state.flow.blocked.value).toBe(false)
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith('登录失败: request failed')
    expect(api.getMe).not.toHaveBeenCalled()
  })

  it('makes provider preparation exclusive with password login and releases on failure', async () => {
    const pending = deferred<never>()
    api.startIdentityAuthorization.mockReturnValueOnce(pending.promise)
    const page = await mountPage('login', '?redirect=%2Ftarget')
    const command = page.state.loginWithProvider(loginProvider.id)
    await page.state.loginWithProvider(loginProvider.id)
    await page.state.login()
    expect(api.startIdentityAuthorization).toHaveBeenCalledExactlyOnceWith({
      provider_id: loginProvider.id,
      intent: 'login',
      return_to: '/target',
    })
    expect(api.siteLogin).not.toHaveBeenCalled()
    pending.reject(credentialFailure)
    await command
    expect(page.state.flow.blocked.value).toBe(false)
    expect(page.state.form.password).toBe(credentialFields.password)
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith('外部登录失败: request failed')
  })

  it.each(['generation', 'unmount'] as const)('ignores a late login after %s', async (change) => {
    const pending = deferred<{ data: object }>()
    api.siteLogin.mockReturnValueOnce(pending.promise)
    const page = await mountPage('login')
    const command = page.state.login()
    await microtasks()
    if (change === 'generation') page.session.generation++
    else page.unmount()
    pending.resolve({ data: {} })
    await command
    expect(api.getMe).not.toHaveBeenCalled()
    expect(page.state.form.password).toBe('')
    expect(ElMessage.success).not.toHaveBeenCalled()
    expect(page.navigation.push).not.toHaveBeenCalled()
    expect(page.navigation.replace).not.toHaveBeenCalled()
  })
})

describe.each(['register', 'reset-password'] as const)('%s credential lifecycle', (kind) => {
  const action = kind === 'register' ? 'register' : 'resetPassword'
  const payload = kind === 'register' ? registrationPayload : resetPayload

  it('locks code and submit before asynchronous validation and uses the exact snapshot', async () => {
    const validation = deferred<boolean>()
    validate.mockReturnValueOnce(validation.promise)
    const page = await mountPage(kind)
    const command = page.state[action]()
    await page.state[action]()
    await page.state.sendCode()
    page.state.form.email = 'changed@example.com'
    expect(api[action]).not.toHaveBeenCalled()
    expect(api.sendVerificationCode).not.toHaveBeenCalled()
    expect(unload()).toBe(true)
    validation.resolve(true)
    await command
    expect(api[action]).toHaveBeenCalledExactlyOnceWith(payload)
    expect(page.state.form.password).toBe('')
    expect(page.state.form.confirmPassword).toBe('')
    expect(page.state.form.code).toBe('')
    expect(page.state.flow.completed.value).toBe(true)
    await page.state[action]()
    expect(api[action]).toHaveBeenCalledTimes(1)
    expect(unload()).toBe(false)
  })

  it('makes code validation and sending exclusive and starts the cooldown only on success', async () => {
    const validation = deferred<boolean>()
    const page = await mountPage(kind)
    vi.spyOn(page.state.formRef, 'validateField').mockReturnValueOnce(validation.promise)
    const command = page.state.sendCode()
    await page.state.sendCode()
    await page.state[action]()
    expect(api.sendVerificationCode).not.toHaveBeenCalled()
    expect(api[action]).not.toHaveBeenCalled()
    validation.resolve(true)
    await command
    expect(api.sendVerificationCode).toHaveBeenCalledExactlyOnceWith({
      email: credentialFields.email,
      type: kind === 'register' ? 'register' : 'reset',
    })
    expect(page.state.countdown).toBe(60)
    await page.state.sendCode()
    expect(api.sendVerificationCode).toHaveBeenCalledTimes(1)
  })

  it('preserves inputs and releases the lock on a known write failure', async () => {
    api[action].mockRejectedValueOnce(credentialFailure)
    const page = await mountPage(kind)
    await page.state[action]()
    expect(page.state.form.password).toBe(credentialFields.password)
    expect(page.state.form.code).toBe(credentialFields.code)
    expect(page.state.flow.blocked.value).toBe(false)
    expect(ElMessage.success).not.toHaveBeenCalled()
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith(
      `${kind === 'register' ? '注册' : '重置'}失败: request failed`,
    )
  })

  it('does not report or retain a result after leaving the component', async () => {
    const pending = deferred<{ data: undefined }>()
    api[action].mockReturnValueOnce(pending.promise)
    const page = await mountPage(kind)
    const command = page.state[action]()
    await microtasks()
    page.unmount()
    pending.resolve({ data: undefined })
    await command
    expect(Object.values(page.state.form).every((value) => value === '')).toBe(true)
    expect(ElMessage.success).not.toHaveBeenCalled()
    expect(page.navigation.push).not.toHaveBeenCalled()
    expect(page.navigation.replace).not.toHaveBeenCalled()
  })

  it('does not submit or send code when settings cannot be read', async () => {
    api.getPublicSettings.mockRejectedValueOnce(credentialFailure)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const page = await mountPage(kind, '', false)
    expect(page.host.querySelector('form')).toBeNull()
    await page.state[action]()
    await page.state.sendCode()
    expect(api[action]).not.toHaveBeenCalled()
    expect(api.sendVerificationCode).not.toHaveBeenCalled()
    await page.state[kind === 'register' ? 'loadRegistrationSettings' : 'loadSettings']()
    await microtasks()
    expect(page.host.querySelector('form')).not.toBeNull()
  })

  it('cancels the delayed success navigation when the component is unmounted', async () => {
    const page = await mountPage(kind)
    vi.useFakeTimers()
    await page.state[action]()
    page.unmount()
    await vi.advanceTimersByTimeAsync(2000)
    expect(page.navigation.push).not.toHaveBeenCalled()
    expect(page.navigation.replace).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('credential validation boundaries', () => {
  it.each(['login', 'register', 'reset-password'] as const)(
    'unlocks %s after failed validation without sending credentials',
    async (kind) => {
      validate.mockResolvedValueOnce(false)
      const page = await mountPage(kind)
      await page.state[kind === 'reset-password' ? 'resetPassword' : kind]()
      expect(page.state.flow.blocked.value).toBe(false)
      expect(page.state.form.password).toBe(credentialFields.password)
      expect(api.siteLogin).not.toHaveBeenCalled()
      expect(api.register).not.toHaveBeenCalled()
      expect(api.resetPassword).not.toHaveBeenCalled()
      expect(unload()).toBe(false)
    },
  )
})

interface CredentialState {
  form: Record<string, string>
  formRef: FormInstance
  flow: ReturnType<typeof useCredentialFlow>
  countdown: number
  login: () => Promise<void>
  loginWithProvider: (id: string) => Promise<void>
  register: () => Promise<void>
  resetPassword: () => Promise<void>
  sendCode: () => Promise<void>
  loadRegistrationSettings: () => Promise<void>
  loadSettings: () => Promise<void>
}

async function mountPage(kind: 'login' | 'register' | 'reset-password', query = '', fill = true) {
  const view = { login: LoginView, register: RegisterView, 'reset-password': ResetPassword }[kind]
  let state!: CredentialState
  const component = defineComponent({
    setup() {
      return () =>
        h(view, {
          ref: (instance) => {
            if (instance)
              state = (instance as ComponentPublicInstance).$
                .setupState as unknown as CredentialState
          },
        })
    },
  })
  const blank = { render: () => h('div', 'Other') }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/' + kind, component },
      ...['/', '/other', '/target', '/dashboard', ...(kind !== 'login' ? ['/login'] : [])].map(
        (path) => ({ path, component: blank }),
      ),
    ],
  })
  const pinia = createPinia()
  const app = createApp({ render: () => h(RouterView) })
  app.use(pinia).use(router).use(ElementPlus)
  const session = useSessionStore(pinia)
  session.authReady = true
  await router.push('/' + kind + query)
  const navigation = { push: vi.spyOn(router, 'push'), replace: vi.spyOn(router, 'replace') }
  const host = document.createElement('div')
  document.body.append(host)
  app.mount(host)
  let mounted = true
  const unmount = () => {
    if (mounted) {
      mounted = false
      app.unmount()
      host.remove()
    }
  }
  cleanup.push(unmount)
  await microtasks()
  if (fill) {
    // Login has only email/password; do not add unrelated fields to its submitted model.
    for (const key of Object.keys(state.form))
      state.form[key] = credentialFields[key as keyof typeof credentialFields] ?? ''
    vi.spyOn(state.formRef, 'validateField').mockResolvedValue(true)
  }
  await microtasks()
  return { state, router, session, host, unmount, navigation }
}

async function microtasks() {
  for (let index = 0; index < 6; index++) {
    await Promise.resolve()
    await nextTick()
  }
}

function unload() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}
