import { createApp, defineComponent, h, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, isNavigationFailure, RouterView } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { User } from '@/api/types'
import { useSessionStore } from '@/stores/session'
import { leaveConfirmation } from '@/composables/__tests__/fixtures/unsavedChangesCases'
import { useIdentityProviderForm } from '../useIdentityProviderForm'
import { emptyIdentityProviderForm } from '../identityProviderFormState'
import {
  changedProviderPayload,
  createDraft,
  editorPermissions,
  provider,
  redirectUri,
  unchangedSecretProviderPayload,
} from './fixtures/identityProvider'

const api = vi.hoisted(() => ({
  createIdentityProvider: vi.fn(),
  getAdminIdentityProvider: vi.fn(),
  updateIdentityProvider: vi.fn(),
}))
const publicApi = vi.hoisted(() => ({ getIdentityProviders: vi.fn() }))
vi.mock('@/api/admin/identity-providers', () => api)
vi.mock('@/api/identity', () => publicApi)

const cleanup: Array<() => void> = []
beforeEach(() => {
  vi.resetAllMocks()
  api.getAdminIdentityProvider.mockResolvedValue({ data: provider })
  publicApi.getIdentityProviders.mockResolvedValue({
    data: { items: [], redirect_uri: redirectUri },
  })
  vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessage, 'error').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessage, 'warning').mockImplementation(() => ({ close: vi.fn() }))
})
afterEach(() =>
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose()),
)

describe('identity provider explicit form flow', () => {
  it.each([
    ['identity_provider.read.any'],
    ['identity_provider.update.any'],
    ['identity_provider.create.any'],
  ])('does not load or save an edit target with incomplete permissions: %s', async (permission) => {
    const page = await mountForm(undefined, [permission])
    expect(page.flow.allowed.value).toBe(false)
    expect(page.flow.ready.value).toBe(false)
    await page.flow.saveProvider()
    expect(publicApi.getIdentityProviders).not.toHaveBeenCalled()
    expect(api.getAdminIdentityProvider).not.toHaveBeenCalled()
    expect(api.updateIdentityProvider).not.toHaveBeenCalled()
  })

  it('retains a failed create draft for manual retry and cancels without retaining credentials', async () => {
    const page = await mountForm('/providers/new', ['identity_provider.create.any'])
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    await page.flow.saveProvider()
    expect(api.createIdentityProvider).not.toHaveBeenCalled()
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith('请填写名称、Issuer URL 和 Client ID')
    fillCreate(page.flow)
    api.createIdentityProvider.mockRejectedValueOnce(new Error('create failed'))
    await page.flow.saveProvider()
    expect(page.flow.form).toEqual({ ...emptyIdentityProviderForm(), ...createDraft })
    expect(page.flow.createdProviderId.value).toBe('')
    expect(page.flow.hasChanges.value).toBe(true)
    expect(page.flow.saving.value).toBe(false)
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith('create failed')
    expect(confirm).not.toHaveBeenCalled()
    await page.flow.cancel()
    expect(page.router.currentRoute.value.path).toBe('/')
    expect(page.flow.form.client_secret).toBe('')
    expect(api.createIdentityProvider).toHaveBeenCalledTimes(1)
  })

  it('captures loaded values as clean and protects changed fields including secret-only drafts', async () => {
    const page = await mountForm()
    expect(page.flow.ready.value).toBe(true)
    expect(page.flow.form.name).toBe(provider.name)
    expect(page.flow.form.client_secret).toBe('')
    expect(page.flow.redirectUri.value).toBe(redirectUri)
    expect(page.flow.hasChanges.value).toBe(false)
    expect(unload()).toBe(false)
    page.flow.form.client_secret = 'replacement-secret'
    expect(page.flow.hasChanges.value).toBe(true)
    expect(unload()).toBe(true)
    page.flow.form.client_secret = ''
    expect(page.flow.hasChanges.value).toBe(false)
    page.flow.form.enabled = !provider.enabled
    expect(page.flow.hasChanges.value).toBe(true)
    expect(api.updateIdentityProvider).not.toHaveBeenCalled()
  })

  it('preserves drafts when leaving is declined or a later route guard aborts', async () => {
    const page = await mountForm()
    page.flow.form.name = 'Draft'
    page.flow.form.client_secret = 'draft-secret'
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
    expect(isNavigationFailure(await page.flow.backToList())).toBe(true)
    expect(page.router.currentRoute.value.params.provider_id).toBe(provider.id)
    expect(confirm).toHaveBeenCalledExactlyOnceWith(...leaveConfirmation)
    expect(page.flow.form.name).toBe('Draft')
    expect(page.flow.form.client_secret).toBe('draft-secret')
    confirm.mockResolvedValue('confirm')
    page.router.beforeEach(() => false)
    await page.router.push('/other')
    expect(page.flow.hasChanges.value).toBe(true)
    expect(page.flow.form.client_secret).toBe('draft-secret')
  })

  it('explicit cancel discards fields and secrets without a second prompt', async () => {
    const page = await mountForm()
    page.flow.form.name = 'Draft'
    page.flow.form.client_secret = 'draft-secret'
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    await page.flow.cancel()
    expect(page.router.currentRoute.value.name).toBe('admin-identity-providers')
    expect(confirm).not.toHaveBeenCalled()
    expect(page.flow.form).toEqual(emptyIdentityProviderForm())
    expect(unload()).toBe(false)
  })

  it('reuses the route component only after accepting the old target draft', async () => {
    const page = await mountForm()
    page.flow.form.name = 'Draft'
    page.flow.form.client_secret = 'draft-secret'
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
    await page.router.push('/providers/provider-2/edit')
    expect(page.flow.providerId.value).toBe(provider.id)
    expect(api.getAdminIdentityProvider).toHaveBeenCalledTimes(1)
    confirm.mockResolvedValue('confirm')
    const second = { ...provider, id: 'provider-2', name: 'Second' }
    api.getAdminIdentityProvider.mockResolvedValueOnce({ data: second })
    await page.router.push('/providers/provider-2/edit')
    await flushUI()
    expect(api.getAdminIdentityProvider).toHaveBeenLastCalledWith('provider-2')
    expect(page.flow.form.name).toBe('Second')
    expect(page.flow.form.client_secret).toBe('')
    expect(page.flow.hasChanges.value).toBe(false)
  })

  it('ignores late reads and their finally blocks after changing route targets', async () => {
    const old = deferred<{ data: typeof provider }>()
    api.getAdminIdentityProvider.mockReturnValueOnce(old.promise)
    const page = await mountForm()
    expect(page.flow.ready.value).toBe(false)
    await page.router.push('/providers/provider-2/edit')
    await flushUI()
    expect(page.flow.ready.value).toBe(true)
    old.resolve({ data: { ...provider, name: 'Late old target' } })
    await flushUI()
    expect(page.flow.form.name).toBe(provider.name)
    expect(page.flow.providerId.value).toBe('provider-2')
    expect(page.flow.loading.value).toBe(false)
  })

  it('shows load failure without exposing a blank editable form and permits one retry', async () => {
    api.getAdminIdentityProvider.mockRejectedValueOnce(new Error('read failed'))
    const page = await mountForm()
    expect(page.flow.ready.value).toBe(false)
    expect(page.flow.loadError.value).toBe('read failed')
    await page.flow.saveProvider()
    expect(api.updateIdentityProvider).not.toHaveBeenCalled()
    await Promise.all([page.flow.load(), page.flow.load()])
    expect(api.getAdminIdentityProvider).toHaveBeenCalledTimes(2)
    expect(page.flow.ready.value).toBe(true)
    expect(page.flow.loadError.value).toBe('')
    expect(page.flow.hasChanges.value).toBe(false)
  })

  it('keeps inputs on save failure, serializes writes and captures the server acknowledgement', async () => {
    const page = await mountForm()
    page.flow.form.name = ' Changed '
    page.flow.form.client_secret = 'replacement-secret'
    const request = deferred<{ data: typeof provider }>()
    api.updateIdentityProvider.mockReturnValueOnce(request.promise)
    const save = page.flow.saveProvider()
    await page.flow.saveProvider()
    expect(page.flow.saving.value).toBe(true)
    expect(api.updateIdentityProvider).toHaveBeenCalledExactlyOnceWith(
      provider.id,
      changedProviderPayload,
    )
    expect(isNavigationFailure(await page.router.push('/other'))).toBe(true)
    await page.flow.cancel()
    expect(page.flow.form.client_secret).toBe('replacement-secret')
    request.reject(new Error('save failed'))
    await save
    expect(page.flow.saving.value).toBe(false)
    expect(page.flow.form.name).toBe(' Changed ')
    expect(page.flow.form.client_secret).toBe('replacement-secret')
    expect(page.flow.hasChanges.value).toBe(true)
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith('save failed')
    api.updateIdentityProvider.mockResolvedValueOnce({ data: { ...provider, name: 'Changed' } })
    await page.flow.saveProvider()
    expect(api.updateIdentityProvider).toHaveBeenCalledTimes(2)
    expect(page.flow.form.name).toBe('Changed')
    expect(page.flow.form.client_secret).toBe('')
    expect(page.flow.hasChanges.value).toBe(false)
    expect(unload()).toBe(false)
    await page.flow.saveProvider()
    expect(api.updateIdentityProvider).toHaveBeenCalledTimes(2)
  })

  it('omits an untouched secret from editing requests', async () => {
    const page = await mountForm()
    page.flow.form.name = 'Updated'
    api.updateIdentityProvider.mockResolvedValueOnce({ data: { ...provider, name: 'Updated' } })
    await page.flow.saveProvider()
    expect(api.updateIdentityProvider).toHaveBeenCalledExactlyOnceWith(
      provider.id,
      unchangedSecretProviderPayload,
    )
  })

  it('hands successful creation to an authorized edit route without a discard prompt', async () => {
    const page = await mountForm('/providers/new', [
      ...editorPermissions,
      'identity_provider.create.any',
    ])
    fillCreate(page.flow)
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    const created = { ...provider, name: 'Created' }
    api.createIdentityProvider.mockResolvedValueOnce({ data: created })
    api.getAdminIdentityProvider.mockResolvedValueOnce({ data: created })
    await page.flow.saveProvider()
    await flushUI()
    expect(page.router.currentRoute.value.name).toBe('admin-identity-provider-edit')
    expect(page.router.currentRoute.value.params.provider_id).toBe(provider.id)
    expect(page.flow.form.name).toBe('Created')
    expect(page.flow.form.client_secret).toBe('')
    expect(page.flow.hasChanges.value).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
    expect(api.createIdentityProvider).toHaveBeenCalledTimes(1)
  })

  it.each(['blocked', 'error'] as const)(
    'never offers duplicate creation after %s route handoff',
    async (mode) => {
      const page = await mountForm('/providers/new', [
        ...editorPermissions,
        'identity_provider.create.any',
      ])
      fillCreate(page.flow)
      api.createIdentityProvider.mockResolvedValueOnce({ data: provider })
      const removeGuard = page.router.beforeEach(() => {
        if (mode === 'error') throw new Error('route failed')
        return false
      })
      page.router.onError(() => {})
      await page.flow.saveProvider()
      expect(page.flow.createdProviderId.value).toBe(provider.id)
      expect(page.flow.form.client_secret).toBe('')
      expect(page.flow.saving.value).toBe(false)
      expect(page.flow.hasChanges.value).toBe(false)
      await page.flow.saveProvider()
      expect(api.createIdentityProvider).toHaveBeenCalledTimes(1)
      expect(ElMessage.success).toHaveBeenCalledExactlyOnceWith('提供方已添加')
      expect(ElMessage.error).not.toHaveBeenCalled()
      expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith(
        '提供方已添加，但未能打开编辑页，请从列表核对',
      )
      removeGuard()
    },
  )

  it('does not attempt an unauthorized edit handoff for a create-only actor', async () => {
    const page = await mountForm('/providers/new', ['identity_provider.create.any'])
    fillCreate(page.flow)
    api.createIdentityProvider.mockResolvedValueOnce({ data: provider })
    await page.flow.saveProvider()
    expect(page.router.currentRoute.value.name).toBe('admin-identity-provider-create')
    expect(page.flow.createdProviderId.value).toBe(provider.id)
    expect(page.flow.canEditCreated.value).toBe(false)
    expect(page.flow.form.client_secret).toBe('')
    await page.flow.openCreated()
    await page.flow.saveProvider()
    expect(api.getAdminIdentityProvider).not.toHaveBeenCalled()
    expect(api.createIdentityProvider).toHaveBeenCalledTimes(1)
  })

  it.each(['actor', 'generation', 'permission'] as const)(
    'invalidates pending writes on %s changes',
    async (change) => {
      const page = await mountForm()
      page.flow.form.name = 'Old draft'
      page.flow.form.client_secret = 'old-secret'
      const old = deferred<{ data: typeof provider }>()
      api.updateIdentityProvider.mockReturnValueOnce(old.promise)
      const save = page.flow.saveProvider()
      if (change === 'actor') page.session.user = actor('other-user', editorPermissions)
      if (change === 'generation') page.session.generation++
      if (change === 'permission') page.session.user!.permissions = ['identity_provider.read.any']
      await flushUI()
      expect(page.flow.form.client_secret).toBe('')
      expect(page.flow.form.name).toBe(change === 'permission' ? '' : provider.name)
      old.resolve({ data: { ...provider, name: 'Late old write' } })
      await save
      expect(page.flow.form.name).toBe(change === 'permission' ? '' : provider.name)
      expect(ElMessage.success).not.toHaveBeenCalled()
      expect(page.flow.saving.value).toBe(false)
      if (change === 'permission') {
        expect(page.flow.allowed.value).toBe(false)
        expect(page.flow.ready.value).toBe(false)
      }
    },
  )

  it('does not let an old write unlock a new operation after same-user relogin', async () => {
    const page = await mountForm()
    const old = deferred<{ data: typeof provider }>()
    const fresh = deferred<{ data: typeof provider }>()
    api.updateIdentityProvider.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    page.flow.form.name = 'Old'
    const previous = page.flow.saveProvider()
    page.session.generation++
    await flushUI()
    page.flow.form.name = 'New'
    const next = page.flow.saveProvider()
    old.resolve({ data: { ...provider, name: 'Old' } })
    await previous
    expect(page.flow.saving.value).toBe(true)
    expect(page.flow.form.name).toBe('New')
    fresh.resolve({ data: { ...provider, name: 'New' } })
    await next
    expect(page.flow.saving.value).toBe(false)
    expect(page.flow.hasChanges.value).toBe(false)
    expect(ElMessage.success).toHaveBeenCalledTimes(1)
  })

  it('clears secrets on unmount and ignores pending results', async () => {
    const page = await mountForm()
    page.flow.form.client_secret = 'pending-secret'
    const request = deferred<{ data: typeof provider }>()
    api.updateIdentityProvider.mockReturnValueOnce(request.promise)
    const save = page.flow.saveProvider()
    page.unmount()
    expect(page.flow.form).toEqual(emptyIdentityProviderForm())
    expect(unload()).toBe(false)
    request.resolve({ data: provider })
    await save
    expect(ElMessage.success).not.toHaveBeenCalled()
  })
})

function actor(id: string, permissions: string[]) {
  return { id, permissions } as unknown as User
}

async function mountForm(path = `/providers/${provider.id}/edit`, permissions = editorPermissions) {
  let flow!: ReturnType<typeof useIdentityProviderForm>
  const component = defineComponent({
    setup() {
      flow = useIdentityProviderForm()
      return () => h('div')
    },
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { render: () => h('div') } },
      { path: '/other', component: { render: () => h('div') } },
      {
        path: '/admin/identity-providers',
        name: 'admin-identity-providers',
        component: { render: () => h('div') },
      },
      { path: '/providers/new', name: 'admin-identity-provider-create', component },
      { path: '/providers/:provider_id/edit', name: 'admin-identity-provider-edit', component },
    ],
  })
  const pinia = createPinia()
  const app = createApp({ render: () => h(RouterView) })
  app.use(pinia)
  app.use(router)
  const session = useSessionStore(pinia)
  session.user = actor('user-1', permissions)
  await router.push(path)
  await router.isReady()
  const host = document.createElement('div')
  document.body.appendChild(host)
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
  return { flow, router, session, unmount }
}

function fillCreate(flow: ReturnType<typeof useIdentityProviderForm>) {
  Object.assign(flow.form, createDraft)
}

function unload() {
  return !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

async function flushUI() {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
}
