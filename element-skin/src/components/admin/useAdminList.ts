import { computed, onMounted, onScopeDispose, ref, watch, type Ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useActorScope } from '@/composables/useActorScope'
import { useCursorPagination, type CursorPageResponse } from '@/composables/useCursorPagination'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { getErrorMessage } from '@/utils/error'

export function useAdminList<T>(options: {
  readPermission: string
  fetch: (cursor: string | null, limit: number) => Promise<CursorPageResponse<T>>
  readError: string
  dirty?: Readonly<Ref<boolean>>
  closeEditor: () => void
}) {
  const actor = useActorScope()
  const pagination = useCursorPagination<T>()
  const command = ref('')
  const reading = ref(false)
  const confirmed = ref(false)
  const readFailed = ref(false)
  const busy = computed(() => !!command.value)
  const loading = computed(() => reading.value || pagination.isLoading.value)
  let readRevision = 0
  let confirming = false
  useUnsavedChangesGuard({
    context: actor.key,
    dirty: options.dirty ?? computed(() => false),
    busy,
  })

  async function read(direction: 'current' | 'first' | 'next' | 'prev', afterWrite = false) {
    if (!actor.can(options.readPermission) || (busy.value && !afterWrite)) return
    if ((direction === 'next' || direction === 'prev') && loading.value) return
    const owner = ++readRevision
    const sameActor = actor.capture()
    const current = () => owner === readRevision && sameActor()
    reading.value = true
    try {
      if (direction === 'next') await pagination.goToNextPage(options.fetch, current)
      else if (direction === 'prev') await pagination.goToPrevPage(options.fetch, current)
      else {
        const page = await options.fetch(
          direction === 'first' ? null : pagination.currentCursor.value,
          pagination.limit.value,
        )
        if (current()) {
          if (direction === 'first') pagination.reset()
          pagination.setPageData(page)
        }
      }
      if (current()) {
        confirmed.value = true
        readFailed.value = false
      }
    } catch {
      if (current()) {
        readFailed.value = true
        if (afterWrite) ElMessage.warning('操作已成功，列表刷新失败，请重新加载')
        else ElMessage.error(options.readError)
      }
    } finally {
      if (current()) reading.value = false
    }
  }

  async function run(
    name: string,
    permission: string,
    onError: string,
    action: (current: () => boolean) => Promise<void>,
  ) {
    if (
      busy.value ||
      !actor.can(permission) ||
      (name !== 'create' && name !== 'save' && (loading.value || readFailed.value))
    )
      return
    command.value = name
    const current = actor.capture()
    try {
      await action(current)
    } catch (error) {
      if (current()) ElMessage.error(getErrorMessage(error, onError))
    } finally {
      if (current()) command.value = ''
    }
  }

  async function confirmDelete(message: string, title: string) {
    confirming = true
    const current = actor.capture()
    try {
      await ElMessageBox.confirm(message, title, { type: 'warning' })
      return current()
    } catch {
      return false
    } finally {
      if (current()) confirming = false
    }
  }

  function reset() {
    if (confirming) ElMessageBox.close()
    confirming = false
    readRevision++
    reading.value = false
    readFailed.value = confirmed.value = false
    command.value = ''
    pagination.reset()
    options.closeEditor()
  }

  watch(
    actor.key,
    () => {
      reset()
      void read('first')
    },
    { flush: 'sync' },
  )
  onScopeDispose(reset)
  onMounted(() => read('first'))

  function changeLimit(value: number) {
    if (!busy.value && pagination.setLimit(value)) return read('first')
  }
  return {
    can: actor.can,
    pagination,
    command,
    busy,
    loading,
    confirmed,
    readFailed,
    read,
    run,
    confirmDelete,
    changeLimit,
  }
}
