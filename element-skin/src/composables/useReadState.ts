import { onScopeDispose, ref } from 'vue'

/** Each independently refreshable resource owns its last confirmed result and pending request. */
export function useReadState() {
  const loading = ref(false)
  const confirmed = ref(false)
  const failed = ref(false)
  let revision = 0

  function invalidate() {
    revision++
    loading.value = false
  }

  function reset() {
    invalidate()
    confirmed.value = failed.value = false
  }

  async function load<T>(
    fetch: () => Promise<T>,
    apply: (value: T) => void,
    onError: (error: unknown) => void,
    replace = false,
  ) {
    if (loading.value && !replace) return
    const owner = ++revision
    loading.value = true
    try {
      const result = await fetch()
      if (owner !== revision) return
      apply(result)
      confirmed.value = true
      failed.value = false
    } catch (error) {
      if (owner !== revision) return
      failed.value = true
      onError(error)
    } finally {
      if (owner === revision) loading.value = false
    }
  }

  onScopeDispose(reset)
  return { loading, confirmed, failed, load, reset, invalidate }
}
