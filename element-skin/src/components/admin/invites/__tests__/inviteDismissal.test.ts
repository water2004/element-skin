import { createApp, nextTick } from 'vue'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminInviteList from '../AdminInviteList.vue'
import { deferred } from '@/components/dashboard/roles/__tests__/roleFlowHarness'
import {
  inviteDraft,
  emptyInviteDraft,
  emptyInvites,
  createResult,
} from './fixtures/inviteDismissal'

const api = vi.hoisted(() => ({
  getAdminInvites: vi.fn(),
  createAdminInvite: vi.fn(),
  deleteAdminInvite: vi.fn(),
}))
vi.mock('@/api/admin/invites', () => api)

type Page = typeof inviteDraft & {
  inviteDialogVisible: boolean
  creating: boolean
  showInviteDialog: () => void
  confirmCreateInvite: () => Promise<void>
}
type Exit = 'mask' | 'escape' | 'cancel' | 'close'
const cleanup: Array<() => void> = []

beforeEach(() => {
  vi.clearAllMocks()
  api.getAdminInvites.mockReset().mockResolvedValue(structuredClone(emptyInvites))
  api.createAdminInvite.mockReset().mockResolvedValue(structuredClone(createResult))
  vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }))
  vi.spyOn(ElMessage, 'error').mockImplementation(() => ({ close: vi.fn() }))
})
afterEach(() => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  ElMessageBox.close()
})

async function flushUI() {
  for (let i = 0; i < 8; i++) await Promise.resolve()
  await nextTick()
}
async function mountPage() {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(AdminInviteList).use(ElementPlus)
  app.mount(host)
  cleanup.push(() => {
    app.unmount()
    host.remove()
  })
  const page = app._instance?.setupState as unknown as Page
  await flushUI()
  page.showInviteDialog()
  Object.assign(page, inviteDraft)
  await flushUI()
  return page
}
function dialog() {
  return Array.from(document.querySelectorAll<HTMLElement>('.el-dialog')).find((el) =>
    el.textContent?.includes('创建新邀请码'),
  )!
}
async function dismiss(via: Exit) {
  const current = dialog()
  if (via === 'escape')
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    )
  else if (via === 'mask') {
    const mask = current.closest<HTMLElement>('.el-overlay-dialog')!
    for (const type of ['mousedown', 'mouseup', 'click'])
      mask.dispatchEvent(new MouseEvent(type, { bubbles: true }))
  } else if (via === 'close')
    current.querySelector<HTMLButtonElement>('.el-dialog__headerbtn')!.click()
  else
    Array.from(current.querySelectorAll<HTMLButtonElement>('button'))
      .find((el) => el.textContent?.trim() === '取消')!
      .click()
  await flushUI()
}
function expectClean(page: Page) {
  for (const [field, value] of Object.entries(emptyInviteDraft))
    expect(page[field as keyof typeof emptyInviteDraft], field).toBe(value)
}

describe('administrator invite dismissal', () => {
  it.each(['mask', 'escape', 'cancel', 'close'] as const)(
    'clears immediately on %s without a discard prompt or write',
    async (via) => {
      const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
      const page = await mountPage()
      await dismiss(via)
      expect(page.inviteDialogVisible).toBe(false)
      expectClean(page)
      expect(confirm).not.toHaveBeenCalled()
      expect(api.createAdminInvite).not.toHaveBeenCalled()
      page.showInviteDialog()
      await flushUI()
      expect(page.inviteDialogVisible).toBe(true)
      expect(page.inviteMode).toBe('auto')
      expect(page.customInviteCode).toBe('')
      expect(page.inviteNote).toBe('')
      expect(page.inviteUsesMode).toBe('limited')
      expect(page.inviteUses).toBe(1)
      expect(page.previewInviteCode).toMatch(/^[0-9A-Z]{16}$/)
    },
  )

  it('blocks all dismissal during creation, deduplicates the write, and clears on success', async () => {
    const pending = deferred<typeof createResult>()
    api.createAdminInvite.mockReturnValueOnce(pending.promise)
    const page = await mountPage()
    const request = page.confirmCreateInvite()
    await flushUI()
    for (const via of ['mask', 'escape', 'cancel', 'close'] as const) await dismiss(via)
    await page.confirmCreateInvite()
    expect(page.inviteDialogVisible).toBe(true)
    expect(page.inviteNote).toBe(inviteDraft.inviteNote)
    expect(api.createAdminInvite).toHaveBeenCalledExactlyOnceWith({
      code: inviteDraft.customInviteCode,
      note: inviteDraft.inviteNote,
      total_uses: null,
    })
    pending.resolve(structuredClone(createResult))
    await request
    expect(page.inviteDialogVisible).toBe(false)
    expectClean(page)
  })

  it('preserves the draft on a known failure and clears it on the next dismissal', async () => {
    api.createAdminInvite.mockRejectedValueOnce({ response: { status: 403 } })
    const page = await mountPage()
    await page.confirmCreateInvite()
    expect(page.inviteDialogVisible).toBe(true)
    expect(page.creating).toBe(false)
    for (const [field, value] of Object.entries(inviteDraft))
      expect(page[field as keyof typeof inviteDraft], field).toBe(value)
    expect(api.createAdminInvite).toHaveBeenCalledTimes(1)
    expect(ElMessage.error).toHaveBeenCalledTimes(1)
    await dismiss('mask')
    expectClean(page)
  })
})
