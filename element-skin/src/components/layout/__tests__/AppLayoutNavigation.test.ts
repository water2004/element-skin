import { createApp, computed, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import ElementPlus from 'element-plus'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { compileStyle, parse } from '@vue/compiler-sfc'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import AppLayout from '@/components/AppLayout.vue'
import { applyPageAppearance } from '@/storage/appearance'
import {
  headerMeasurements,
  viewportCases,
  type HeaderMeasurements,
} from './fixtures/headerMeasurements'
import { headerAccountLinks, headerSessions } from './fixtures/headerSessions'
import type { AccountLink } from '@/components/layout/appNavigation'

const mocks = vi.hoisted(() => ({ useAppLayoutState: vi.fn() }))
vi.mock('@/components/layout/useAppLayoutState', () => mocks)

class TestResizeObserver {
  static instances: TestResizeObserver[] = []
  readonly elements = new Set<Element>()
  readonly observe = vi.fn((element: Element) => this.elements.add(element))
  readonly unobserve = vi.fn((element: Element) => this.elements.delete(element))
  readonly disconnect = vi.fn(() => this.elements.clear())

  constructor(readonly callback: ResizeObserverCallback) {
    TestResizeObserver.instances.push(this)
  }

  resize(element: Element) {
    expect(this.elements.has(element)).toBe(true)
    this.callback([], this as unknown as ResizeObserver)
  }
}

let measurements: HeaderMeasurements = headerMeasurements.desktop
const mountedLayouts: Array<() => void> = []
const styles = document.createElement('style')
let originalRootClasses = ''
let originalBodyClasses = ''

beforeAll(() => {
  const filename = path.join(process.cwd(), 'src/components/AppLayout.vue')
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename })
  const id = (AppLayout as { __scopeId?: string }).__scopeId
  if (!id) throw new Error('Missing AppLayout scope ID')
  const componentStyles = descriptor.styles.map((block) => {
    const result = compileStyle({ source: block.content, filename, id, scoped: block.scoped })
    if (result.errors.length) throw result.errors[0]
    return result.code
  })
  styles.textContent = [
    readFileSync(path.join(process.cwd(), 'src/assets/styles/appearance.css'), 'utf8'),
    readFileSync(path.join(process.cwd(), 'src/assets/styles/tokens.css'), 'utf8'),
    readFileSync(path.join(process.cwd(), 'src/assets/styles/element-overrides.css'), 'utf8'),
    ...componentStyles,
  ].join('\n')
  document.head.append(styles)
})

afterAll(() => styles.remove())

beforeEach(() => {
  originalRootClasses = document.documentElement.className
  originalBodyClasses = document.body.className
  vi.clearAllMocks()
  TestResizeObserver.instances = []
  vi.stubGlobal('ResizeObserver', TestResizeObserver)
  vi.stubGlobal('innerWidth', headerMeasurements.desktop.viewport)
  measurements = headerMeasurements.desktop
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains('layout-header') || this.classList.contains('layout-header-space'))
      return rectangle(0, measurements.header)
    if (this.classList.contains('header-brand')) return rectangle(0, measurements.brandRight)
    if (this.classList.contains('header-actions'))
      return rectangle(measurements.actionsLeft, measurements.header - measurements.actionsLeft)
    if (this.classList.contains('desktop-nav') || this.classList.contains('el-menu'))
      return rectangle((measurements.header - measurements.nav) / 2, measurements.nav)
    return rectangle(0, 0)
  })
})

afterEach(() => {
  for (const unmount of mountedLayouts.splice(0)) unmount()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.documentElement.className = originalRootClasses
  document.body.className = originalBodyClasses
})

describe('responsive navigation lifecycle', () => {
  it('keeps a viewport header and flow placeholder through scrolling, locking and home transitions', async () => {
    const mounted = await mountLayout('/notifications')
    const header = mounted.host.querySelector<HTMLElement>('.layout-header-wrap')!
    const space = mounted.host.querySelector<HTMLElement>('.layout-header-space')!
    expect(getComputedStyle(header).position).toBe('fixed')
    expect(getComputedStyle(header).top).toBe('0px')
    expect(space.style.getPropertyValue('--layout-header-width')).toBe('1200px')
    const { observer, elements } = navigation(mounted.host)
    for (const scroll of [0, 500, 1500]) {
      vi.stubGlobal('scrollY', scroll)
      document.body.classList.add('el-popup-parent--hidden')
      observer.resize(elements[4]!)
      await flushLayout()
      expect(getComputedStyle(header).position).toBe('fixed')
      expect(getComputedStyle(header).top).toBe('0px')
      expect(space.style.getPropertyValue('--layout-header-width')).toBe('1200px')
      document.body.classList.remove('el-popup-parent--hidden')
    }
    measurements = headerMeasurements.mobile
    observer.resize(elements[4]!)
    await flushLayout()
    expect(space.style.getPropertyValue('--layout-header-width')).toBe('360px')
    await mounted.router.push('/')
    await flushLayout()
    expect(mounted.host.querySelector('.layout-header-wrap')).toBe(header)
    expect(getComputedStyle(header).position).toBe('relative')
    await mounted.router.push('/login')
    await flushLayout()
    expect(mounted.host.querySelector('.layout-header-space')).toBeNull()
  })
  it.each(viewportCases)(
    'keeps the reserved navigation width across home and operation pages at $label',
    async ({ measurements: viewport, visible }) => {
      measurements = viewport
      vi.stubGlobal('innerWidth', viewport.viewport)
      const mounted = await mountLayout('/')
      const nav = mounted.host.querySelector('.desktop-nav')

      for (const route of ['/', '/notifications', '/']) {
        await mounted.router.push(route)
        applyPageAppearance(route)
        await flushLayout()
        const { observer, elements } = navigation(mounted.host)
        observer.resize(elements[0]!)
        await flushLayout()
        const shell = mounted.host.querySelector('.app-shell')!
        if (route === '/') {
          expect(
            getComputedStyle(document.documentElement).getPropertyValue('scrollbar-gutter'),
          ).toBe('auto')
          expect(getComputedStyle(shell).getPropertyValue('scrollbar-gutter')).toBe('stable')
          expect(getComputedStyle(shell).overflow).toBe('hidden')
        } else {
          expect(
            getComputedStyle(document.documentElement).getPropertyValue('scrollbar-gutter'),
          ).toBe('stable')
          expect(getComputedStyle(shell).getPropertyValue('scrollbar-gutter')).not.toBe('stable')
        }
        expectNavigation(mounted.host, visible)
        expect(mounted.host.querySelector('.desktop-nav')).toBe(nav)

        document.body.classList.add('el-popup-parent--hidden')
        await flushLayout()
        expect(
          getComputedStyle(document.documentElement).getPropertyValue('scrollbar-gutter'),
        ).toBe('auto')
        expect(getComputedStyle(shell).getPropertyValue('scrollbar-gutter')).toBe('stable')
        expect(getComputedStyle(shell).overflow).toBe('hidden')
        expectNavigation(mounted.host, visible)
        expect(mounted.host.querySelector('.desktop-nav')).toBe(nav)
        document.body.classList.remove('el-popup-parent--hidden')
        await flushLayout()
        expect(
          getComputedStyle(document.documentElement).getPropertyValue('scrollbar-gutter'),
        ).toBe(route === '/' ? 'auto' : 'stable')
      }
    },
  )

  it('does not flash initials when a session with a configured avatar becomes ready', async () => {
    const mounted = await mountLayout('/', { authReady: false })
    mounted.state.avatarConfigured.value = true
    mounted.state.isAvatarLoading.value = true
    mounted.state.authReady.value = true
    await flushLayout()
    const avatar = mounted.host.querySelector('.account-trigger .account-avatar')!
    expect(avatar.textContent?.trim()).toBe('')
    expect(avatar.classList.contains('el-avatar--square')).toBe(true)
    expect(avatar.getAttribute('aria-busy')).toBe('true')
    mounted.state.customAvatar.value = '/loaded-head.png'
    mounted.state.isAvatarLoading.value = false
    await flushLayout()
    expect(mounted.host.querySelector('.account-trigger .account-avatar')).toBe(avatar)
    expect(avatar.textContent?.trim()).toBe('')
    expect(avatar.querySelector('img')?.getAttribute('src')).toBe('/loaded-head.png')
    expect(avatar.classList.contains('el-avatar--square')).toBe(true)
  })

  it('keeps the notification button icon-only as its unread indicator changes', async () => {
    const mounted = await mountLayout('/', { canAccessNotifications: true })
    const button = mounted.host.querySelector<HTMLButtonElement>('.notification-toggle')!
    const theme = mounted.host.querySelector('.theme-toggle')!
    const icon = button.querySelector('.el-icon')
    button.focus()

    for (const unread of [false, true, false]) {
      mounted.unread.value = unread
      await flushLayout()
      expect(mounted.host.querySelector('.notification-toggle')).toBe(button)
      expect(button.classList.contains('has-unread')).toBe(unread)
      expect(button.getAttribute('aria-label')).toBe('通知中心')
      expect(button.querySelector('.el-icon')).toBe(icon)
      expect(Array.from(button.children)).toEqual([icon])
      expect(button.querySelector('.el-icon + span')).toBeNull()
      expect(Array.from(theme.children)).toEqual([theme.querySelector('.el-icon')])
      expect(document.activeElement).toBe(button)
    }
    button.click()
    expect(mounted.state.go).toHaveBeenCalledExactlyOnceWith('/notifications')
  })

  it.each(headerSessions)(
    'reveals the complete action row together for $label',
    async (session) => {
      const mounted = await mountLayout('/', { ...session, authReady: false })
      const actions = mounted.host.querySelector('.header-actions')!
      expect(actions.getAttribute('aria-busy')).toBe('true')
      expect(actions.childElementCount).toBe(0)
      expect(mounted.host.querySelector('.mobile-menu-btn')).toBeNull()

      mounted.state.authReady.value = true
      await flushLayout()

      expect(actions.getAttribute('aria-busy')).toBe('false')
      expect(
        Array.from(
          actions.querySelectorAll(':scope > button'),
          (button) => button.getAttribute('aria-label') || button.textContent?.trim(),
        ),
      ).toEqual(session.expectedButtons)
      expect(actions.querySelector('.account-trigger') !== null).toBe(session.isLogged)
      expect(mounted.host.querySelector('.mobile-menu-btn') !== null).toBe(session.isLogged)
    },
  )

  it('keeps action nodes when avatar loading and theme changes complete', async () => {
    const mounted = await mountLayout('/', { canAccessNotifications: true })
    const account = mounted.host.querySelector('.account-trigger')
    const bell = mounted.host.querySelector('.notification-toggle')
    const theme = mounted.host.querySelector('.theme-toggle')
    mounted.state.avatarConfigured.value = true
    mounted.state.customAvatar.value = '/avatar-loaded.png'
    mounted.state.isDark.value = true
    await flushLayout()

    expect(mounted.host.querySelector('.account-trigger')).toBe(account)
    expect(mounted.host.querySelector('.notification-toggle')).toBe(bell)
    expect(mounted.host.querySelector('.theme-toggle')).toBe(theme)
    expect(theme?.getAttribute('aria-label')).toBe('切换浅色主题')
    expect(account?.querySelector('img')?.getAttribute('src')).toBe('/avatar-loaded.png')
  })

  it('preserves the header and actions across home and standard routes', async () => {
    const mounted = await mountLayout('/', { canAccessNotifications: true })
    const header = mounted.host.querySelector('.layout-header-wrap')
    const bell = mounted.host.querySelector('.notification-toggle')
    const theme = mounted.host.querySelector('.theme-toggle')
    const account = mounted.host.querySelector('.account-trigger')
    for (const path of ['/notifications', '/dashboard/profile', '/']) {
      await mounted.router.push(path)
      await flushLayout()
      expect(mounted.router.currentRoute.value.path).toBe(path)
      expect(mounted.host.querySelector('.layout-header-wrap')).toBe(header)
      expect(mounted.host.querySelector('.notification-toggle')).toBe(bell)
      expect(mounted.host.querySelector('.theme-toggle')).toBe(theme)
      expect(mounted.host.querySelector('.account-trigger')).toBe(account)
    }
  })

  it('navigates through account links after notification and home route changes', async () => {
    const mounted = await mountLayout('/', { canAccessNotifications: true })
    mounted.state.accountLinks.value = headerAccountLinks
    mounted.state.go.mockImplementation((path: string) => {
      void mounted.router.push(path)
    })
    await flushLayout()

    for (const source of ['/notifications', '/']) {
      await mounted.router.push(source)
      mounted.state.customAvatar.value = `/avatar-${source === '/' ? 'home' : 'notice'}.png`
      mounted.state.accountLinks.value = headerAccountLinks.map((link) => ({ ...link }))
      await flushLayout()
      mounted.host.querySelector('.account-trigger')!.dispatchEvent(new MouseEvent('mouseenter'))
      await vi.waitFor(() => {
        expect(document.querySelector('.account-popover .account-actions')).not.toBeNull()
      })

      const profile = Array.from(
        document.querySelectorAll<HTMLButtonElement>('.account-popover button'),
      ).find((button) => button.textContent?.trim() === '个人资料')!
      expect(profile.disabled).toBe(false)
      profile.click()
      await vi.waitFor(() => {
        expect(mounted.router.currentRoute.value.path).toBe('/dashboard/profile')
      })
    }
    expect(mounted.state.go.mock.calls).toEqual([['/dashboard/profile'], ['/dashboard/profile']])
  })

  it('observes navigation created after entering from a login page without a window resize', async () => {
    const mounted = await mountLayout('/login')
    expect(mounted.host.querySelector('.layout-header')).toBeNull()
    measurements = headerMeasurements.longAccount
    await mounted.router.push('/')
    await flushLayout()
    const { observer, elements } = navigation(mounted.host)
    expect([...observer.elements]).toEqual(elements)
    expect(observer.observe.mock.calls.map(([element]) => element)).toEqual(elements)
    expectNavigation(mounted.host, false)

    measurements = headerMeasurements.desktop
    observer.resize(elements[2]!)
    await flushLayout()
    expectNavigation(mounted.host, true)
  })

  it('observes the initial header and follows account, site-name and navigation width changes', async () => {
    const mounted = await mountLayout('/')
    const { observer, elements } = navigation(mounted.host)
    expect([...observer.elements]).toEqual(elements)
    expectNavigation(mounted.host, true)
    const originalNav = mounted.host.querySelector('.desktop-nav')

    mounted.state.accountName.value = 'A much longer account name'
    measurements = headerMeasurements.longAccount
    await flushLayout()
    expect(mounted.host.querySelector('.account-name')?.textContent).toBe(
      'A much longer account name',
    )
    observer.resize(elements[2]!)
    await flushLayout()
    expectNavigation(mounted.host, false)

    measurements = headerMeasurements.desktop
    observer.resize(elements[2]!)
    await flushLayout()
    expectNavigation(mounted.host, true)
    expect(mounted.host.querySelector('.desktop-nav')).toBe(originalNav)

    mounted.state.siteName.value = 'A much longer site name'
    measurements = headerMeasurements.longSiteName
    await flushLayout()
    expect(mounted.host.querySelector('.logo')?.textContent).toBe('A much longer site name')
    observer.resize(elements[1]!)
    await flushLayout()
    expectNavigation(mounted.host, false)

    measurements = headerMeasurements.desktop
    observer.resize(elements[1]!)
    await flushLayout()
    expectNavigation(mounted.host, true)
    measurements = headerMeasurements.longNavigation
    observer.resize(elements[3]!)
    await flushLayout()
    expectNavigation(mounted.host, false)
    measurements = headerMeasurements.desktop
    observer.resize(elements[3]!)
    await flushLayout()
    expectNavigation(mounted.host, true)
  })

  it('disconnects removed headers and observes replacement nodes across repeated route changes', async () => {
    const mounted = await mountLayout('/')
    const initial = navigation(mounted.host)
    for (const route of ['/login', '/register', '/reset-password']) {
      const oldElements = [...initial.observer.elements]
      await mounted.router.push(route)
      await flushLayout()
      expect(mounted.host.querySelector('.layout-header')).toBeNull()
      expect([...initial.observer.elements]).toEqual([])
      measurements = headerMeasurements.longSiteName
      await mounted.router.push('/')
      await flushLayout()
      const current = navigation(mounted.host)
      expect(current.observer).toBe(initial.observer)
      expect([...current.observer.elements]).toEqual(current.elements)
      for (const oldElement of oldElements) expect(current.elements).not.toContain(oldElement)
      expectNavigation(mounted.host, false)
    }
    expect(initial.observer.observe).toHaveBeenCalledTimes(20)
    const resizeCalls = initial.observer.observe.mock.calls.length
    mounted.unmount()
    expect([...initial.observer.elements]).toEqual([])
    window.dispatchEvent(new Event('resize'))
    await mounted.router.push('/login')
    await flushLayout()
    expect(initial.observer.observe).toHaveBeenCalledTimes(resizeCalls)
  })

  it.each(viewportCases)(
    'measures $label immediately after the header appears',
    async (testCase) => {
      const mounted = await mountLayout('/login')
      measurements = testCase.measurements
      vi.stubGlobal('innerWidth', measurements.viewport)
      await mounted.router.push('/')
      await flushLayout()
      expectNavigation(mounted.host, testCase.visible)
      const { observer, elements } = navigation(mounted.host)
      measurements = headerMeasurements.desktop
      vi.stubGlobal('innerWidth', measurements.viewport)
      window.dispatchEvent(new Event('resize'))
      await flushLayout()
      expectNavigation(mounted.host, true)
      expect([...observer.elements]).toEqual(elements)
    },
  )

  it('removes the exact window listener and disconnects the observer on unmount', async () => {
    const addListener = vi.spyOn(window, 'addEventListener')
    const removeListener = vi.spyOn(window, 'removeEventListener')
    const mounted = await mountLayout('/')
    const { observer } = navigation(mounted.host)
    const disconnectCalls = observer.disconnect.mock.calls.length
    mounted.unmount()
    expect(observer.disconnect).toHaveBeenCalledTimes(disconnectCalls + 1)
    expect([...observer.elements]).toEqual([])
    expect(addListener).toHaveBeenCalledWith('resize', observer.callback)
    expect(removeListener).toHaveBeenCalledWith('resize', observer.callback)
  })
})

function rectangle(left: number, width: number): DOMRect {
  return new DOMRect(left, 0, width, 64)
}

function navigation(host: HTMLElement) {
  const elements = [
    '.layout-header',
    '.header-brand',
    '.header-actions',
    '.desktop-nav',
    '.layout-header-space',
  ].map((selector) => host.querySelector(selector)!)
  const observer = TestResizeObserver.instances.find((instance) =>
    instance.elements.has(elements[0]!),
  )
  expect(observer, 'the current header must be observed').toBeDefined()
  return { observer: observer!, elements }
}

function expectNavigation(host: HTMLElement, visible: boolean) {
  const nav = host.querySelector('.desktop-nav')!
  expect(nav.getAttribute('aria-hidden')).toBe(String(!visible))
  expect(nav.classList.contains('is-hidden')).toBe(!visible)
  expect(nav.querySelector('.el-menu')).not.toBeNull()
}

async function flushLayout() {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

async function mountLayout(
  path: string,
  session: { authReady?: boolean; isLogged?: boolean; canAccessNotifications?: boolean } = {},
) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      '/',
      '/login',
      '/register',
      '/reset-password',
      '/notifications',
      '/dashboard/profile',
      '/dashboard/identities',
    ].map((route) => ({
      path: route,
      component: { render: () => null },
    })),
  })
  await router.push(path)
  const unread = ref(false)
  const state = {
    customAvatar: ref(''),
    avatarConfigured: ref(false),
    isAvatarLoading: ref(false),
    isDark: ref(false),
    toggleTheme: vi.fn(),
    isHome: computed(() => router.currentRoute.value.path === '/'),
    isAuthPage: computed(() =>
      ['/login', '/register', '/reset-password'].includes(router.currentRoute.value.path),
    ),
    siteName: ref('Navigation Test'),
    authReady: ref(session.authReady ?? true),
    drawer: ref(false),
    footerText: ref(''),
    filingIcp: ref(''),
    filingIcpLink: ref(''),
    filingMps: ref(''),
    filingMpsLink: ref(''),
    isLogged: ref(session.isLogged ?? true),
    canAccessAdmin: ref(false),
    canAccessNotifications: ref(session.canAccessNotifications ?? false),
    accountLinks: ref<AccountLink[]>([]),
    navLinks: ref([{ title: 'Home', path: '/' }]),
    drawerLinks: ref([]),
    activeRoute: computed(() => router.currentRoute.value.path),
    showFooter: ref(false),
    repoUrl: '',
    repoLabel: '',
    accountRoleLabel: ref('用户'),
    accountName: ref('Account'),
    go: vi.fn(),
    handleDrawerSelect: vi.fn(),
    logout: vi.fn(),
    shouldShowNotificationBadge: (item: { path?: string }) =>
      unread.value && item.path === '/notifications',
  }
  mocks.useAppLayoutState.mockReturnValue(state)
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp(AppLayout)
  app.use(router)
  app.use(ElementPlus)
  app.mount(host)
  await flushLayout()
  let isMounted = true
  const unmount = () => {
    if (!isMounted) return
    isMounted = false
    app.unmount()
    host.remove()
  }
  mountedLayouts.push(unmount)
  return { router, host, state, unread, unmount }
}
