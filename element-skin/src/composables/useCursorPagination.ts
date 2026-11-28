import { ref, computed, getCurrentScope, onScopeDispose } from 'vue'
import type { CursorPageResponse } from '@/api/types'
import { appStorage } from '@/storage'
import { DEFAULT_PAGE_SIZE, normalizePageSize } from '@/storage/pageSize'
export { type CursorPageResponse } from '@/api/types'

export const PAGE_SIZE_OPTIONS = [5, 10, 20, 30] as const

export function useCursorPagination<T>(defaultLimit = DEFAULT_PAGE_SIZE) {
  const items = ref<T[]>([])
  const hasNext = ref(false)
  const hasPrev = ref(false)
  const currentCursor = ref<string | null>(null)
  const nextCursor = ref<string | null>(null)
  const isLoading = ref(false)
  const limit = ref(appStorage.pageSize.get(defaultLimit))
  const cursorStack = ref<(string | null)[]>([]) // 栈式结构，用于向前翻
  let request = 0
  let disposed = false

  const canGoNext = computed(() => hasNext.value && !isLoading.value)
  const canGoPrev = computed(() => hasPrev.value && !isLoading.value)

  type FetchPage = (cursor: string | null, limit: number) => Promise<CursorPageResponse<T>>

  async function movePage(
    cursor: string | null,
    stack: (string | null)[],
    fetchFunction: FetchPage,
    isCurrent: () => boolean,
  ) {
    if (disposed || isLoading.value || !isCurrent()) return null
    const owner = ++request
    const current = () => !disposed && owner === request && isCurrent()
    isLoading.value = true
    try {
      const response = await fetchFunction(cursor, limit.value)
      if (!current()) return null
      currentCursor.value = cursor
      cursorStack.value = stack
      applyPageData(response)
      return response
    } catch (error) {
      if (current()) throw error
      return null
    } finally {
      if (!disposed && owner === request) isLoading.value = false
    }
  }

  const goToNextPage = async (fetchFunction: FetchPage, isCurrent: () => boolean = () => true) => {
    if (!hasNext.value || !nextCursor.value) return null
    return movePage(
      nextCursor.value,
      [...cursorStack.value, currentCursor.value],
      fetchFunction,
      isCurrent,
    )
  }

  const goToPrevPage = async (fetchFunction: FetchPage, isCurrent: () => boolean = () => true) => {
    if (cursorStack.value.length === 0) return null
    return movePage(
      cursorStack.value[cursorStack.value.length - 1] ?? null,
      cursorStack.value.slice(0, -1),
      fetchFunction,
      isCurrent,
    )
  }

  const applyPageData = (response: CursorPageResponse<T>) => {
    items.value = response.items
    hasNext.value = response.has_next
    nextCursor.value = response.next_cursor
    hasPrev.value = cursorStack.value.length > 0
  }

  const setPageData = (response: CursorPageResponse<T>) => {
    if (disposed) return
    request++
    isLoading.value = false
    applyPageData(response)
  }

  const setLimit = (value: unknown) => {
    const next = normalizePageSize(value, limit.value)
    if (next === limit.value) return false
    limit.value = next
    appStorage.pageSize.set(next)
    reset()
    return true
  }

  const reset = () => {
    request++
    isLoading.value = false
    items.value = []
    hasNext.value = false
    hasPrev.value = false
    currentCursor.value = null
    nextCursor.value = null
    cursorStack.value = []
  }

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true
      reset()
    })
  }

  return {
    items,
    hasNext,
    hasPrev,
    canGoNext,
    canGoPrev,
    currentCursor,
    nextCursor,
    isLoading,
    limit,
    setLimit,
    goToNextPage,
    goToPrevPage,
    setPageData,
    reset,
  }
}
