import { createApp, h, nextTick } from 'vue'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import { createMemoryHistory, createRouter, RouterView, type RouteRecordRaw } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OAuthClient } from '@/api/oauth'
import {
  client,
  activeGrant,
  profileReadPermission,
  appEditorPermissions,
  editableClient,
} from './fixtures/oauthApplications'
import type { User } from '@/api/types'
import { createPinia } from 'pinia'
import { useSessionStore } from '@/stores/session'
import DashboardOAuthAppForm from '../DashboardOAuthAppForm.vue'
import DashboardOAuthApps from '../DashboardOAuthApps.vue'

const apiMocks = vi.hoisted(() => ({
  createOAuthApp: vi.fn(),
  deleteOAuthApp: vi.fn(),
  getOAuthApp: vi.fn(),
  getOAuthWebhookEventCatalog: vi.fn(),
  getPermissionCatalog: vi.fn(),
  listOAuthApps: vi.fn(),
  listOAuthGrants: vi.fn(),
  revokeOAuthGrant: vi.fn(),
  rotateOAuthSecret: vi.fn(),
  submitOAuthAppReview: vi.fn(),
  updateOAuthApp: vi.fn(),
}))

vi.mock('@/api/oauth', () => apiMocks)

const cleanup: Array<() => void> = []
const writeText = vi.fn()
afterEach(() =>
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose()),
)

beforeEach(() => {
  vi.clearAllMocks()
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  cleanup.push(() => scroll.mockRestore())
  writeText.mockResolvedValue(undefined)
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  cleanup.push(() => {
    if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard)
    else Reflect.deleteProperty(navigator, 'clipboard')
  })
  vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }))
  apiMocks.getPermissionCatalog.mockResolvedValue({ data: { permissions: [] } })
  apiMocks.getOAuthWebhookEventCatalog.mockResolvedValue({ data: { events: [] } })
  apiMocks.getOAuthApp.mockResolvedValue({ data: client })
  apiMocks.listOAuthApps.mockResolvedValue({ data: { items: [client] } })
  apiMocks.listOAuthGrants.mockResolvedValue({ data: { items: [activeGrant] } })
  apiMocks.revokeOAuthGrant.mockResolvedValue({ data: undefined })
})

describe('OAuth application pages', () => {
  it('disables the full form and independent commands while rotating a secret', async () => {
    apiMocks.getOAuthApp.mockResolvedValueOnce({ data: editableClient })
    let finish!: (value: { data: OAuthClient }) => void
    apiMocks.rotateOAuthSecret.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const mounted = await mountPage(
      `/dashboard/oauth/apps/${client.client_id}/edit`,
      [
        { path: '/dashboard/oauth', name: 'dashboard-oauth', component: blankComponent() },
        {
          path: '/dashboard/oauth/apps/:client_id/edit',
          name: 'dashboard-oauth-app-edit',
          component: DashboardOAuthAppForm,
        },
      ],
      appEditorPermissions,
    )
    await flushUI()
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {
      expect(mounted.root.textContent).toContain('new-key')
    })
    findButton(mounted.root, '轮换 Client Secret').click()
    await nextTick()
    expect(scroll).not.toHaveBeenCalled()
    expect(mounted.root.querySelector<HTMLInputElement>('input')?.disabled).toBe(true)
    expect(mounted.root.querySelector('.el-select .el-select__wrapper.is-disabled')).not.toBeNull()
    expect(findButton(mounted.root, '添加 endpoint').disabled).toBe(true)
    expect(findButton(mounted.root, '删除应用').disabled).toBe(true)
    expect(findButton(mounted.root, '重新提交审核').disabled).toBe(true)
    expect(findButton(mounted.root, '取消').disabled).toBe(true)
    expect(
      mounted.root.querySelector<HTMLButtonElement>('[aria-label="返回第三方应用"]')?.disabled,
    ).toBe(true)
    finish({ data: { ...editableClient, client_secret: 'new-key' } })
    await flushUI()
    expect(mounted.root.textContent).toContain('new-key')
    expect(findButton(mounted.root, '删除应用').disabled).toBe(false)
    expect(mounted.root.querySelector<HTMLInputElement>('input')?.disabled).toBe(false)
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'auto' })
    await expectCopy(mounted.root, 'Client ID', client.client_id)
    await expectCopy(mounted.root, 'Client Secret', 'new-key')
  })

  it('shows a create-only success result and its secret without another submit button', async () => {
    apiMocks.createOAuthApp.mockResolvedValueOnce({
      data: { ...client, client_secret: 'create-only-key' },
    })
    const mounted = await mountPage('/dashboard/oauth/apps/new', [
      { path: '/dashboard/oauth', name: 'dashboard-oauth', component: blankComponent() },
      {
        path: '/dashboard/oauth/apps/new',
        name: 'dashboard-oauth-app-create',
        component: DashboardOAuthAppForm,
      },
    ])
    await flushUI()
    setInputValue(mounted.root.querySelector<HTMLInputElement>('input')!, 'Created')
    await nextTick()
    findButton(mounted.root, '提交审核').click()
    await flushUI()
    expect(mounted.root.textContent).toContain('应用已提交审核')
    expect(mounted.root.textContent).toContain('create-only-key')
    expect(mounted.root.querySelector('form')).toBeNull()
    expect(buttonText(mounted.root)).not.toContain('提交审核')
    expect(buttonText(mounted.root)).not.toContain('管理应用')
    expect(apiMocks.getOAuthApp).not.toHaveBeenCalled()
    await expectCopy(mounted.root, 'Client ID', client.client_id)
    await expectCopy(mounted.root, 'Client Secret', 'create-only-key')
  })

  it('exposes retry instead of editable controls after a failed read', async () => {
    apiMocks.getOAuthApp.mockRejectedValueOnce(new Error('read failed'))
    const mounted = await mountPage(
      `/dashboard/oauth/apps/${client.client_id}/edit`,
      [
        { path: '/dashboard/oauth', name: 'dashboard-oauth', component: blankComponent() },
        {
          path: '/dashboard/oauth/apps/:client_id/edit',
          name: 'dashboard-oauth-app-edit',
          component: DashboardOAuthAppForm,
        },
      ],
      appEditorPermissions,
    )
    await flushUI()
    expect(mounted.root.textContent).toContain('read failed')
    expect(mounted.root.querySelector('form')).toBeNull()
    findButton(mounted.root, '重试加载').click()
    await flushUI()
    expect(mounted.root.querySelector<HTMLInputElement>('input')?.value).toBe(client.name)
    expect(mounted.root.textContent).not.toContain('read failed')
  })

  it('creates an application with the exact form payload and shows its one-time secret', async () => {
    apiMocks.createOAuthApp.mockResolvedValue({
      data: { ...client, client_secret: 'client-secret-once' },
    })
    const mounted = await mountPage(
      '/dashboard/oauth/apps/new',
      [
        { path: '/dashboard/oauth', component: blankComponent() },
        {
          path: '/dashboard/oauth/apps/new',
          name: 'dashboard-oauth-app-create',
          component: DashboardOAuthAppForm,
        },
        {
          path: '/dashboard/oauth/apps/:client_id/edit',
          name: 'dashboard-oauth-app-edit',
          component: DashboardOAuthAppForm,
        },
      ],
      appEditorPermissions,
    )
    await flushUI()

    const nameInput = mounted.root.querySelector('input') as HTMLInputElement | null
    expect(nameInput).not.toBeNull()
    setInputValue(nameInput!, 'Created in component test')
    await nextTick()
    findButton(mounted.root, '提交审核').click()
    await flushUI()

    expect(apiMocks.createOAuthApp).toHaveBeenCalledTimes(1)
    expect(apiMocks.createOAuthApp).toHaveBeenCalledWith({
      name: 'Created in component test',
      description: '',
      redirect_uri: '',
      website_url: '',
      client_type: 'confidential',
      permissions: [],
      webhook_endpoints: [],
    })
    expect(mounted.router.currentRoute.value.name).toBe('dashboard-oauth-app-edit')
    expect(mounted.root.textContent).toContain('Client Secret 只显示一次')
    expect(mounted.root.textContent).toContain('client-secret-once')
    mounted.unmount()
  })

  it('keeps the confirmed developer empty state while updating and retries failed grants on return', async () => {
    apiMocks.listOAuthApps.mockResolvedValue({ data: { items: [] } })
    apiMocks.listOAuthGrants.mockRejectedValueOnce(new Error('offline'))
    const mounted = await mountPage(
      '/dashboard/oauth',
      [{ path: '/dashboard/oauth', component: DashboardOAuthApps }],
      ['oauth_app.read.owned', 'oauth_grant.read.owned'],
    )
    const empty = mounted.root.querySelector('.el-empty')!
    expect(empty.textContent).toContain('还没有申请应用')
    expect(findButton(mounted.root, '重试加载')).toBeDefined()
    let finish!: (value: unknown) => void
    apiMocks.listOAuthApps.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    findButton(mounted.root, '更新状态').click()
    await nextTick()
    expect(mounted.root.querySelector('.el-empty')).toBe(empty)
    finish({ data: { items: [] } })
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    await flushUI()
    expect(apiMocks.listOAuthGrants).toHaveBeenCalledTimes(2)
    expect(mounted.root.textContent).toContain(activeGrant.client_id)
    expect(mounted.root.textContent).not.toContain('重试加载')
  })

  it('loads the application list, revokes a grant, and navigates to the editor', async () => {
    const mounted = await mountPage(
      '/dashboard/oauth',
      [
        { path: '/dashboard/oauth', name: 'dashboard-oauth', component: DashboardOAuthApps },
        {
          path: '/dashboard/oauth/apps/new',
          name: 'dashboard-oauth-app-create',
          component: blankComponent(),
        },
        {
          path: '/dashboard/oauth/apps/:client_id/edit',
          name: 'dashboard-oauth-app-edit',
          component: blankComponent(),
        },
      ],
      [
        'oauth_app.read.owned',
        'oauth_app.create.owned',
        'oauth_app.update.owned',
        'oauth_grant.read.owned',
        'oauth_grant.revoke.owned',
      ],
    )
    await flushUI()

    expect(mounted.root.textContent).toContain('Coverage app')
    expect(mounted.root.textContent).toContain('profile.read.owned')
    findButton(mounted.root, '撤销授权').click()
    await flushUI()
    expect(apiMocks.revokeOAuthGrant).toHaveBeenCalledTimes(1)
    expect(apiMocks.revokeOAuthGrant).toHaveBeenCalledWith('grant-1')
    expect(apiMocks.listOAuthGrants).toHaveBeenCalledTimes(2)

    findButton(mounted.root, '管理').click()
    await flushUI()
    expect(mounted.router.currentRoute.value.name).toBe('dashboard-oauth-app-edit')
    expect(mounted.router.currentRoute.value.params.client_id).toBe(client.client_id)
    mounted.unmount()
  })

  it('loads and resubmits an edited application, rotates its secret, and deletes it', async () => {
    const editable: OAuthClient = { ...editableClient, name: 'Rejected app' }
    apiMocks.getPermissionCatalog.mockResolvedValue({
      data: { permissions: [profileReadPermission] },
    })
    apiMocks.getOAuthWebhookEventCatalog.mockResolvedValue({
      data: {
        events: [
          {
            type: 'profile.updated',
            description: '角色更新',
            required_permissions: ['profile.read.owned'],
            delegated_permission: 'profile.read.owned',
          },
        ],
      },
    })
    apiMocks.getOAuthApp.mockResolvedValue({ data: editable })
    apiMocks.rotateOAuthSecret.mockResolvedValue({
      data: { ...editable, client_secret: 'rotated-secret' },
    })
    apiMocks.updateOAuthApp.mockImplementation(
      (_clientID: string, payload: Record<string, unknown>) =>
        Promise.resolve({ data: { ...editable, ...payload } }),
    )
    apiMocks.submitOAuthAppReview.mockResolvedValue({
      data: { ...editable, name: 'Edited app', status: 'pending' },
    })
    apiMocks.deleteOAuthApp.mockResolvedValue({ data: undefined })
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm')

    const mounted = await mountPage(
      '/dashboard/oauth/apps/client-1/edit',
      [
        { path: '/dashboard/oauth', name: 'dashboard-oauth', component: blankComponent() },
        {
          path: '/dashboard/oauth/apps/:client_id/edit',
          name: 'dashboard-oauth-app-edit',
          component: DashboardOAuthAppForm,
        },
      ],
      ['oauth_app.read.owned', 'oauth_app.update.owned', 'oauth_app.delete.owned'],
    )
    await flushUI()

    expect(mounted.root.textContent).toContain('应用审核未通过')
    findButton(mounted.root, '添加 endpoint').click()
    await nextTick()
    const removeButtons = [...mounted.root.querySelectorAll('button')].filter((button) =>
      button.textContent?.includes('移除'),
    )
    expect(removeButtons).toHaveLength(2)
    removeButtons[1].click()
    await nextTick()
    findButton(mounted.root, '轮换 Client Secret').click()
    await flushUI()
    expect(apiMocks.rotateOAuthSecret).toHaveBeenCalledWith(client.client_id)
    expect(mounted.root.textContent).toContain('rotated-secret')

    const nameInput = [...mounted.root.querySelectorAll('input')].find(
      (input) => input.value === editable.name,
    ) as HTMLInputElement
    setInputValue(nameInput, 'Edited app')
    await nextTick()
    findButton(mounted.root, '保存并重新提交').click()
    await flushUI()
    expect(apiMocks.updateOAuthApp).toHaveBeenCalledWith(client.client_id, {
      name: 'Edited app',
      description: editable.description,
      redirect_uri: '',
      website_url: '',
      client_type: 'confidential',
      permissions: ['profile.read.owned'],
      webhook_endpoints: [
        {
          id: 'wh_1',
          url: 'https://hooks.example/events',
          enabled: true,
          events: ['profile.updated'],
        },
      ],
    })
    expect(apiMocks.submitOAuthAppReview).toHaveBeenCalledWith(client.client_id)

    findButton(mounted.root, '删除应用').click()
    await flushUI()
    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1)
    expect(apiMocks.deleteOAuthApp).toHaveBeenCalledWith(client.client_id)
    expect(mounted.router.currentRoute.value.name).toBe('dashboard-oauth')
    mounted.unmount()
  })

  it('loads only permitted sections and exposes only permitted actions', async () => {
    const routes: RouteRecordRaw[] = [
      { path: '/dashboard/oauth', name: 'dashboard-oauth', component: DashboardOAuthApps },
      {
        path: '/dashboard/oauth/apps/new',
        name: 'dashboard-oauth-app-create',
        component: blankComponent(),
      },
      {
        path: '/dashboard/oauth/apps/:client_id/edit',
        name: 'dashboard-oauth-app-edit',
        component: blankComponent(),
      },
    ]

    const appReader = await mountPage('/dashboard/oauth', routes, ['oauth_app.read.owned'])
    await flushUI()
    expect(apiMocks.listOAuthApps).toHaveBeenCalledTimes(1)
    expect(apiMocks.listOAuthGrants).not.toHaveBeenCalled()
    expect(appReader.root.textContent).toContain('Coverage app')
    expect(buttonText(appReader.root)).not.toContain('申请新应用')
    expect(buttonText(appReader.root)).not.toContain('管理')
    appReader.unmount()

    vi.clearAllMocks()
    apiMocks.getPermissionCatalog.mockResolvedValue({ data: { permissions: [] } })
    apiMocks.listOAuthApps.mockResolvedValue({ data: { items: [client] } })
    apiMocks.listOAuthGrants.mockResolvedValue({ data: { items: [activeGrant] } })
    const grantReader = await mountPage('/dashboard/oauth', routes, ['oauth_grant.read.owned'])
    await flushUI()
    expect(apiMocks.listOAuthApps).not.toHaveBeenCalled()
    expect(apiMocks.listOAuthGrants).toHaveBeenCalledTimes(1)
    expect(grantReader.root.textContent).toContain('profile.read.owned')
    expect(buttonText(grantReader.root)).not.toContain('撤销授权')
    grantReader.unmount()

    vi.clearAllMocks()
    apiMocks.getPermissionCatalog.mockResolvedValue({ data: { permissions: [] } })
    const creator = await mountPage('/dashboard/oauth', routes, ['oauth_app.create.owned'])
    await flushUI()
    expect(apiMocks.listOAuthApps).not.toHaveBeenCalled()
    expect(apiMocks.listOAuthGrants).not.toHaveBeenCalled()
    expect(buttonText(creator.root)).toContain('申请新应用')
    creator.unmount()
  })

  it('keeps an application read-only when the user can only read and delete it', async () => {
    apiMocks.getOAuthApp.mockResolvedValue({ data: { ...client, status: 'active' } })
    apiMocks.deleteOAuthApp.mockResolvedValue({ data: undefined })
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm')
    const mounted = await mountPage(
      '/dashboard/oauth/apps/client-1/edit',
      [
        { path: '/dashboard/oauth', name: 'dashboard-oauth', component: blankComponent() },
        {
          path: '/dashboard/oauth/apps/:client_id/edit',
          name: 'dashboard-oauth-app-edit',
          component: DashboardOAuthAppForm,
        },
      ],
      ['oauth_app.read.owned', 'oauth_app.delete.owned'],
    )
    await flushUI()

    const nameInput = [...mounted.root.querySelectorAll('input')].find(
      (input) => input.value === client.name,
    )
    expect(nameInput?.disabled).toBe(true)
    expect(buttonText(mounted.root)).toContain('删除应用')
    expect(buttonText(mounted.root)).not.toContain('轮换 Client Secret')
    expect(buttonText(mounted.root)).not.toContain('仅保存')
    expect(buttonText(mounted.root)).not.toContain('保存修改')
    findButton(mounted.root, '删除应用').click()
    await flushUI()
    expect(apiMocks.deleteOAuthApp).toHaveBeenCalledWith(client.client_id)
    mounted.unmount()
  })
})

async function mountPage(
  path: string,
  routes: RouteRecordRaw[],
  permissions: string[] = ['oauth_app.create.owned'],
) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: blankComponent() }, ...routes],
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

function blankComponent() {
  return { render: () => h('div') }
}

async function expectCopy(root: HTMLElement, label: string, value: string) {
  const button = root.querySelector<HTMLButtonElement>(`[aria-label="复制完整${label}"]`)!
  expect(button.textContent?.trim()).toBe(value)
  expect(button.hasAttribute('aria-expanded')).toBe(false)
  button.click()
  await flushUI()
  expect(writeText).toHaveBeenLastCalledWith(value)
  expect(ElMessage.success).toHaveBeenLastCalledWith('已复制')
}

function findButton(root: HTMLElement, text: string) {
  const button = [...root.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(text),
  )
  if (!button) throw new Error(`button not found: ${text}`)
  return button
}

function buttonText(root: HTMLElement) {
  return [...root.querySelectorAll('button')].map((button) => button.textContent?.trim() ?? '')
}

function setInputValue(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

async function flushUI() {
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
}
