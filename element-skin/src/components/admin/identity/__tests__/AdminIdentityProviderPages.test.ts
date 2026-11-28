import { createApp, h, nextTick } from 'vue'
import ElementPlus, { ElMessage } from 'element-plus'
import { createMemoryHistory, createRouter, RouterView, type RouteRecordRaw } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { User } from '@/api/types'
import { editorPermissions, provider, redirectUri } from './fixtures/identityProvider'
import { createPinia } from 'pinia'
import { useSessionStore } from '@/stores/session'
import AdminIdentityProviderForm from '../AdminIdentityProviderForm.vue'
import AdminIdentityProviders from '../AdminIdentityProviders.vue'

const adminApiMocks = vi.hoisted(() => ({
  createIdentityProvider: vi.fn(),
  deleteIdentityProvider: vi.fn(),
  getAdminIdentityProvider: vi.fn(),
  getAdminIdentityProviders: vi.fn(),
  updateIdentityProvider: vi.fn(),
}))
const identityApiMocks = vi.hoisted(() => ({
  getIdentityProviders: vi.fn(),
}))
const oauthApiMocks = vi.hoisted(() => ({
  getOpenIDConfiguration: vi.fn(),
}))

vi.mock('@/api/admin/identity-providers', () => adminApiMocks)
vi.mock('@/api/identity', () => identityApiMocks)
vi.mock('@/api/oauth', () => oauthApiMocks)

const cleanup: Array<() => void> = []
afterEach(() =>
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose()),
)

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }))
  adminApiMocks.getAdminIdentityProviders.mockResolvedValue({
    data: { items: [provider], redirect_uri: redirectUri },
  })
  adminApiMocks.getAdminIdentityProvider.mockResolvedValue({ data: provider })
  identityApiMocks.getIdentityProviders.mockResolvedValue({
    data: { items: [], redirect_uri: redirectUri },
  })
  oauthApiMocks.getOpenIDConfiguration.mockResolvedValue({
    data: {
      issuer: 'https://skin.example/api',
      authorization_endpoint: 'https://skin.example/oauth/authorize',
      token_endpoint: 'https://skin.example/api/oauth/token',
      userinfo_endpoint: 'https://skin.example/api/oauth/userinfo',
      jwks_uri: 'https://skin.example/api/oauth/jwks',
      revocation_endpoint: 'https://skin.example/api/oauth/revoke',
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      subject_types_supported: ['pairwise'],
      scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
    },
  })
})

describe('OIDC identity provider pages', () => {
  it('shows site OIDC information above the external provider list', async () => {
    const mounted = await mountPage('/admin/identity-providers', providerRoutes(), [
      'identity_provider.read.any',
    ])
    await flushUI()

    expect(mounted.root.textContent).toContain('OIDC 身份提供方')
    expect(mounted.root.textContent).toContain('本站 OIDC 信息')
    expect(mounted.root.textContent).toContain(
      'https://skin.example/api/.well-known/openid-configuration',
    )
    expect(mounted.root.textContent).toContain('https://skin.example/oauth/authorize')
    expect(mounted.root.textContent).not.toContain('本站作为 OIDC Provider')
    expect(mounted.root.textContent).not.toContain('本站作为 OIDC Client')
    expect(mounted.root.textContent).not.toContain(redirectUri)
    expect(mounted.root.textContent).not.toContain('请在身份提供方添加 Redirect URI')
    expect(mounted.root.textContent).not.toContain('Microsoft 也是普通 OIDC 身份提供方')
    expect(oauthApiMocks.getOpenIDConfiguration).toHaveBeenCalledTimes(1)
    mounted.unmount()
  })

  it('copies every displayed site endpoint and the callback in the form information alert', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    cleanup.push(() => {
      if (original) Object.defineProperty(navigator, 'clipboard', original)
      else Reflect.deleteProperty(navigator, 'clipboard')
    })
    const list = await mountPage('/admin/identity-providers', providerRoutes(), [
      'identity_provider.read.any',
    ])
    await flushUI()
    const links = [
      ...list.root.querySelectorAll<HTMLButtonElement>('button[aria-label^="复制完整"]'),
    ]
    expect(links).toHaveLength(6)
    for (const link of links) link.click()
    expect(writeText.mock.calls.flat()).toEqual([
      'https://skin.example/api/.well-known/openid-configuration',
      'https://skin.example/api',
      'https://skin.example/oauth/authorize',
      'https://skin.example/api/oauth/token',
      'https://skin.example/api/oauth/userinfo',
      'https://skin.example/api/oauth/jwks',
    ])
    list.unmount()
    const form = await mountPage('/admin/identity-providers/new', providerRoutes(), [
      'identity_provider.create.any',
    ])
    await flushUI()
    const alert = form.root.querySelector<HTMLElement>('.el-alert--info')!
    expect(alert.querySelector('.el-alert__icon')).not.toBeNull()
    alert.querySelector<HTMLButtonElement>('button[aria-label="复制完整Redirect URI"]')!.click()
    await flushUI()
    expect(writeText).toHaveBeenNthCalledWith(7, redirectUri)
    expect(ElMessage.success).toHaveBeenLastCalledWith('已复制')
  })

  it('navigates from the provider list to standalone create and edit routes', async () => {
    const createPage = await mountPage('/admin/identity-providers', providerRoutes(), [
      'identity_provider.read.any',
      'identity_provider.create.any',
      'identity_provider.update.any',
    ])
    await flushUI()

    findButton(createPage.root, '添加提供方').click()
    await flushUI()
    expect(createPage.router.currentRoute.value.name).toBe('admin-identity-provider-create')
    createPage.unmount()

    const editPage = await mountPage('/admin/identity-providers', providerRoutes(), [
      'identity_provider.read.any',
      'identity_provider.update.any',
    ])
    await flushUI()
    findButton(editPage.root, '编辑').click()
    await flushUI()
    expect(editPage.router.currentRoute.value.name).toBe('admin-identity-provider-edit')
    expect(editPage.router.currentRoute.value.params.provider_id).toBe(provider.id)
    expect(adminApiMocks.getAdminIdentityProvider).toHaveBeenCalledTimes(1)
    expect(adminApiMocks.getAdminIdentityProvider).toHaveBeenCalledWith(provider.id)
    editPage.unmount()
  })

  it('creates a provider with the exact standalone form payload', async () => {
    adminApiMocks.createIdentityProvider.mockResolvedValue({ data: provider })
    const mounted = await mountPage('/admin/identity-providers/new', providerRoutes(), [
      'identity_provider.create.any',
    ])
    await flushUI()

    expect(mounted.root.textContent).toContain('请在身份提供方添加 Redirect URI')
    expect(mounted.root.textContent).toContain(redirectUri)
    setInputValue(inputForLabel(mounted.root, '显示名称'), ' Generic Provider ')
    setInputValue(inputForLabel(mounted.root, 'Issuer URL'), ' https://issuer.example ')
    setInputValue(inputForLabel(mounted.root, 'Client ID'), ' client-id ')
    setInputValue(inputForLabel(mounted.root, 'Client Secret'), 'client-secret')
    await nextTick()
    findButton(mounted.root, '添加提供方').click()
    await flushUI()

    expect(adminApiMocks.createIdentityProvider).toHaveBeenCalledTimes(1)
    expect(adminApiMocks.createIdentityProvider).toHaveBeenCalledWith({
      name: 'Generic Provider',
      issuer_url: 'https://issuer.example',
      client_id: 'client-id',
      client_secret: 'client-secret',
      scopes: ['openid', 'profile', 'email'],
      adapter: 'generic_oidc',
      icon_url: '',
      enabled: true,
      login_enabled: true,
      link_enabled: true,
      display_order: 0,
    })
    expect(mounted.router.currentRoute.value.name).toBe('admin-identity-provider-create')
    expect(mounted.root.textContent).toContain('提供方已添加')
    expect(mounted.root.querySelector('form')).toBeNull()
    expect(adminApiMocks.getAdminIdentityProvider).not.toHaveBeenCalled()
    mounted.unmount()
  })

  it('disables fields, option switches and exit buttons while saving', async () => {
    let finish!: (value: { data: typeof provider }) => void
    adminApiMocks.updateIdentityProvider.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const mounted = await mountPage(
      `/admin/identity-providers/${provider.id}/edit`,
      providerRoutes(),
      editorPermissions,
    )
    await flushUI()
    expect(findButton(mounted.root, '保存修改').disabled).toBe(true)
    expect(mounted.root.textContent).not.toContain('未保存')
    setInputValue(inputForLabel(mounted.root, '显示名称'), 'Changed')
    setInputValue(inputForLabel(mounted.root, 'Client Secret'), 'replacement-secret')
    await nextTick()
    expect(mounted.root.textContent).toContain('未保存')
    findButton(mounted.root, '保存修改').click()
    await nextTick()
    expect(inputForLabel(mounted.root, '显示名称').disabled).toBe(true)
    expect(inputForLabel(mounted.root, 'Client Secret').disabled).toBe(true)
    expect(mounted.root.querySelector('.el-select .el-select__wrapper.is-disabled')).not.toBeNull()
    expect(mounted.root.querySelectorAll('.el-switch.is-disabled')).toHaveLength(3)
    expect(findButton(mounted.root, '返回列表').disabled).toBe(true)
    expect(findButton(mounted.root, '取消').disabled).toBe(true)
    findButton(mounted.root, '取消').click()
    expect(mounted.router.currentRoute.value.params.provider_id).toBe(provider.id)
    finish({ data: { ...provider, name: 'Changed' } })
    await flushUI()
    expect(inputForLabel(mounted.root, 'Client Secret').value).toBe('')
    expect(inputForLabel(mounted.root, '显示名称').disabled).toBe(false)
    expect(findButton(mounted.root, '保存修改').disabled).toBe(true)
    await vi.waitFor(() => expect(mounted.root.textContent).not.toContain('未保存'))
  })

  it('shows retry instead of empty editable fields after a failed initial read', async () => {
    adminApiMocks.getAdminIdentityProvider.mockRejectedValueOnce(new Error('read failed'))
    const mounted = await mountPage(
      `/admin/identity-providers/${provider.id}/edit`,
      providerRoutes(),
      editorPermissions,
    )
    await flushUI()
    expect(mounted.root.textContent).toContain('read failed')
    expect(mounted.root.querySelector('form')).toBeNull()
    findButton(mounted.root, '重试加载').click()
    await flushUI()
    expect(inputForLabel(mounted.root, '显示名称').value).toBe(provider.name)
    expect(mounted.root.textContent).not.toContain('read failed')
  })
})

function providerRoutes(): RouteRecordRaw[] {
  return [
    {
      path: '/admin/identity-providers',
      name: 'admin-identity-providers',
      component: AdminIdentityProviders,
    },
    {
      path: '/admin/identity-providers/new',
      name: 'admin-identity-provider-create',
      component: AdminIdentityProviderForm,
    },
    {
      path: '/admin/identity-providers/:provider_id/edit',
      name: 'admin-identity-provider-edit',
      component: AdminIdentityProviderForm,
    },
  ]
}

async function mountPage(path: string, routes: RouteRecordRaw[], permissions: string[]) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { render: () => h('div') } }, ...routes],
  })
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(RouterView) })
  app.use(router)
  app.use(ElementPlus)
  const pinia = createPinia()
  app.use(pinia)
  const session = useSessionStore(pinia)
  session.user = { id: 'user-1', permissions } as unknown as User
  await router.push(path)
  await router.isReady()
  app.mount(host)
  let mounted = true
  const unmount = () => {
    if (!mounted) return
    mounted = false
    app.unmount()
    host.remove()
  }
  cleanup.push(unmount)
  return {
    root: host,
    router,
    unmount,
  }
}

function findButton(root: HTMLElement, label: string) {
  const button = [...root.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(label),
  )
  if (!button) throw new Error(`button not found: ${label}`)
  return button
}

function setInputValue(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function inputForLabel(root: HTMLElement, label: string) {
  const formItem = [...root.querySelectorAll<HTMLElement>('.el-form-item')].find((item) =>
    item.querySelector('label')?.textContent?.includes(label),
  )
  const input = formItem?.querySelector<HTMLInputElement>('input.el-input__inner')
  if (!input) throw new Error(`input not found: ${label}`)
  return input
}

async function flushUI() {
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
}
