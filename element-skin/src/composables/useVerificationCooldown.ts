import { onScopeDispose, ref } from 'vue'

/** A UI resend cooldown; the server remains responsible for rate limiting. */
export function useVerificationCooldown() {
  const countdown = ref(0)
  let endsAt = 0
  let timer: ReturnType<typeof setInterval> | undefined

  function stop() {
    clearInterval(timer)
    timer = undefined
  }
  function update() {
    countdown.value = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))
    if (!countdown.value) stop()
  }
  function start(seconds: number) {
    stop()
    endsAt = Date.now() + (Number.isFinite(seconds) ? Math.max(0, seconds) : 0) * 1000
    update()
    if (countdown.value) timer = setInterval(update, 1000)
  }
  function reset() {
    stop()
    countdown.value = 0
    endsAt = 0
  }
  onScopeDispose(stop)

  return { countdown, start, reset }
}
