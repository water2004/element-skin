import { createApp, h, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import fixtures from '../../../../../../testdata/password-policy.json'
import AdminUserList from '../AdminUserList.vue'
import { deferred } from '@/components/dashboard/roles/__tests__/roleFlowHarness'
import { clock } from './fixtures/userCommandFlows'

const mocks = vi.hoisted(() => ({
  getUsers: vi.fn(),
  getUser: vi.fn(),
  getUserProfiles: vi.fn(),
  getUserPermissions: vi.fn(),
  grantUserRole: vi.fn(),
  revokeUserRole: vi.fn(),
  transferProtectedSubject: vi.fn(),
  setUserPermissionOverride: vi.fn(),
  clearUserPermissionOverride: vi.fn(),
  deleteUser: vi.fn(),
  banUser: vi.fn(),
  unbanUser: vi.fn(),
  resetUserPassword: vi.fn(),
}))
vi.mock('@/api/admin/users', () => mocks)
vi.mock('@/composables/useAvatar', () => ({ getAvatarForHash: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getUsers.mockResolvedValue({
    data: { items: [], has_next: false, next_cursor: '', page_size: 15 },
  })
  mocks.resetUserPassword.mockResolvedValue({ data: null })
  mocks.getUser.mockResolvedValue({ data: { id: 'password-user', email: 'reset@example.com' } })
  mocks.getUserPermissions.mockResolvedValue({
    data: {
      roles: [],
      protected: false,
      effective_permissions: [],
      overrides: [],
      catalog: { roles: [], permissions: [] },
    },
  })
  mocks.getUserProfiles.mockResolvedValue({
    data: { items: [], has_next: false, next_cursor: null, page_size: 20 },
  })
})

interface ResetSetup {
  currentUser: { id: string }
  resetPasswordForm: { new_password: string; confirm_password: string }
  resetPasswordDialogVisible: boolean
  resetting: boolean
  userDetailDialogVisible: boolean
  confirmResetPassword: () => Promise<void>
  showUserDetailDialog: (user: { id: string; email: string }) => Promise<void>
  showResetPasswordDialog: () => void
  banDialogVisible: boolean
  banDurationType: string
  banPresetDuration: number
  banCustomHours: number
  banReason: string
  showBanDialog: () => void
  confirmBanUser: () => Promise<void>
}

describe('administrator password reset', () => {
  it.each(['mask', 'escape'] as const)(
    'clears passwords on %s without closing the parent or asking',
    async (via) => {
      const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
      const mounted = await mountPage()
      try {
        mounted.setup.resetPasswordForm = {
          new_password: 'Draft-password',
          confirm_password: 'Draft-password',
        }
        await nextTick()
        await dismissChild('重置用户密码', via)
        expect(confirm).not.toHaveBeenCalled()
        expect(mounted.setup.resetPasswordDialogVisible).toBe(false)
        expect(mounted.setup.resetPasswordForm).toEqual({ new_password: '', confirm_password: '' })
        expect(mounted.setup.userDetailDialogVisible).toBe(true)
      } finally {
        mounted.unmount()
      }
    },
  )

  it.each(['mask', 'escape'] as const)(
    'clears the ban draft on %s and restores defaults on reopen',
    async (via) => {
      const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
      const mounted = await mountPage()
      try {
        mounted.setup.resetPasswordDialogVisible = false
        mounted.setup.showBanDialog()
        mounted.setup.banDurationType = 'custom'
        mounted.setup.banCustomHours = 48
        mounted.setup.banPresetDuration = 72
        mounted.setup.banReason = 'Draft ban reason'
        await nextTick()
        await dismissChild('设置封禁时长', via)
        expect(confirm).not.toHaveBeenCalled()
        expect(mocks.banUser).not.toHaveBeenCalled()
        expect(mounted.setup.banDialogVisible).toBe(false)
        expect(mounted.setup.userDetailDialogVisible).toBe(true)
        expect(mounted.setup.banReason).toBe('')
        expect(mounted.setup.banDurationType).toBe('preset')
        expect(mounted.setup.banPresetDuration).toBe(24)
        expect(mounted.setup.banCustomHours).toBe(24)
        mounted.setup.showBanDialog()
        await nextTick()
        expect(mounted.setup.banDialogVisible).toBe(true)
        expect(mounted.setup.banReason).toBe('')
        expect(mounted.setup.banPresetDuration).toBe(24)
      } finally {
        mounted.unmount()
      }
    },
  )

  it('keeps the ban draft and both layers open during the request', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(clock)
    const pending = deferred<{ data: { banned_until: number } }>()
    mocks.banUser.mockReturnValueOnce(pending.promise)
    const mounted = await mountPage()
    try {
      mounted.setup.resetPasswordDialogVisible = false
      mounted.setup.showBanDialog()
      mounted.setup.banReason = 'Draft ban reason'
      const request = mounted.setup.confirmBanUser()
      await nextTick()
      await dismissChild('设置封禁时长', 'mask')
      await dismissChild('设置封禁时长', 'escape')
      expect(mounted.setup.banDialogVisible).toBe(true)
      expect(mounted.setup.userDetailDialogVisible).toBe(true)
      expect(mounted.setup.banReason).toBe('Draft ban reason')
      expect(mocks.banUser).toHaveBeenCalledExactlyOnceWith('password-user', {
        banned_until: clock + 24 * 3600000,
        reason: 'Draft ban reason',
      })
      pending.resolve({ data: { banned_until: clock + 24 * 3600000 } })
      await request
      expect(mounted.setup.banDialogVisible).toBe(false)
      expect(mounted.setup.banReason).toBe('')
      expect(mounted.setup.userDetailDialogVisible).toBe(true)
    } finally {
      mounted.unmount()
    }
  })

  it('prevents both parent and child close while the password request is pending', async () => {
    const pending = deferred<{ data: null }>()
    mocks.resetUserPassword.mockReturnValueOnce(pending.promise)
    const mounted = await mountPage()
    try {
      mounted.setup.resetPasswordForm = {
        new_password: 'Draft-password',
        confirm_password: 'Draft-password',
      }
      const request = mounted.setup.confirmResetPassword()
      await nextTick()
      for (const close of document.querySelectorAll<HTMLButtonElement>('.el-dialog__headerbtn'))
        close.click()
      await dismissChild('重置用户密码', 'mask')
      await dismissChild('重置用户密码', 'escape')
      expect(mounted.setup.resetPasswordDialogVisible).toBe(true)
      expect(mounted.setup.userDetailDialogVisible).toBe(true)
      pending.resolve({ data: null })
      await request
      expect(mounted.setup.resetPasswordDialogVisible).toBe(false)
      expect(mounted.setup.userDetailDialogVisible).toBe(true)
      expect(mocks.resetUserPassword).toHaveBeenCalledExactlyOnceWith({
        user_id: 'password-user',
        new_password: 'Draft-password',
      })
    } finally {
      mounted.unmount()
    }
  })
  it.each(fixtures.filter((fixture) => fixture.entrypoint_test))('$name', async (fixture) => {
    if (fixture.password !== '' && fixture.basic_errors.length > 0) {
      mocks.resetUserPassword.mockRejectedValue({
        response: {
          data: {
            error: {
              object: 'password',
              operation: 'validate',
              reason: 'invalid',
              params: { rules: fixture.basic_errors },
            },
          },
        },
      })
    }
    const mounted = await mountPage()
    try {
      mounted.setup.resetPasswordForm = {
        new_password: fixture.password,
        confirm_password: fixture.password,
      }
      await mounted.setup.confirmResetPassword()
      const accepted = fixture.basic_errors.length === 0
      expect(mocks.resetUserPassword).toHaveBeenCalledTimes(fixture.password !== '' ? 1 : 0)
      expect(mounted.setup.resetPasswordDialogVisible).toBe(!accepted)
      expect(mounted.setup.resetting).toBe(false)
      if (fixture.password !== '') {
        expect(mocks.resetUserPassword).toHaveBeenCalledWith({
          user_id: 'password-user',
          new_password: fixture.password,
        })
      }
      if (!accepted) {
        expect(document.body.textContent).toContain(
          fixture.password === '' ? '请输入新密码' : '密码的UTF-8编码不能超过72字节',
        )
        expect(mounted.setup.resetPasswordForm.new_password).toBe(fixture.password)
      }
    } finally {
      mounted.unmount()
    }
  })

  it('shows the backend composition rejection and preserves the dialog input', async () => {
    const fixture = fixtures.find((fixture) => fixture.name === 'eight digits')!
    mocks.resetUserPassword.mockRejectedValue({
      response: {
        data: {
          error: {
            object: 'password',
            operation: 'validate',
            reason: 'invalid',
            params: { rules: fixture.strong_errors },
          },
        },
      },
    })
    const mounted = await mountPage()
    try {
      mounted.setup.resetPasswordForm = {
        new_password: fixture.password,
        confirm_password: fixture.password,
      }
      await mounted.setup.confirmResetPassword()
      expect(mocks.resetUserPassword).toHaveBeenCalledTimes(1)
      expect(document.body.textContent).toContain(
        '密码需包含小写字母、大写字母、数字、标点或符号中的至少三类',
      )
      expect(mounted.setup.resetPasswordDialogVisible).toBe(true)
      expect(mounted.setup.resetPasswordForm.new_password).toBe(fixture.password)
      expect(mounted.setup.resetting).toBe(false)
    } finally {
      mounted.unmount()
    }
  })
})

async function mountPage() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  session.user = {
    id: 'operator',
    email: 'operator@example.com',
    permissions: ['user.read.any', 'account.update.any', 'account.ban.any'],
  }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: AdminUserList }],
  })
  await router.push('/')
  const app = createApp({ render: () => h(RouterView) })
  app.use(pinia)
  app.use(router)
  app.use(ElementPlus)
  app.mount(host)
  await Promise.resolve()
  await nextTick()
  const page = app._instance?.subTree.component?.subTree.component
  const setup = page?.setupState as unknown as ResetSetup
  await setup.showUserDetailDialog({ id: 'password-user', email: 'reset@example.com' })
  setup.showResetPasswordDialog()
  return {
    setup,
    unmount() {
      ElMessage.closeAll()
      app.unmount()
      host.remove()
    },
  }
}

async function dismissChild(title: string, via: 'mask' | 'escape') {
  const child = Array.from(document.querySelectorAll<HTMLElement>('.el-dialog')).find((el) =>
    el.textContent?.includes(title),
  )!
  expect(child).toBeDefined()
  if (via === 'escape')
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    )
  else {
    const mask = child.closest<HTMLElement>('.el-overlay-dialog')!
    for (const type of ['mousedown', 'mouseup', 'click'])
      mask.dispatchEvent(new MouseEvent(type, { bubbles: true }))
  }
  for (let i = 0; i < 8; i++) await Promise.resolve()
  await nextTick()
}
