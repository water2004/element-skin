import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard'

interface DialogFlowOptions {
  open?: Ref<boolean>
  actorKey: Readonly<Ref<string | null>>
  allowed: Readonly<Ref<boolean>>
  dirty: Readonly<Ref<boolean>>
  reset: () => void
}

/** One explicit-submit dialog's draft, request lifetime and page-leave protection. */
export function useDialogFlow({
  open = ref(false),
  actorKey,
  allowed,
  dirty,
  reset,
}: DialogFlowOptions) {
  const busy = ref(false)
  const hasChanges = computed(() => open.value && dirty.value)
  let revision = 0
  let disposed = false

  useUnsavedChangesGuard({
    context: computed(() => [open.value, actorKey.value, allowed.value]),
    dirty: hasChanges,
    busy,
  })

  watch(
    [open, actorKey, allowed],
    ([visible, actor, permitted], previous) => {
      revision++
      if (visible && (!actor || !permitted || actor !== previous[1])) {
        open.value = false
        return
      }
      busy.value = false
      reset()
    },
    { flush: 'sync' },
  )

  onScopeDispose(() => {
    disposed = true
    revision++
    busy.value = false
    reset()
  })

  // Also usable after a successful close, while refreshing the owning page.
  function snapshot() {
    const version = revision
    const actor = actorKey.value
    return () =>
      !disposed && revision === version && actorKey.value === actor && !!actor && allowed.value
  }

  function start() {
    if (disposed || !open.value || busy.value || !actorKey.value || !allowed.value) return null
    busy.value = true
    return snapshot()
  }

  function finish(current: () => boolean) {
    if (current()) busy.value = false
  }

  return { open, busy, hasChanges, snapshot, start, finish }
}
