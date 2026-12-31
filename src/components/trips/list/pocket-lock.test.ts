import { describe, expect, it, vi } from 'vitest'
import { createPocketLock, isFullSlide, slideOffset } from './pocket-lock'

function memory() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
}

describe('createPocketLock', () => {
  it('is remembered across a reload until it is unlocked', () => {
    const storage = memory()
    const lock = createPocketLock(() => storage)
    expect(lock.get()).toBeNull()
    lock.lock('t1')
    expect(createPocketLock(() => storage).get()).toBe('t1')
    lock.unlock('t1')
    expect(lock.get()).toBeNull()
    expect(createPocketLock(() => storage).get()).toBeNull()
  })

  it('leaves the lock of another trip alone', () => {
    const lock = createPocketLock(() => memory())
    lock.lock('t1')
    lock.unlock('t2')
    expect(lock.get()).toBe('t1')
  })

  it('tells about changes only', () => {
    const storage = memory()
    const lock = createPocketLock(() => storage)
    const listener = vi.fn()
    const stop = lock.subscribe(listener)
    lock.lock('t1')
    lock.lock('t1')
    expect(listener).toHaveBeenCalledTimes(1)
    stop()
    lock.unlock('t1')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('works for this page without storage', () => {
    const lock = createPocketLock(() => {
      throw new Error('blocked')
    })
    lock.lock('t1')
    expect(lock.get()).toBe('t1')
    lock.unlock('t1')
    expect(lock.get()).toBeNull()
  })
})

describe('the slide', () => {
  it('follows the finger between both ends', () => {
    expect(slideOffset(50, 120, 200)).toBe(70)
    expect(slideOffset(50, 20, 200)).toBe(0)
    expect(slideOffset(50, 400, 200)).toBe(200)
    expect(slideOffset(50, 400, -10)).toBe(0)
  })

  it('unlocks at the end only', () => {
    expect(isFullSlide(0, 200)).toBe(false)
    expect(isFullSlide(180, 200)).toBe(false)
    expect(isFullSlide(191, 200)).toBe(true)
    // Before its size is known.
    expect(isFullSlide(0, 0)).toBe(false)
  })
})
