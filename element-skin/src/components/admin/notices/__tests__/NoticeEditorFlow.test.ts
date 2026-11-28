import { createPinia } from 'pinia'
import { useSessionStore } from '@/stores/session'
import type { User } from '@/api/types'
import { dialogFlowPermissions } from '@/components/common/__tests__/fixtures/dialogFlows'
import { createApp, nextTick } from 'vue'
import ElementPlus from 'element-plus'
import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import AdminNotices from '../AdminNotices.vue'
import type { NoticeDraft } from '@/api/admin/notices'
import { expectedNoticeDraft } from '@/components/common/__tests__/fixtures/dialogFlows'
import { noticePreviewContent } from './fixtures/noticeContent'

const api = vi.hoisted(() => ({
  getAdminNotices: vi.fn(),
  createAdminNotice: vi.fn(),
  patchAdminNotice: vi.fn(),
  deleteAdminNotice: vi.fn(),
}))
vi.mock('@/api/admin/notices', () => api)
const styles = document.createElement('style')
const cleanup: Array<() => void> = []
let originalBodyClass = ''
let originalRootClass = ''
beforeAll(() => {
  styles.textContent = [
    'node_modules/element-plus/dist/index.css',
    'src/assets/styles/appearance.css',
    'src/assets/styles/tokens.css',
    'src/assets/styles/element-overrides.css',
  ]
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n')
  document.head.append(styles)
})
afterAll(() => styles.remove())
afterEach(async () => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  await settle(250)
  document.body.className = originalBodyClass
  document.documentElement.className = originalRootClass
})
async function settle(delay = 30) {
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, delay))
  await nextTick()
}
function button(root: ParentNode, label: string) {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
    (item) => item.textContent?.trim() === label,
  )!
}
function visibleDialogs() {
  return Array.from(document.querySelectorAll<HTMLElement>('.ui-dialog')).filter(
    (item) => item.closest<HTMLElement>('.el-overlay')?.style.display !== 'none',
  )
}

describe.each(['light', 'dark'])('%s notice step layout and scroll lock', (theme) => {
  it.each(['inline', 'detail'] as const)(
    'keeps the viewport locked and centered across %s content/settings switches',
    async (mode) => {
      originalBodyClass = document.body.className
      originalRootClass = document.documentElement.className
      document.documentElement.className = theme === 'dark' ? 'dark' : ''
      document.body.className = ''
      api.getAdminNotices.mockResolvedValue({
        data: { items: [], has_next: false, next_cursor: null, page_size: 20 },
      })
      const host = document.createElement('div')
      host.className = 'app-shell'
      document.body.append(host)
      const pinia = createPinia()
      const app = createApp(AdminNotices).use(pinia).use(ElementPlus)
      useSessionStore(pinia).user = { id: 'admin', permissions: [...dialogFlowPermissions] } as User
      app.mount(host)
      cleanup.push(() => {
        app.unmount()
        host.remove()
      })
      const page = app._instance?.setupState as unknown as {
        form: NoticeDraft
        openCreateDialog: () => void
      }
      page.openCreateDialog()
      Object.assign(page.form, structuredClone(expectedNoticeDraft), {
        display_mode: mode,
        content_markdown: noticePreviewContent.short,
      })
      await settle()
      const initial = visibleDialogs()[0]!
      expect(initial.classList.contains('is-align-center')).toBe(true)
      expect(document.body.classList.contains('el-popup-parent--hidden')).toBe(true)
      expect(getComputedStyle(document.documentElement).getPropertyValue('scrollbar-gutter')).toBe(
        'auto',
      )
      for (let index = 0; index < 2; index++) {
        button(visibleDialogs().at(-1)!, '下一步：发布设置').click()
        // 等待库的延迟解锁回调，不能只验证切步后的第一帧。
        await settle(250)
        expect(document.body.classList.contains('el-popup-parent--hidden')).toBe(true)
        expect(
          getComputedStyle(document.documentElement).getPropertyValue('scrollbar-gutter'),
        ).toBe('auto')
        const settings = visibleDialogs().at(-1)!
        expect(settings.classList.contains('is-align-center')).toBe(true)
        expect(settings).toBe(initial)
        button(settings, '返回编辑').click()
        await settle(250)
        expect(visibleDialogs()).toEqual([initial])
        expect(document.body.classList.contains('el-popup-parent--hidden')).toBe(true)
        expect(page.form.title).toBe(expectedNoticeDraft.title)
        expect(page.form.display_mode).toBe(mode)
      }
      button(initial, '取消').click()
      await settle(250)
      expect(visibleDialogs()).toEqual([])
      expect(document.body.classList.contains('el-popup-parent--hidden')).toBe(false)
      expect(getComputedStyle(document.documentElement).getPropertyValue('scrollbar-gutter')).toBe(
        'stable',
      )
      expect(api.createAdminNotice).not.toHaveBeenCalled()
      expect(api.patchAdminNotice).not.toHaveBeenCalled()
    },
  )
})
