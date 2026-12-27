import { describe, expect, it, vi } from 'vitest'
import { ref, nextTick } from 'vue'
import { ApiError } from '@/api'
import { createCooldown, useCooldownView } from './cooldown'

describe('cooldown', () => {
  it('counts down independently and emits aria-live updates on start and end', async () => {
    vi.useFakeTimers()
    const cd = createCooldown()
    const err = ref<ApiError | null>(new ApiError(429, 'RATE_LIMITED', '', '01R', [], 2))
    const live = ref('')
    const t = (k: string, v?: Record<string, unknown>) => `${k}${v ? `:${JSON.stringify(v)}` : ''}`
    const view = useCooldownView(cd, err, live, t)

    cd.start(2)
    await nextTick()
    expect(cd.active.value).toBe(true)
    expect(cd.remaining.value).toBe(2)
    expect(view.text.value).toBe('bar.rateLimited:{"s":2}')
    expect(live.value).toBe('bar.rateLimited:{"s":2}')

    vi.advanceTimersByTime(2200)
    await nextTick()
    expect(cd.active.value).toBe(false)
    expect(view.text.value).toBe('cooldown.ready')
    expect(live.value).toBe('cooldown.canRetry')

    cd.reset()
    vi.useRealTimers()
  })
})
