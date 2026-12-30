import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCheckToasts } from './check-toasts'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function setup() {
  const toasts = createCheckToasts()
  const add = (key: string, isChecked = true) => toasts.add({ key, name: key, amount: '', isChecked, undo: () => undefined })
  return { toasts, add, keys: () => toasts.get().map(toast => toast.key) }
}

describe('createCheckToasts', () => {
  it('holds the last three, the newest first', () => {
    const { add, keys } = setup()
    for (const key of ['milk', 'eggs', 'rice', 'limes']) add(key)
    expect(keys()).toEqual(['limes', 'rice', 'eggs'])
  })

  it('drops each after five seconds', () => {
    const { add, keys } = setup()
    add('milk')
    vi.advanceTimersByTime(3_000)
    add('eggs')
    vi.advanceTimersByTime(2_000)
    expect(keys()).toEqual(['eggs'])
    vi.advanceTimersByTime(3_000)
    expect(keys()).toEqual([])
  })

  it('holds an item once, with its latest change and the full time', () => {
    const { toasts, add, keys } = setup()
    add('milk')
    add('eggs')
    vi.advanceTimersByTime(4_000)
    add('milk', false)
    expect(keys()).toEqual(['milk', 'eggs'])
    expect(toasts.get()[0].isChecked).toBe(false)
    vi.advanceTimersByTime(2_000)
    expect(keys()).toEqual(['milk'])
  })

  it('tells about changes, and when one appeared or moved', () => {
    const { toasts, add } = setup()
    const listener = vi.fn()
    toasts.subscribe(listener)
    expect(toasts.movedAt()).toBe(-Infinity)
    add('milk')
    expect(toasts.movedAt()).toBe(Date.now())
    add('eggs')
    vi.advanceTimersByTime(1_000)
    toasts.remove('rice')
    expect(toasts.movedAt()).toBe(Date.now() - 1_000)
    expect(listener).toHaveBeenCalledTimes(2)
    toasts.remove('milk')
    expect(toasts.movedAt()).toBe(Date.now())
    toasts.clear()
    toasts.clear()
    expect(listener).toHaveBeenCalledTimes(4)
    // Its time was up too.
    vi.advanceTimersByTime(10_000)
    expect(listener).toHaveBeenCalledTimes(4)
  })
})
