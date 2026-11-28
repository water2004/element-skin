import { effectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useVerificationCooldown } from '../useVerificationCooldown'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1000)
})
afterEach(() => vi.useRealTimers())

describe('verification cooldown', () => {
  it('uses a deadline and releases the timer exactly at expiry', () => {
    const scope = effectScope()
    const cooldown = scope.run(useVerificationCooldown)!
    cooldown.start(60)
    expect(cooldown.countdown.value).toBe(60)
    expect(vi.getTimerCount()).toBe(1)
    vi.setSystemTime(56000)
    vi.advanceTimersByTime(1000)
    expect(cooldown.countdown.value).toBe(4)
    vi.advanceTimersByTime(4000)
    expect(cooldown.countdown.value).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    scope.stop()
  })

  it('replaces its timer and cleans it on scope disposal', () => {
    const scope = effectScope()
    const cooldown = scope.run(useVerificationCooldown)!
    cooldown.start(60)
    cooldown.start(10)
    expect(cooldown.countdown.value).toBe(10)
    expect(vi.getTimerCount()).toBe(1)
    scope.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([0, -1, NaN, Infinity])('does not start a timer for %s', (seconds) => {
    const scope = effectScope()
    const cooldown = scope.run(useVerificationCooldown)!
    cooldown.start(seconds)
    expect(cooldown.countdown.value).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    scope.stop()
  })
})
