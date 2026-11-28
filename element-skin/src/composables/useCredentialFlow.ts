import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import { isNavigationFailure, onBeforeRouteUpdate, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard'
import { getErrorMessage, getErrorStatus } from '@/utils/error'

/** One credential form's command lock and lifetime, without retaining credentials. */
export function useCredentialFlow(context: Readonly<Ref<string>>, reset: () => void) {
  const router = useRouter()
  const operation = ref<'' | 'submit' | 'code' | 'provider'>('')
  const completed = ref(false)
  const handingOff = ref(false)
  const busy = computed(() => operation.value !== '')
  const blocked = computed(() => busy.value || completed.value)
  const loading = computed(() => operation.value === 'submit')
  const codeLoading = computed(() => operation.value === 'code')
  const protectedPage = computed(() => busy.value && !handingOff.value)
  let revision = 0
  let command = 0
  let disposed = false
  let navigationTimer: ReturnType<typeof setTimeout> | undefined

  useUnsavedChangesGuard({ dirty: ref(false), busy: protectedPage })
  onBeforeRouteUpdate(() => {
    if (!protectedPage.value) return true
    ElMessage.warning('操作正在进行，请完成后再切换页面')
    return false
  })
  function clear() {
    revision++
    operation.value = ''
    completed.value = false
    handingOff.value = false
    clearTimeout(navigationTimer)
    reset()
  }
  watch(context, clear, { flush: 'sync' })
  onScopeDispose(() => {
    disposed = true
    clear()
  })

  function snapshot() {
    const version = revision
    const scope = context.value
    return () => !disposed && revision === version && context.value === scope
  }

  function start(next: Exclude<typeof operation.value, ''>) {
    if (disposed || blocked.value) return null
    const current = snapshot()
    const owner = ++command
    operation.value = next
    return () => current() && command === owner
  }

  function finish(current: () => boolean) {
    if (current() && !handingOff.value) operation.value = ''
  }

  async function navigateAfterSuccess(
    target: string,
    failure: string,
    options: { delay?: number; replace?: boolean } = {},
  ) {
    const current = snapshot()
    const navigate = async () => {
      if (!current()) return
      handingOff.value = true
      try {
        const result = await (options.replace ? router.replace(target) : router.push(target))
        if (current() && isNavigationFailure(result)) ElMessage.error(failure)
      } catch {
        if (current()) ElMessage.error(failure)
      } finally {
        if (current()) {
          handingOff.value = false
          operation.value = ''
        }
      }
    }
    if (options.delay) {
      clearTimeout(navigationTimer)
      navigationTimer = setTimeout(() => void navigate(), options.delay)
    } else await navigate()
  }

  function writeFailure(error: unknown, fallback: string) {
    return (
      getErrorMessage(error, fallback) +
      (!getErrorStatus(error) ? '；未能确认写入结果，请核对后再重试' : '')
    )
  }

  return {
    busy,
    blocked,
    loading,
    codeLoading,
    completed,
    handingOff,
    snapshot,
    start,
    finish,
    navigateAfterSuccess,
    writeFailure,
  }
}
