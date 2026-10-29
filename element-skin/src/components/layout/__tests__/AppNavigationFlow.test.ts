import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AppLayout from '@/components/AppLayout.vue'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { leaveConfirmation } from '@/composables/__tests__/fixtures/unsavedChangesCases'
import { navigationFlowUser, navigationGroups, navigationPaths } from './fixtures/navigationFlows'
import { headerMeasurements } from './fixtures/headerMeasurements'

vi.mock('@/api/me', () => ({ getMe: vi.fn(async () => ({ data: navigationFlowUser })) }))
vi.mock('@/api/public', () => ({ getPublicSettings: vi.fn(async () => ({ data: {} })) }))
vi.mock('@/composables/useAvatar', () => ({
  useAvatar: () => ({
    currentAvatarImg: ref(''),
    avatarHash: ref(null),
    isAvatarLoading: ref(false),
    initializeAvatar: vi.fn(),
  }),
}))
vi.mock('@/composables/useTheme', () => ({
  useTheme: () => ({ isDark: ref(false), initTheme: vi.fn(), toggleTheme: vi.fn() }),
}))
vi.mock('@/easter-eggs', () => ({
  cleanupEasterEgg: vi.fn(),
  installEasterEggDevTools: vi.fn(),
  refreshEasterEgg: vi.fn(),
  setServerEasterEggConfig: vi.fn(),
}))

const cleanup: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('innerWidth', headerMeasurements.desktop.viewport)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const dimensions = headerMeasurements.desktop
    if (this.classList.contains('layout-header') || this.classList.contains('layout-header-space'))
      return new DOMRect(0, 0, dimensions.header, 64)
    if (this.classList.contains('header-brand')) return new DOMRect(0, 0, dimensions.brandRight, 64)
    if (this.classList.contains('header-actions'))
      return new DOMRect(dimensions.actionsLeft, 0, dimensions.header - dimensions.actionsLeft, 64)
    if (this.classList.contains('el-menu')) return new DOMRect(0, 0, dimensions.nav, 64)
    return new DOMRect()
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  )
  vi.spyOn(ElMessage, 'warning').mockReturnValue({ close: vi.fn() })
})

afterEach(() => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function flush() {
  for (let index = 0; index < 8; index++) await nextTick()
}

async function mountNavigation(entry: string) {
  const draft = ref('')
  const dirty = ref(false)
  const busy = ref(false)
  const page = defineComponent({
    setup() {
      useUnsavedChangesGuard({ dirty, busy })
      return () =>
        h('input', {
          'aria-label': '页面草稿',
          value: draft.value,
        })
    },
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: navigationPaths.map((path) => ({ path, component: page })),
  })
  await router.push(entry)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(AppLayout, null, { default: () => h(RouterView) }) })
  app.use(createPinia()).use(router).use(ElementPlus).mount(host)
  cleanup.push(() => {
    app.unmount()
    host.remove()
  })
  await flush()
  return { host, router, draft, dirty, busy }
}

function group(host: HTMLElement, title: string) {
  const element = Array.from(host.querySelectorAll<HTMLElement>('.desktop-nav .el-sub-menu')).find(
    (item) => item.querySelector('.el-sub-menu__title')?.textContent?.includes(title),
  )
  expect(element, title).toBeDefined()
  return element!
}

function clickGroup(element: HTMLElement) {
  element.querySelector<HTMLElement>('.el-sub-menu__title')!.click()
}

function drawerItem(title: string) {
  const element = Array.from(
    document.querySelectorAll<HTMLElement>('.mobile-drawer .el-menu-item'),
  ).find((item) => item.textContent?.trim() === title)
  expect(element, title).toBeDefined()
  return element!
}

function drawerVisible() {
  const overlay = document
    .querySelector<HTMLElement>('.mobile-drawer')
    ?.closest<HTMLElement>('.el-overlay')
  return !!overlay && overlay.style.display !== 'none'
}

describe('navigation layers and guarded pages', () => {
  it.each(navigationGroups)(
    'enters $title collapsed and supports repeated title clicks',
    async ({ title, entry }) => {
      const { host } = await mountNavigation(entry)
      const menu = group(host, title)
      expect(menu.getAttribute('aria-expanded')).toBe('false')
      expect(menu.classList.contains('is-active')).toBe(true)
      for (const expanded of [true, false, true, false]) {
        clickGroup(menu)
        await flush()
        expect(menu.getAttribute('aria-expanded')).toBe(String(expanded))
        expect(menu.classList.contains('is-active')).toBe(true)
      }
    },
  )

  it('closes open groups on successful navigation and history return without losing active highlighting', async () => {
    const { host, router } = await mountNavigation('/admin/users')
    const content = group(host, '用户与内容')
    clickGroup(content)
    await flush()
    expect(content.getAttribute('aria-expanded')).toBe('true')
    await router.push('/admin/oauth-apps')
    await flush()
    expect(content.getAttribute('aria-expanded')).toBe('false')
    expect(group(host, '更多设置').classList.contains('is-active')).toBe(true)
    clickGroup(group(host, '更多设置'))
    await flush()
    router.back()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/admin/users'))
    await flush()
    expect(group(host, '更多设置').getAttribute('aria-expanded')).toBe('false')
    expect(content.classList.contains('is-active')).toBe(true)
    router.forward()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/admin/oauth-apps'))
    await flush()
    expect(group(host, '更多设置').getAttribute('aria-expanded')).toBe('false')
    expect(group(host, '更多设置').classList.contains('is-active')).toBe(true)
  })

  it('closes a group after selecting its current item and keeps title keyboard toggles usable', async () => {
    const page = await mountNavigation('/admin/users')
    const content = group(page.host, '用户与内容')
    for (const key of ['Enter', ' ']) {
      content.focus()
      content.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      await flush()
      expect(content.getAttribute('aria-expanded')).toBe('true')
      const current = Array.from(
        document.querySelectorAll<HTMLElement>('.el-menu--popup .el-menu-item'),
      ).find((item) => item.textContent?.trim() === '用户管理')!
      current.focus()
      current.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
      await flush()
      expect(content.getAttribute('aria-expanded')).toBe('false')
      expect(document.activeElement).toBe(content)
    }
    clickGroup(content)
    await flush()
    const current = Array.from(
      document.querySelectorAll<HTMLElement>('.el-menu--popup .el-menu-item'),
    ).find((item) => item.textContent?.trim() === '用户管理')!
    current.click()
    await flush()
    expect(content.getAttribute('aria-expanded')).toBe('false')
    expect(page.router.currentRoute.value.path).toBe('/admin/users')
    clickGroup(content)
    await flush()
    expect(content.getAttribute('aria-expanded')).toBe('true')
  })

  it('navigates from a popup item and keeps the new item active while its group stays closed', async () => {
    const { host, router } = await mountNavigation('/admin/users')
    const content = group(host, '用户与内容')
    clickGroup(content)
    await flush()
    const target = Array.from(
      document.querySelectorAll<HTMLElement>('.el-menu--popup .el-menu-item'),
    ).find((item) => item.textContent?.trim() === '材质管理')!
    target.click()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/admin/textures'))
    await flush()
    expect(target.classList.contains('is-active')).toBe(true)
    expect(content.getAttribute('aria-expanded')).toBe('false')
    expect(content.classList.contains('is-active')).toBe(true)
  })

  it('opens only on explicit activation, dismisses outside and supports popup arrow navigation', async () => {
    const { host, router } = await mountNavigation('/admin/users')
    const content = group(host, '用户与内容')
    content.dispatchEvent(new MouseEvent('mouseenter'))
    await new Promise((resolve) => setTimeout(resolve, 350))
    expect(content.getAttribute('aria-expanded')).toBe('false')
    content.focus()
    content.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await flush()
    const items = Array.from(
      document.querySelectorAll<HTMLElement>('[data-nav-child-of="admin-content-group"]'),
    )
    expect(content.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(items[0])
    items[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    await flush()
    expect(document.activeElement).toBe(items[items.length - 1])
    items[items.length - 1]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    )
    await flush()
    expect(document.activeElement).toBe(items[0])
    content.dispatchEvent(new MouseEvent('mouseleave'))
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    await flush()
    expect(content.getAttribute('aria-expanded')).toBe('false')
    clickGroup(content)
    await flush()
    expect(content.getAttribute('aria-expanded')).toBe('true')
    await router.push('/admin/users?panel=details#account')
    await flush()
    expect(content.getAttribute('aria-expanded')).toBe('false')
    expect(content.classList.contains('is-active')).toBe(true)
  })

  it('keeps the drawer and draft when page leave is cancelled, then closes only after accepted navigation', async () => {
    const page = await mountNavigation('/admin/users')
    page.draft.value = 'unsaved name'
    page.dirty.value = true
    let decision = Promise.withResolvers<'confirm'>()
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockImplementation(() => decision.promise)
    page.host.querySelector<HTMLButtonElement>('.mobile-menu-btn')!.click()
    await flush()
    expect(drawerVisible()).toBe(true)
    drawerItem('第三方应用').click()
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    expect(drawerVisible()).toBe(true)
    decision.reject('cancel')
    await flush()
    expect(page.router.currentRoute.value.path).toBe('/admin/users')
    expect(page.host.querySelector('input')!.value).toBe('unsaved name')
    expect(drawerVisible()).toBe(true)
    expect(confirm).toHaveBeenCalledExactlyOnceWith(...leaveConfirmation)
    decision = Promise.withResolvers<'confirm'>()
    drawerItem('第三方应用').click()
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(2))
    expect(drawerVisible()).toBe(true)
    decision.resolve('confirm')
    await vi.waitFor(() => expect(page.router.currentRoute.value.path).toBe('/admin/oauth-apps'))
    await vi.waitFor(() => expect(drawerVisible()).toBe(false))
  })

  it('returns Esc focus to the group containing the focused item when several groups are open', async () => {
    const { host } = await mountNavigation('/admin/users')
    const content = group(host, '用户与内容')
    const settings = group(host, '更多设置')
    clickGroup(content)
    clickGroup(settings)
    await flush()
    expect(content.getAttribute('aria-expanded')).toBe('true')
    expect(settings.getAttribute('aria-expanded')).toBe('true')
    const item = document.querySelector<HTMLElement>('[data-nav-child-of="admin-content-group"]')!
    item.focus()
    item.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    await flush()
    expect(content.getAttribute('aria-expanded')).toBe('false')
    expect(settings.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(content)
  })

  it('dismisses the drawer after choosing the current route without asking to discard', async () => {
    const page = await mountNavigation('/admin/users')
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    page.draft.value = 'same route draft'
    page.dirty.value = true
    page.host.querySelector<HTMLButtonElement>('.mobile-menu-btn')!.click()
    await flush()
    drawerItem('用户管理').click()
    await vi.waitFor(() => expect(drawerVisible()).toBe(false))
    expect(page.router.currentRoute.value.path).toBe('/admin/users')
    expect(page.host.querySelector('input')!.value).toBe('same route draft')
    expect(confirm).not.toHaveBeenCalled()
  })

  it('preserves the drawer and page after a navigation error and reports it once', async () => {
    const page = await mountNavigation('/admin/users')
    const error = new Error('route loading failed')
    const onError = vi.fn()
    page.router.onError(onError)
    page.router.beforeEach(() => {
      throw error
    })
    const message = vi.spyOn(ElMessage, 'error').mockReturnValue({ close: vi.fn() })
    page.host.querySelector<HTMLButtonElement>('.mobile-menu-btn')!.click()
    await flush()
    drawerItem('第三方应用').click()
    await vi.waitFor(() => expect(message).toHaveBeenCalledExactlyOnceWith('页面跳转失败，请重试'))
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      error,
      expect.objectContaining({ path: '/admin/oauth-apps' }),
      expect.objectContaining({ path: '/admin/users' }),
    )
    expect(page.router.currentRoute.value.path).toBe('/admin/users')
    expect(drawerVisible()).toBe(true)
  })

  it('closes a desktop popup before switching to narrow navigation without reopening on resize', async () => {
    const { host } = await mountNavigation('/admin/users')
    const content = group(host, '用户与内容')
    clickGroup(content)
    await flush()
    expect(content.getAttribute('aria-expanded')).toBe('true')
    vi.stubGlobal('innerWidth', headerMeasurements.mobile.viewport)
    window.dispatchEvent(new Event('resize'))
    await flush()
    expect(content.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('.desktop-nav')!.getAttribute('aria-hidden')).toBe('true')
    vi.stubGlobal('innerWidth', headerMeasurements.desktop.viewport)
    window.dispatchEvent(new Event('resize'))
    await flush()
    expect(host.querySelector('.desktop-nav')!.getAttribute('aria-hidden')).toBe('false')
    expect(content.getAttribute('aria-expanded')).toBe('false')
  })

  it('keeps a busy page and its drawer, and dismisses the navigation layer without discarding the page', async () => {
    const page = await mountNavigation('/admin/users')
    page.draft.value = 'pending write'
    page.dirty.value = true
    page.busy.value = true
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    const trigger = page.host.querySelector<HTMLButtonElement>('.mobile-menu-btn')!
    trigger.focus()
    trigger.click()
    await flush()
    drawerItem('第三方应用').click()
    await vi.waitFor(() => expect(ElMessage.warning).toHaveBeenCalledTimes(1))
    expect(page.router.currentRoute.value.path).toBe('/admin/users')
    expect(drawerVisible()).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
    expect(page.host.querySelector('input')!.value).toBe('pending write')
    document.querySelector<HTMLButtonElement>('.mobile-drawer .el-drawer__close-btn')!.click()
    await vi.waitFor(() => expect(drawerVisible()).toBe(false))
    expect(page.host.querySelector('input')!.value).toBe('pending write')
    expect(page.dirty.value).toBe(true)
    expect(page.busy.value).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
  })

  it.each(['Escape', 'mask'])(
    'dismisses only the drawer with %s and preserves unsaved fields',
    async (method) => {
      const page = await mountNavigation('/admin/users')
      page.dirty.value = true
      page.draft.value = 'keep on this page'
      const confirm = vi.spyOn(ElMessageBox, 'confirm')
      page.host.querySelector<HTMLButtonElement>('.mobile-menu-btn')!.click()
      await flush()
      expect(drawerVisible()).toBe(true)
      if (method === 'Escape') {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
        )
      } else {
        const mask = document.querySelector('.mobile-drawer')!.closest<HTMLElement>('.el-overlay')!
        for (const type of ['mousedown', 'mouseup', 'click']) {
          mask.dispatchEvent(new MouseEvent(type, { bubbles: true }))
        }
      }
      await vi.waitFor(() => expect(drawerVisible()).toBe(false))
      expect(page.router.currentRoute.value.path).toBe('/admin/users')
      expect(page.host.querySelector('input')!.value).toBe('keep on this page')
      expect(page.dirty.value).toBe(true)
      expect(confirm).not.toHaveBeenCalled()
    },
  )

  it('cancels only the top leave confirmation on Esc and returns focus to the unchanged drawer', async () => {
    const page = await mountNavigation('/admin/users')
    page.draft.value = 'keep this draft'
    page.dirty.value = true
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    page.host.querySelector<HTMLButtonElement>('.mobile-menu-btn')!.click()
    await flush()
    const target = drawerItem('第三方应用')
    target.focus()
    target.click()
    await vi.waitFor(() => expect(document.querySelector('.el-message-box')).not.toBeNull())
    await flush()
    expect(drawerVisible()).toBe(true)
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    )
    await vi.waitFor(() => expect(document.querySelector('.el-message-box')).toBeNull())
    await flush()
    expect(page.router.currentRoute.value.path).toBe('/admin/users')
    expect(page.host.querySelector('input')!.value).toBe('keep this draft')
    expect(drawerVisible()).toBe(true)
    expect(document.activeElement?.closest('.mobile-drawer')).not.toBeNull()
    expect(confirm).toHaveBeenCalledExactlyOnceWith(...leaveConfirmation)
  })
})
