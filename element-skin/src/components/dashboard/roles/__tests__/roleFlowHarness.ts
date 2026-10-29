import { createApp, defineComponent, h, type VNodeChild } from 'vue'
import ElementPlus from 'element-plus'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { afterEach } from 'vitest'

const cleanup: Array<() => void> = []
afterEach(() =>
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose()),
)

export async function mountRoleFlow<T>(setup: () => T, render?: (flow: T) => VNodeChild) {
  let flow!: T
  const page = defineComponent({
    setup() {
      flow = setup()
      return () => render?.(flow)
    },
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: page },
      { path: '/other', component: { render: () => null } },
    ],
  })
  await router.push('/')
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(RouterView) })
    .use(router)
    .use(ElementPlus)
  app.mount(host)
  let disposed = false
  const unmount = () => {
    if (disposed) return
    disposed = true
    app.unmount()
    host.remove()
  }
  cleanup.push(unmount)
  return { flow, router, unmount }
}

export function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

export function beforeUnload() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}
