import { computed, onScopeDispose, watch } from 'vue'
import { useSessionStore } from '@/stores/session'

export function useActorScope() {
  const session = useSessionStore()
  const key = computed(() =>
    JSON.stringify([
      session.generation,
      session.user?.id,
      [...(session.user?.permissions ?? [])].sort(),
    ]),
  )
  let revision = 0
  watch(key, () => revision++, { flush: 'sync' })
  onScopeDispose(() => revision++)

  function capture() {
    const owner = revision
    return () => owner === revision
  }

  function can(permission: string) {
    return !!session.user?.permissions?.includes(permission)
  }

  return { key, capture, can }
}
