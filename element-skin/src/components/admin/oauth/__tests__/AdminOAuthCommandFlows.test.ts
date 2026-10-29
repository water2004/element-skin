import { createApp, h, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/stores/session'
import AdminOAuthApps from '../AdminOAuthApps.vue'
import type { OAuthClient, OAuthClientSummary, OAuthClientStatus, OAuthGrant } from '@/api/oauth'
import {
  operator,
  knownFailure,
} from '@/components/admin/users/__tests__/fixtures/userCommandFlows'
import { deferred, beforeUnload } from '@/components/dashboard/roles/__tests__/roleFlowHarness'
import { firstApp, secondApp, firstGrant, secondGrant } from './fixtures/commandFlows'

const api = vi.hoisted(() => ({
  getAdminOAuthApp: vi.fn(),
  getPermissionCatalog: vi.fn(),
  listAdminOAuthApps: vi.fn(),
  listAdminOAuthGrants: vi.fn(),
  revokeAdminOAuthGrant: vi.fn(),
  reviewAdminOAuthApp: vi.fn(),
}))
vi.mock('@/api/oauth', () => api)

const cleanup: Array<() => void> = []
afterEach(() => cleanup.splice(0).forEach((dispose) => dispose()))
beforeEach(() => {
  vi.clearAllMocks()
  api.getAdminOAuthApp.mockReset().mockImplementation(async (id) => ({
    data: structuredClone(id === firstApp.client_id ? firstApp : secondApp),
  }))
  api.getPermissionCatalog.mockReset().mockResolvedValue({ data: { permissions: [] } })
  api.listAdminOAuthApps
    .mockReset()
    .mockResolvedValue({ data: { items: [structuredClone(firstApp), structuredClone(secondApp)] } })
  api.listAdminOAuthGrants.mockReset().mockResolvedValue({
    data: { items: [structuredClone(firstGrant), structuredClone(secondGrant)] },
  })
  api.revokeAdminOAuthGrant.mockReset().mockResolvedValue({ data: null })
  api.reviewAdminOAuthApp.mockReset().mockImplementation(async (id, status) => ({
    data: {
      ...structuredClone(id === firstApp.client_id ? firstApp : secondApp),
      status,
      updated_at: 3,
    },
  }))
  vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessage, 'error').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessage, 'warning').mockImplementation(() => ({ close: vi.fn() }))
})

interface PageState {
  detailVisible: boolean
  detailLoading: boolean
  selectedApp: OAuthClient | null
  reviewingId: string
  revokingGrantId: string
  grants: OAuthGrant[]
  openDetails: (app: OAuthClientSummary) => Promise<void>
  review: (clientId: string, status: Exclude<OAuthClientStatus, 'pending'>) => Promise<void>
  revokeGrant: (grant: OAuthGrant) => Promise<void>
}
async function flushUI() {
  for (let i = 0; i < 8; i++) await Promise.resolve()
  await nextTick()
}
async function mountPage() {
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  session.user = structuredClone(operator)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: AdminOAuthApps },
      { path: '/other', component: { render: () => null } },
    ],
  })
  await router.push('/')
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(RouterView) })
    .use(pinia)
    .use(router)
    .use(ElementPlus)
  app.mount(host)
  await flushUI()
  const page = app._instance!.subTree.component!.subTree.component!
    .setupState as unknown as PageState
  let disposed = false
  const unmount = () => {
    if (disposed) return
    disposed = true
    app.unmount()
    host.remove()
  }
  cleanup.push(unmount)
  return { page, session, router, unmount }
}

describe('administrator OAuth command boundaries', () => {
  it('closes an idle readonly detail without an unsaved prompt', async () => {
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    const { page } = await mountPage()
    await page.openDetails(firstApp)
    await flushUI()
    expect(beforeUnload()).toBe(false)
    document.querySelector<HTMLButtonElement>('.el-dialog__headerbtn')!.click()
    await flushUI()
    expect(page.detailVisible).toBe(false)
    expect(page.selectedApp).toBeNull()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('locks the parent while a reason is pending and cancels only that command', async () => {
    const reason = deferred<{ value: string }>()
    const prompt = vi.spyOn(ElMessageBox, 'prompt').mockReturnValue(reason.promise)
    const { page, router } = await mountPage()
    await page.openDetails(firstApp)
    const request = page.review(firstApp.client_id, 'rejected')
    await page.review(firstApp.client_id, 'disabled')
    await page.openDetails(secondApp)
    await flushUI()
    document.querySelector<HTMLButtonElement>('.el-dialog__headerbtn')!.click()
    await flushUI()
    expect(page.detailVisible).toBe(true)
    expect(page.selectedApp?.client_id).toBe(firstApp.client_id)
    expect(prompt).toHaveBeenCalledTimes(1)
    expect(beforeUnload()).toBe(true)
    await router.push('/other')
    expect(router.currentRoute.value.path).toBe('/')
    reason.reject('cancel')
    await request
    expect(api.reviewAdminOAuthApp).not.toHaveBeenCalled()
    expect(page.reviewingId).toBe('')
    expect(page.detailVisible).toBe(true)
    expect(ElMessage.error).not.toHaveBeenCalled()
    expect(beforeUnload()).toBe(false)
  })

  it('reviews a fixed application once and applies its exact response', async () => {
    const pending = deferred<{ data: OAuthClient }>()
    const { page } = await mountPage()
    await page.openDetails(firstApp)
    api.reviewAdminOAuthApp.mockReturnValueOnce(pending.promise)
    const request = page.review(firstApp.client_id, 'active')
    await flushUI()
    await page.review(firstApp.client_id, 'rejected')
    await page.openDetails(secondApp)
    expect(api.reviewAdminOAuthApp).toHaveBeenCalledExactlyOnceWith(
      firstApp.client_id,
      'active',
      '',
    )
    expect(page.selectedApp?.client_id).toBe(firstApp.client_id)
    const result = { ...firstApp, status: 'active' as const, updated_at: 9 }
    pending.resolve({ data: result })
    await request
    expect(page.selectedApp).toEqual(result)
    expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('应用状态已更新')
    expect(page.reviewingId).toBe('')
  })

  it('rechecks application state and permission after a reason prompt', async () => {
    const reason = deferred<{ value: string }>()
    vi.spyOn(ElMessageBox, 'prompt').mockReturnValue(reason.promise)
    const { page } = await mountPage()
    await page.openDetails(firstApp)
    const request = page.review(firstApp.client_id, 'rejected')
    page.selectedApp!.status = 'disabled'
    reason.resolve({ value: 'reason' })
    await request
    expect(api.reviewAdminOAuthApp).not.toHaveBeenCalled()
    expect(page.reviewingId).toBe('')
  })

  it('preserves a rejected write without silently retrying', async () => {
    const { page } = await mountPage()
    await page.openDetails(firstApp)
    api.reviewAdminOAuthApp.mockRejectedValueOnce(knownFailure)
    await page.review(firstApp.client_id, 'active')
    expect(page.detailVisible).toBe(true)
    expect(page.selectedApp?.status).toBe('pending')
    expect(page.reviewingId).toBe('')
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith('Denied by server')
    expect(ElMessage.success).not.toHaveBeenCalled()
    expect(api.reviewAdminOAuthApp).toHaveBeenCalledTimes(1)
  })

  it('does not show an old read or release a newer read after an account generation change', async () => {
    const { page, session } = await mountPage()
    const old = deferred<{ data: OAuthClient }>()
    api.getAdminOAuthApp.mockReturnValueOnce(old.promise)
    const request = page.openDetails(firstApp)
    session.generation++
    const newer = deferred<{ data: OAuthClient }>()
    api.getAdminOAuthApp.mockReturnValueOnce(newer.promise)
    const next = page.openDetails(secondApp)
    old.resolve({ data: firstApp })
    await request
    expect(page.selectedApp).toBeNull()
    expect(page.detailLoading).toBe(true)
    newer.resolve({ data: secondApp })
    await next
    expect(page.selectedApp).toEqual(secondApp)
    expect(page.detailLoading).toBe(false)
  })

  it.each(['close', 'generation', 'permission', 'unmount'] as const)(
    'ignores an old review after %s',
    async (change) => {
      const { page, session, unmount } = await mountPage()
      await page.openDetails(firstApp)
      const pending = deferred<{ data: OAuthClient }>()
      api.reviewAdminOAuthApp.mockReturnValueOnce(pending.promise)
      const request = page.review(firstApp.client_id, 'active')
      await flushUI()
      if (change === 'close') page.detailVisible = false
      else if (change === 'generation') session.generation++
      else if (change === 'permission') session.user!.permissions = ['oauth_app.read.any']
      else unmount()
      pending.resolve({ data: { ...firstApp, status: 'active' } })
      await request
      expect(ElMessage.success).not.toHaveBeenCalled()
      expect(page.selectedApp).toBeNull()
      expect(page.reviewingId).toBe('')
    },
  )

  it('does not write if review permission is revoked during the reason prompt', async () => {
    const reason = deferred<{ value: string }>()
    vi.spyOn(ElMessageBox, 'prompt').mockReturnValue(reason.promise)
    const { page, session } = await mountPage()
    await page.openDetails(firstApp)
    const request = page.review(firstApp.client_id, 'disabled')
    session.user!.permissions = ['oauth_app.read.any']
    reason.resolve({ value: 'reason' })
    await request
    expect(api.reviewAdminOAuthApp).not.toHaveBeenCalled()
    expect(page.detailVisible).toBe(false)
  })

  it('deduplicates grant confirmation and write, and fixes its target', async () => {
    const confirmation = deferred<'confirm'>()
    vi.spyOn(ElMessageBox, 'confirm').mockReturnValue(confirmation.promise)
    const { page } = await mountPage()
    const request = page.revokeGrant(firstGrant)
    await page.revokeGrant(secondGrant)
    expect(page.revokingGrantId).toBe(firstGrant.id)
    confirmation.resolve('confirm')
    await request
    expect(api.revokeAdminOAuthGrant).toHaveBeenCalledExactlyOnceWith(firstGrant.id)
    expect(page.grants.map((item) => [item.id, item.status])).toEqual([
      [firstGrant.id, 'revoked'],
      [secondGrant.id, 'active'],
    ])
    expect(page.revokingGrantId).toBe('')
  })

  it('does not revoke a grant after permission is lost during confirmation', async () => {
    const confirmation = deferred<'confirm'>()
    vi.spyOn(ElMessageBox, 'confirm').mockReturnValue(confirmation.promise)
    const { page, session } = await mountPage()
    const request = page.revokeGrant(firstGrant)
    session.user!.permissions = ['oauth_grant.read.any']
    confirmation.resolve('confirm')
    await request
    expect(api.revokeAdminOAuthGrant).not.toHaveBeenCalled()
    expect(page.revokingGrantId).toBe('')
  })
})
