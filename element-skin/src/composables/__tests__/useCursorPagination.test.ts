import { effectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCursorPagination } from '../useCursorPagination'
import { cursorPages } from './fixtures/cursorPages'

vi.mock('@/storage', () => ({ appStorage: { pageSize: { get: () => 20, set: vi.fn() } } }))

const cleanup: Array<() => void> = []
beforeEach(() => vi.clearAllMocks())
afterEach(() => cleanup.splice(0).forEach((dispose) => dispose()))
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}
function mountPagination() {
  const scope = effectScope()
  const page = scope.run(() => useCursorPagination<string>())!
  page.setPageData(structuredClone(cursorPages.first))
  cleanup.push(() => scope.stop())
  return { page, scope }
}

describe('cursor request ownership', () => {
  it('keeps the confirmed page until success and ignores repeated next/previous commands', async () => {
    const { page } = mountPagination()
    const pending = deferred<typeof cursorPages.second>()
    const fetch = vi.fn().mockReturnValue(pending.promise)
    const next = page.goToNextPage(fetch)
    await page.goToNextPage(fetch)
    await page.goToPrevPage(fetch)
    expect(fetch).toHaveBeenCalledExactlyOnceWith('second-cursor', 20)
    expect(page.items.value).toEqual(['first'])
    expect(page.currentCursor.value).toBeNull()
    expect(page.hasPrev.value).toBe(false)
    expect(page.isLoading.value).toBe(true)
    pending.resolve(cursorPages.second)
    expect(await next).toEqual(cursorPages.second)
    expect(page.items.value).toEqual(['second'])
    expect(page.currentCursor.value).toBe('second-cursor')
    expect(page.nextCursor.value).toBe('third-cursor')
    expect(page.hasPrev.value).toBe(true)
    expect(page.isLoading.value).toBe(false)
  })

  it('retains the exact page and cursor after a failed next request and retries the same cursor', async () => {
    const { page } = mountPagination()
    const failure = new Error('next failed')
    const fetch = vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce(cursorPages.second)
    await expect(page.goToNextPage(fetch)).rejects.toBe(failure)
    expect(page.items.value).toEqual(['first'])
    expect(page.currentCursor.value).toBeNull()
    expect(page.nextCursor.value).toBe('second-cursor')
    expect(page.hasPrev.value).toBe(false)
    expect(page.canGoNext.value).toBe(true)
    await page.goToNextPage(fetch)
    expect(fetch.mock.calls).toEqual([
      ['second-cursor', 20],
      ['second-cursor', 20],
    ])
  })

  it('does not pop navigation history on a failed previous request', async () => {
    const { page } = mountPagination()
    await page.goToNextPage(async () => cursorPages.second)
    const failure = new Error('previous failed')
    const fetch = vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce(cursorPages.first)
    await expect(page.goToPrevPage(fetch)).rejects.toBe(failure)
    expect(page.items.value).toEqual(['second'])
    expect(page.currentCursor.value).toBe('second-cursor')
    expect(page.hasPrev.value).toBe(true)
    expect(page.canGoPrev.value).toBe(true)
    await page.goToPrevPage(fetch)
    expect(fetch.mock.calls).toEqual([
      [null, 20],
      [null, 20],
    ])
    expect(page.currentCursor.value).toBeNull()
    expect(page.hasPrev.value).toBe(false)
    expect(page.items.value).toEqual(['first'])
  })

  it('does not release a fresh pagination lock when a pre-reset request completes', async () => {
    const { page } = mountPagination()
    const old = deferred<typeof cursorPages.second>()
    const fresh = deferred<typeof cursorPages.second>()
    const previous = page.goToNextPage(() => old.promise)
    page.reset()
    page.setPageData(cursorPages.first)
    const current = page.goToNextPage(() => fresh.promise)
    old.resolve(cursorPages.second)
    expect(await previous).toBeNull()
    expect(page.items.value).toEqual(['first'])
    expect(page.isLoading.value).toBe(true)
    expect(page.currentCursor.value).toBeNull()
    fresh.resolve(cursorPages.second)
    expect(await current).toEqual(cursorPages.second)
    expect(page.isLoading.value).toBe(false)
  })

  it('keeps externally refreshed data when an earlier page request resolves', async () => {
    const { page } = mountPagination()
    const pending = deferred<typeof cursorPages.second>()
    const previous = page.goToNextPage(() => pending.promise)
    page.setPageData(cursorPages.third)
    pending.resolve(cursorPages.second)
    expect(await previous).toBeNull()
    expect(page.items.value).toEqual(['third'])
    expect(page.nextCursor.value).toBeNull()
    expect(page.hasNext.value).toBe(false)
    expect(page.hasPrev.value).toBe(false)
  })

  it.each(['success', 'failure'])(
    'drops a %s from an invalid account/object context',
    async (result) => {
      const { page } = mountPagination()
      const pending = deferred<typeof cursorPages.second>()
      let current = true
      const next = page.goToNextPage(
        () => pending.promise,
        () => current,
      )
      current = false
      if (result === 'success') pending.resolve(cursorPages.second)
      else pending.reject(new Error('old request failure'))
      expect(await next).toBeNull()
      expect(page.items.value).toEqual(['first'])
      expect(page.currentCursor.value).toBeNull()
      expect(page.nextCursor.value).toBe('second-cursor')
      expect(page.hasPrev.value).toBe(false)
      expect(page.isLoading.value).toBe(false)
    },
  )

  it('invalidates in-flight navigation when page size changes', async () => {
    const { page } = mountPagination()
    const pending = deferred<typeof cursorPages.second>()
    const next = page.goToNextPage(() => pending.promise)
    expect(page.setLimit(10)).toBe(true)
    pending.resolve(cursorPages.second)
    expect(await next).toBeNull()
    expect(page.items.value).toEqual([])
    expect(page.limit.value).toBe(10)
    expect(page.hasNext.value).toBe(false)
    expect(page.currentCursor.value).toBeNull()
  })

  it('clears disposed pagination and refuses new reads or late results', async () => {
    const { page, scope } = mountPagination()
    const pending = deferred<typeof cursorPages.second>()
    const next = page.goToNextPage(() => pending.promise)
    scope.stop()
    pending.resolve(cursorPages.second)
    expect(await next).toBeNull()
    const fetch = vi.fn()
    page.setPageData(cursorPages.first)
    await page.goToNextPage(fetch)
    expect(fetch).not.toHaveBeenCalled()
    expect(page.items.value).toEqual([])
    expect(page.isLoading.value).toBe(false)
    expect(page.nextCursor.value).toBeNull()
  })
})
