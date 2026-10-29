import { createApp, defineComponent, h, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, isNavigationFailure, RouterView } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OAuthClient } from '@/api/oauth'
import type { User } from '@/api/types'
import { useSessionStore } from '@/stores/session'
import { leaveConfirmation } from '@/composables/__tests__/fixtures/unsavedChangesCases'
import { useOAuthAppForm } from '../useOAuthAppForm'
import { emptyOAuthAppForm } from '../oauthAppFormState'
import {
  appEditorPermissions,
  client,
  createdAppPayload,
  editableClient,
  profileEvent,
  knownWriteFailure,
  profileReadPermission,
  updatedAppPayload,
} from './fixtures/oauthApplications'

const api = vi.hoisted(() => ({
  createOAuthApp: vi.fn(),
  deleteOAuthApp: vi.fn(),
  getOAuthApp: vi.fn(),
  getOAuthWebhookEventCatalog: vi.fn(),
  getPermissionCatalog: vi.fn(),
  rotateOAuthSecret: vi.fn(),
  submitOAuthAppReview: vi.fn(),
  updateOAuthApp: vi.fn(),
}))
vi.mock('@/api/oauth', () => api)

const cleanup: Array<() => void> = []
beforeEach(() => {
  vi.resetAllMocks()
  api.getOAuthApp.mockResolvedValue({ data: editableClient })
  api.getPermissionCatalog.mockResolvedValue({ data: { permissions: [profileReadPermission] } })
  api.getOAuthWebhookEventCatalog.mockResolvedValue({ data: { events: [profileEvent] } })
  api.rotateOAuthSecret.mockResolvedValue({
    data: { ...editableClient, client_secret: 'first-secret' },
  })
  vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessage, 'error').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessage, 'warning').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessageBox, 'close').mockImplementation(() => {})
})
afterEach(() =>
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose()),
)

describe('OAuth application explicit form and independent commands', () => {
  it('starts with a confirmed baseline and keeps copy-only secrets out of dirty state', async () => {
    const page = await mountForm()
    expect(page.flow.ready.value).toBe(true)
    expect(page.flow.hasChanges.value).toBe(false)
    expect(page.flow.form.name).toBe(editableClient.name)
    expect(page.flow.form.webhook_endpoints).toEqual([
      {
        key: 'wh_1',
        id: 'wh_1',
        url: 'https://hooks.example/events',
        enabled: true,
        events: ['profile.updated'],
      },
    ])
    expect(page.flow.primaryLabel.value).toBe('重新提交审核')
    await page.flow.rotateSecret()
    expect(page.flow.clientSecret.value).toBe('first-secret')
    expect(page.flow.app.value).not.toHaveProperty('client_secret')
    expect(page.flow.form).not.toHaveProperty('client_secret')
    expect(page.flow.hasChanges.value).toBe(false)
    expect(unload()).toBe(false)
  })

  it('does not expose a blank editable form on read failure and deduplicates retry', async () => {
    api.getOAuthApp.mockRejectedValueOnce(new Error('read failed'))
    const page = await mountForm()
    expect(page.flow.ready.value).toBe(false)
    expect(page.flow.loadError.value).toBe('read failed')
    await page.flow.save(true)
    await page.flow.deleteApp()
    expect(api.updateOAuthApp).not.toHaveBeenCalled()
    expect(api.deleteOAuthApp).not.toHaveBeenCalled()
    await Promise.all([page.flow.load(), page.flow.load()])
    expect(api.getOAuthApp).toHaveBeenCalledTimes(2)
    expect(page.flow.ready.value).toBe(true)
    expect(page.flow.loadError.value).toBe('')
    expect(page.flow.hasChanges.value).toBe(false)
  })

  it.each([['oauth_app.read.owned'], ['oauth_app.update.owned'], ['oauth_app.delete.owned']])(
    'requires complete page capabilities for an edit target: %s',
    async (permission) => {
      const page = await mountForm(undefined, [permission])
      expect(page.flow.allowed.value).toBe(false)
      expect(page.flow.ready.value).toBe(false)
      expect(api.getOAuthApp).not.toHaveBeenCalled()
      expect(api.getPermissionCatalog).not.toHaveBeenCalled()
      await page.flow.save(true)
      await page.flow.rotateSecret()
      await page.flow.deleteApp()
      expect(api.updateOAuthApp).not.toHaveBeenCalled()
      expect(api.rotateOAuthSecret).not.toHaveBeenCalled()
      expect(api.deleteOAuthApp).not.toHaveBeenCalled()
    },
  )

  it.each([
    { ...editableClient, owner_user_id: 'other-user' },
    { ...editableClient, client_id: 'other-client' },
  ])('rejects a read result with an unexpected owner or target', async (response) => {
    api.getOAuthApp.mockResolvedValueOnce({ data: response })
    const page = await mountForm()
    expect(page.flow.ready.value).toBe(false)
    expect(page.flow.loadError.value).toBe('当前应用不属于此账号或与请求目标不一致')
    expect(page.flow.app.value).toBeNull()
    await page.flow.save(true)
    await page.flow.deleteApp()
    expect(api.updateOAuthApp).not.toHaveBeenCalled()
    expect(api.deleteOAuthApp).not.toHaveBeenCalled()
  })

  it('distinguishes ordinary navigation from explicit cancellation', async () => {
    const page = await mountForm()
    await page.flow.rotateSecret()
    page.flow.form.name = 'Draft'
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
    expect(unload()).toBe(true)
    await page.flow.backToList()
    expect(page.router.currentRoute.value.params.client_id).toBe(client.client_id)
    expect(confirm).toHaveBeenCalledExactlyOnceWith(...leaveConfirmation)
    expect(page.flow.form.name).toBe('Draft')
    expect(page.flow.clientSecret.value).toBe('first-secret')
    confirm.mockClear()
    await page.flow.cancel()
    expect(page.router.currentRoute.value.name).toBe('dashboard-oauth')
    expect(page.flow.clientSecret.value).toBe('')
    expect(page.flow.form).toEqual(emptyOAuthAppForm())
    expect(unload()).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
  })

  it('retains drafts when a later navigation guard aborts an accepted leave', async () => {
    const page = await mountForm()
    page.flow.form.description = 'Draft description'
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm')
    page.router.beforeEach(() => false)
    await page.router.push('/other')
    expect(page.flow.form.description).toBe('Draft description')
    expect(page.flow.hasChanges.value).toBe(true)
  })

  it('blocks independent rotation and deletion while any form draft exists', async () => {
    const page = await mountForm()
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    page.flow.updateEndpoint(0, { enabled: false })
    expect(page.flow.hasChanges.value).toBe(true)
    await page.flow.rotateSecret()
    await page.flow.deleteApp()
    expect(confirm).not.toHaveBeenCalled()
    expect(api.rotateOAuthSecret).not.toHaveBeenCalled()
    expect(api.deleteOAuthApp).not.toHaveBeenCalled()
    expect(ElMessage.warning).toHaveBeenCalledTimes(2)
    expect(ElMessage.warning).toHaveBeenLastCalledWith('请先保存修改或取消编辑，再执行此操作')
    page.flow.updateEndpoint(0, { enabled: true })
    expect(page.flow.hasChanges.value).toBe(false)
  })

  it('keeps fields and previously revealed secrets on save or rotation failure', async () => {
    const page = await mountForm()
    await page.flow.rotateSecret()
    expect(page.onSecretRotated).toHaveBeenCalledTimes(1)
    api.rotateOAuthSecret.mockRejectedValueOnce(knownWriteFailure('rotate failed'))
    await page.flow.rotateSecret()
    expect(page.onSecretRotated).toHaveBeenCalledTimes(1)
    expect(page.flow.clientSecret.value).toBe('first-secret')
    page.flow.form.name = ' Updated app '
    api.updateOAuthApp.mockRejectedValueOnce(knownWriteFailure('save failed'))
    await page.flow.save(false)
    expect(api.updateOAuthApp).toHaveBeenCalledExactlyOnceWith(client.client_id, updatedAppPayload)
    expect(page.flow.form.name).toBe(' Updated app ')
    expect(page.flow.hasChanges.value).toBe(true)
    expect(page.flow.clientSecret.value).toBe('first-secret')
    expect(page.flow.busy.value).toBe(false)
    expect(ElMessage.error).toHaveBeenNthCalledWith(1, 'rotate failed')
    expect(ElMessage.error).toHaveBeenNthCalledWith(2, 'save failed')
  })

  it('records a successful save before review failure and retries review without repeating PATCH', async () => {
    const page = await mountForm()
    page.flow.form.name = ' Updated app '
    const acknowledged: OAuthClient = {
      ...editableClient,
      name: 'Updated app',
      client_secret: 'created-client-secret',
      webhook_endpoints: editableClient.webhook_endpoints.map((endpoint) => ({
        ...endpoint,
        signing_secret: 'endpoint-secret',
      })),
    }
    api.updateOAuthApp.mockResolvedValueOnce({ data: acknowledged })
    api.submitOAuthAppReview.mockRejectedValueOnce(knownWriteFailure('review failed'))
    await page.flow.save(true)
    expect(api.updateOAuthApp).toHaveBeenCalledExactlyOnceWith(client.client_id, updatedAppPayload)
    expect(api.submitOAuthAppReview).toHaveBeenCalledExactlyOnceWith(client.client_id)
    expect(page.flow.app.value?.name).toBe('Updated app')
    expect(page.flow.form.name).toBe('Updated app')
    expect(page.flow.hasChanges.value).toBe(false)
    expect(page.flow.primaryLabel.value).toBe('重新提交审核')
    expect(page.flow.clientSecret.value).toBe('created-client-secret')
    expect(page.flow.visibleEndpointSecrets.value).toEqual([
      { id: 'wh_1', secret: 'endpoint-secret', url: 'https://hooks.example/events' },
    ])
    expect(page.flow.app.value?.webhook_endpoints[0]).not.toHaveProperty('signing_secret')
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith(
      '应用已保存，但重新提交审核失败：review failed',
    )
    api.submitOAuthAppReview.mockResolvedValueOnce({
      data: { ...editableClient, name: 'Updated app', status: 'pending' },
    })
    await page.flow.save(true)
    expect(api.updateOAuthApp).toHaveBeenCalledTimes(1)
    expect(api.submitOAuthAppReview).toHaveBeenCalledTimes(2)
    expect(page.flow.app.value?.status).toBe('pending')
    expect(page.flow.clientSecret.value).toBe('created-client-secret')
    expect(page.flow.visibleEndpointSecrets.value[0]?.secret).toBe('endpoint-secret')
    expect(page.flow.hasChanges.value).toBe(false)
  })

  it('does not resubmit an update that the server already returned as pending', async () => {
    const page = await mountForm()
    page.flow.form.name = 'Updated app'
    api.updateOAuthApp.mockResolvedValueOnce({
      data: { ...editableClient, name: 'Updated app', status: 'pending' },
    })
    await page.flow.save(true)
    expect(api.updateOAuthApp).toHaveBeenCalledTimes(1)
    expect(api.submitOAuthAppReview).not.toHaveBeenCalled()
    await page.flow.save(false)
    await page.flow.save(true)
    expect(api.updateOAuthApp).toHaveBeenCalledTimes(1)
    expect(api.submitOAuthAppReview).not.toHaveBeenCalled()
  })

  it('reports an uncertain create result without retrying or clearing the draft', async () => {
    const page = await mountForm('/dashboard/oauth/apps/new')
    page.flow.form.name = 'Created app'
    api.createOAuthApp.mockRejectedValueOnce(new Error('Network Error'))
    await page.flow.save(true)
    expect(api.createOAuthApp).toHaveBeenCalledExactlyOnceWith(createdAppPayload)
    expect(page.flow.form.name).toBe('Created app')
    expect(page.flow.app.value).toBeNull()
    expect(page.flow.hasChanges.value).toBe(true)
    expect(page.flow.busy.value).toBe(false)
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith(
      'Network Error；未能确认写入结果，请核对后再重试',
    )
  })

  it('normalizes permission and event drafts but clears secret values only after confirmed changes', async () => {
    api.getPermissionCatalog.mockResolvedValueOnce({
      data: {
        permissions: [
          profileReadPermission,
          { ...profileReadPermission, code: 'profile.read.any', scope: 'server' },
        ],
      },
    })
    const serverEvent = {
      type: 'server.event',
      description: 'Server event',
      required_permissions: ['profile.read.any'],
      application_permission: 'profile.read.any',
    }
    api.getOAuthWebhookEventCatalog.mockResolvedValueOnce({
      data: { events: [profileEvent, serverEvent] },
    })
    const withServer = {
      ...editableClient,
      permissions: ['profile.read.owned', 'profile.read.any'],
      webhook_endpoints: [
        { ...editableClient.webhook_endpoints[0]!, events: ['profile.updated', 'server.event'] },
      ],
    }
    api.getOAuthApp.mockResolvedValueOnce({ data: withServer })
    const page = await mountForm()
    expect(page.flow.hasChanges.value).toBe(false)
    api.rotateOAuthSecret.mockResolvedValueOnce({
      data: {
        ...withServer,
        client_secret: 'old-key',
        webhook_endpoints: [
          { ...withServer.webhook_endpoints[0]!, signing_secret: 'endpoint-key' },
        ],
      },
    })
    await page.flow.rotateSecret()
    page.flow.form.client_type = 'public'
    expect(page.flow.form.permissions).toEqual(['profile.read.owned'])
    expect(page.flow.form.webhook_endpoints[0]?.events).toEqual(['profile.updated'])
    expect(page.flow.clientSecret.value).toBe('old-key')
    expect(page.flow.hasChanges.value).toBe(true)
    page.flow.removeEndpoint(0)
    api.updateOAuthApp.mockResolvedValueOnce({
      data: { ...editableClient, client_type: 'public', webhook_endpoints: [] },
    })
    await page.flow.save(false)
    expect(page.flow.clientSecret.value).toBe('')
    expect(page.flow.visibleEndpointSecrets.value).toEqual([])
    expect(page.flow.hasChanges.value).toBe(false)
  })

  it('submits unchanged confirmed data for review without issuing a metadata write', async () => {
    const page = await mountForm()
    api.submitOAuthAppReview.mockResolvedValueOnce({
      data: { ...editableClient, status: 'pending' },
    })
    await page.flow.save(false)
    expect(api.updateOAuthApp).not.toHaveBeenCalled()
    await page.flow.save(true)
    expect(api.submitOAuthAppReview).toHaveBeenCalledExactlyOnceWith(client.client_id)
    expect(api.updateOAuthApp).not.toHaveBeenCalled()
  })

  it('holds one lock through metadata save and review, blocking all conflicting writes and exits', async () => {
    const page = await mountForm()
    page.flow.form.name = 'Updated app'
    const patch = deferred<{ data: OAuthClient }>()
    const review = deferred<{ data: OAuthClient }>()
    api.updateOAuthApp.mockReturnValueOnce(patch.promise)
    api.submitOAuthAppReview.mockReturnValueOnce(review.promise)
    const command = page.flow.save(true)
    await page.flow.save(true)
    await page.flow.rotateSecret()
    await page.flow.deleteApp()
    page.flow.addEndpoint()
    page.flow.updateEndpoint(0, { enabled: false })
    page.flow.removeEndpoint(0)
    await page.flow.cancel()
    expect(page.flow.form.webhook_endpoints).toHaveLength(1)
    expect(page.flow.form.webhook_endpoints[0]?.enabled).toBe(true)
    expect(isNavigationFailure(await page.router.push('/other'))).toBe(true)
    expect(api.updateOAuthApp).toHaveBeenCalledTimes(1)
    expect(api.rotateOAuthSecret).not.toHaveBeenCalled()
    expect(api.deleteOAuthApp).not.toHaveBeenCalled()
    patch.resolve({ data: { ...editableClient, name: 'Updated app' } })
    await flushUI()
    expect(page.flow.hasChanges.value).toBe(false)
    expect(page.flow.busy.value).toBe(true)
    expect(unload()).toBe(true)
    review.resolve({ data: { ...editableClient, name: 'Updated app', status: 'pending' } })
    await command
    expect(page.flow.busy.value).toBe(false)
    expect(unload()).toBe(false)
  })

  it('preserves one-time secrets across authorized creation handoff without a redundant GET', async () => {
    const page = await mountForm('/dashboard/oauth/apps/new')
    page.flow.form.name = ' Created app '
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    api.createOAuthApp.mockResolvedValueOnce({
      data: { ...client, name: 'Created app', client_secret: 'one-time-secret' },
    })
    await page.flow.save(true)
    await flushUI()
    expect(api.createOAuthApp).toHaveBeenCalledExactlyOnceWith(createdAppPayload)
    expect(page.router.currentRoute.value.name).toBe('dashboard-oauth-app-edit')
    expect(page.flow.form.name).toBe('Created app')
    expect(page.flow.clientSecret.value).toBe('one-time-secret')
    expect(page.flow.hasChanges.value).toBe(false)
    expect(page.flow.canEditFields.value).toBe(true)
    expect(api.getOAuthApp).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('keeps acknowledged creation and its secret for a create-only actor without offering another POST', async () => {
    const page = await mountForm('/dashboard/oauth/apps/new', ['oauth_app.create.owned'])
    page.flow.form.name = 'Created app'
    api.createOAuthApp.mockResolvedValueOnce({
      data: { ...client, name: 'Created app', client_secret: 'one-time-secret' },
    })
    await page.flow.save(true)
    expect(page.router.currentRoute.value.name).toBe('dashboard-oauth-app-create')
    expect(page.flow.app.value?.client_id).toBe(client.client_id)
    expect(page.flow.clientSecret.value).toBe('one-time-secret')
    expect(page.flow.canEditFields.value).toBe(false)
    expect(page.flow.canEditCreated.value).toBe(false)
    await page.flow.save(true)
    await page.flow.openCreated()
    expect(api.createOAuthApp).toHaveBeenCalledTimes(1)
    expect(api.getOAuthApp).not.toHaveBeenCalled()
  })

  it.each(['blocked', 'error'] as const)(
    'does not misreport or repeat a created app after %s navigation',
    async (mode) => {
      const page = await mountForm('/dashboard/oauth/apps/new')
      page.flow.form.name = 'Created app'
      api.createOAuthApp.mockResolvedValueOnce({
        data: { ...client, client_secret: 'one-time-secret' },
      })
      blockNavigation(page, mode)
      await page.flow.save(true)
      expect(page.flow.app.value?.client_id).toBe(client.client_id)
      expect(page.flow.clientSecret.value).toBe('one-time-secret')
      expect(page.flow.hasChanges.value).toBe(false)
      await page.flow.save(true)
      expect(api.createOAuthApp).toHaveBeenCalledTimes(1)
      expect(ElMessage.error).not.toHaveBeenCalled()
      expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith(
        '应用已创建，但未能打开编辑页，请从应用列表核对',
      )
    },
  )

  it('takes the delete lock before confirmation, treats cancellation as cancellation and preserves secrets', async () => {
    const page = await mountForm()
    await page.flow.rotateSecret()
    const pending = deferred<'confirm'>()
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockReturnValueOnce(pending.promise)
    const command = page.flow.deleteApp()
    await page.flow.deleteApp()
    await page.flow.rotateSecret()
    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      '删除后应用、Webhook endpoints 和授权都会被清除，确认删除？',
      '删除应用',
    )
    expect(page.flow.deleting.value).toBe(true)
    expect(api.deleteOAuthApp).not.toHaveBeenCalled()
    pending.reject('cancel')
    await command
    expect(page.flow.clientSecret.value).toBe('first-secret')
    expect(page.flow.busy.value).toBe(false)
    expect(ElMessage.error).not.toHaveBeenCalled()
    expect(api.rotateOAuthSecret).toHaveBeenCalledTimes(1)
  })

  it('invalidates a pending delete confirmation when permission is revoked', async () => {
    const page = await mountForm()
    const pending = deferred<'confirm'>()
    vi.spyOn(ElMessageBox, 'confirm').mockReturnValueOnce(pending.promise)
    const command = page.flow.deleteApp()
    page.session.user!.permissions = ['oauth_app.read.owned', 'oauth_app.update.owned']
    await flushUI()
    expect(ElMessageBox.close).toHaveBeenCalledTimes(1)
    pending.resolve('confirm')
    await command
    expect(api.deleteOAuthApp).not.toHaveBeenCalled()
    expect(page.flow.busy.value).toBe(false)
    expect(page.flow.hasChanges.value).toBe(false)
  })

  it('does not report an unconfirmed write when deletion confirmation itself fails', async () => {
    const page = await mountForm()
    vi.spyOn(ElMessageBox, 'confirm').mockRejectedValueOnce(new Error('confirmation failed'))
    await page.flow.deleteApp()
    expect(api.deleteOAuthApp).not.toHaveBeenCalled()
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith('confirmation failed')
    expect(page.flow.busy.value).toBe(false)
    expect(page.flow.deleted.value).toBe(false)
  })

  it('preserves a draft on query and hash changes but guards an actual target switch', async () => {
    const page = await mountForm()
    await page.flow.rotateSecret()
    page.flow.form.name = 'Draft'
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
    await page.router.push(`/dashboard/oauth/apps/${client.client_id}/edit?tab=details#permissions`)
    expect(confirm).not.toHaveBeenCalled()
    expect(page.flow.form.name).toBe('Draft')
    expect(page.flow.clientSecret.value).toBe('first-secret')
    await page.router.push('/dashboard/oauth/apps/client-2/edit')
    expect(confirm).toHaveBeenCalledExactlyOnceWith(...leaveConfirmation)
    expect(page.flow.form.name).toBe('Draft')
    expect(api.getOAuthApp).toHaveBeenCalledTimes(1)
    confirm.mockResolvedValueOnce('confirm')
    api.getOAuthApp.mockResolvedValueOnce({
      data: { ...editableClient, client_id: 'client-2', name: 'Second' },
    })
    await page.router.push('/dashboard/oauth/apps/client-2/edit')
    await flushUI()
    expect(page.flow.form.name).toBe('Second')
    expect(page.flow.clientSecret.value).toBe('')
    expect(page.flow.hasChanges.value).toBe(false)
  })

  it.each(['blocked', 'error'] as const)(
    'records successful deletion despite %s return navigation',
    async (mode) => {
      const page = await mountForm()
      await page.flow.rotateSecret()
      vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm')
      api.deleteOAuthApp.mockResolvedValueOnce({ data: undefined })
      blockNavigation(page, mode)
      await page.flow.deleteApp()
      expect(api.deleteOAuthApp).toHaveBeenCalledExactlyOnceWith(client.client_id)
      expect(page.flow.deleted.value).toBe(true)
      expect(page.flow.clientSecret.value).toBe('')
      expect(page.flow.hasChanges.value).toBe(false)
      expect(page.flow.busy.value).toBe(false)
      await page.flow.deleteApp()
      expect(api.deleteOAuthApp).toHaveBeenCalledTimes(1)
      expect(ElMessage.error).not.toHaveBeenCalled()
      expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith('应用已删除，但未能返回列表')
    },
  )

  it('keeps deletion failure separate from secret cleanup and allows deliberate retry', async () => {
    const page = await mountForm()
    await page.flow.rotateSecret()
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm')
    api.deleteOAuthApp.mockRejectedValueOnce(knownWriteFailure('delete failed'))
    await page.flow.deleteApp()
    expect(page.flow.deleted.value).toBe(false)
    expect(page.flow.clientSecret.value).toBe('first-secret')
    expect(page.flow.busy.value).toBe(false)
    expect(ElMessage.error).toHaveBeenCalledExactlyOnceWith('delete failed')
  })

  it('keeps a delete-only actor read-only and never sends update or rotation requests', async () => {
    const page = await mountForm(undefined, ['oauth_app.read.owned', 'oauth_app.delete.owned'])
    expect(page.flow.ready.value).toBe(true)
    expect(page.flow.canEditFields.value).toBe(false)
    await page.flow.save(true)
    await page.flow.rotateSecret()
    expect(api.updateOAuthApp).not.toHaveBeenCalled()
    expect(api.rotateOAuthSecret).not.toHaveBeenCalled()
  })

  it('ignores an old target read after accepted route reuse', async () => {
    const old = deferred<{ data: OAuthClient }>()
    api.getOAuthApp.mockReturnValueOnce(old.promise).mockResolvedValueOnce({
      data: { ...editableClient, client_id: 'client-2', name: 'Second app' },
    })
    const page = await mountForm()
    await page.router.push('/dashboard/oauth/apps/client-2/edit')
    await flushUI()
    expect(page.flow.form.name).toBe('Second app')
    old.resolve({ data: { ...editableClient, client_secret: 'old-secret' } })
    await flushUI()
    expect(page.flow.form.name).toBe('Second app')
    expect(page.flow.clientSecret.value).toBe('')
    expect(page.flow.loading.value).toBe(false)
  })

  it.each(['actor', 'generation', 'permission'] as const)(
    'discards old scope secrets and responses on %s change',
    async (change) => {
      const page = await mountForm()
      await page.flow.rotateSecret()
      const old = deferred<{ data: OAuthClient }>()
      api.rotateOAuthSecret.mockReturnValueOnce(old.promise)
      const command = page.flow.rotateSecret()
      expect(page.onSecretRotated).toHaveBeenCalledTimes(1)
      if (change === 'actor') {
        api.getOAuthApp.mockResolvedValueOnce({
          data: { ...editableClient, owner_user_id: 'user-2' },
        })
        page.session.user = actor('user-2', appEditorPermissions)
      }
      if (change === 'generation') page.session.generation++
      if (change === 'permission')
        page.session.user!.permissions = ['oauth_app.read.owned', 'oauth_app.delete.owned']
      await flushUI()
      expect(page.flow.clientSecret.value).toBe('')
      old.resolve({ data: { ...editableClient, client_secret: 'late-secret' } })
      await command
      expect(page.onSecretRotated).toHaveBeenCalledTimes(1)
      expect(page.flow.clientSecret.value).toBe('')
      expect(page.flow.busy.value).toBe(false)
      expect(ElMessage.success).toHaveBeenCalledTimes(1)
    },
  )

  it('does not let the old finally unlock a new same-user operation', async () => {
    const page = await mountForm()
    const old = deferred<{ data: OAuthClient }>()
    const fresh = deferred<{ data: OAuthClient }>()
    api.rotateOAuthSecret.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    const first = page.flow.rotateSecret()
    page.session.generation++
    await flushUI()
    const second = page.flow.rotateSecret()
    old.resolve({ data: { ...editableClient, client_secret: 'old-secret' } })
    await first
    expect(page.flow.busy.value).toBe(true)
    expect(page.flow.clientSecret.value).toBe('')
    fresh.resolve({ data: { ...editableClient, client_secret: 'new-secret' } })
    await second
    expect(page.flow.clientSecret.value).toBe('new-secret')
    expect(page.flow.busy.value).toBe(false)
  })

  it('cleans secrets, drafts and pending confirmation on unmount', async () => {
    const page = await mountForm()
    await page.flow.rotateSecret()
    const pending = deferred<'confirm'>()
    vi.spyOn(ElMessageBox, 'confirm').mockReturnValueOnce(pending.promise)
    const command = page.flow.deleteApp()
    page.unmount()
    expect(page.flow.clientSecret.value).toBe('')
    expect(page.flow.visibleEndpointSecrets.value).toEqual([])
    expect(page.flow.form).toEqual(emptyOAuthAppForm())
    expect(ElMessageBox.close).toHaveBeenCalledTimes(1)
    expect(unload()).toBe(false)
    pending.resolve('confirm')
    await command
    expect(api.deleteOAuthApp).not.toHaveBeenCalled()
  })
})

function actor(id: string, permissions: string[]) {
  return { id, permissions } as unknown as User
}

async function mountForm(
  path = `/dashboard/oauth/apps/${client.client_id}/edit`,
  permissions = appEditorPermissions,
) {
  let flow!: ReturnType<typeof useOAuthAppForm>
  const onSecretRotated = vi.fn()
  const component = defineComponent({
    setup() {
      flow = useOAuthAppForm({ onSecretRotated })
      return () => h('div')
    },
  })
  const blank = { render: () => h('div') }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: blank },
      { path: '/other', component: blank },
      { path: '/dashboard/oauth', name: 'dashboard-oauth', component: blank },
      { path: '/dashboard/oauth/apps/new', name: 'dashboard-oauth-app-create', component },
      {
        path: '/dashboard/oauth/apps/:client_id/edit',
        name: 'dashboard-oauth-app-edit',
        component,
      },
    ],
  })
  const app = createApp({ render: () => h(RouterView) })
  const pinia = createPinia()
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
    if (mounted) {
      mounted = false
      app.unmount()
      host.remove()
    }
  }
  cleanup.push(unmount)
  await flushUI()
  return { flow, router, session, unmount, onSecretRotated }
}

function blockNavigation(page: Awaited<ReturnType<typeof mountForm>>, mode: 'blocked' | 'error') {
  page.router.onError(() => {})
  page.router.beforeEach(() => {
    if (mode === 'error') throw new Error('route failed')
    return false
  })
}

function unload() {
  return !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}
async function flushUI() {
  await new Promise((done) => setTimeout(done, 0))
  await nextTick()
}
