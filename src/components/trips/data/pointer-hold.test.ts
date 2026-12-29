import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPointerHold } from './pointer-hold'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

function setup() {
  const target = new EventTarget()
  const hold = createPointerHold(target)
  const fire = (type: string, pointerId = 1, isPrimary = pointerId === 1) =>
    target.dispatchEvent(Object.assign(new Event(type), { pointerId, isPrimary }))
  /** Whether a change that arrives now has been let through. */
  const arrive = () => {
    const change = { isThrough: false }
    void hold.untilFree().then(() => { change.isThrough = true })
    return change
  }
  return { hold, fire, arrive }
}

describe('createPointerHold', () => {
  it('lets a change through at once when nothing is touched', async () => {
    const change = setup().arrive()
    await wait(0)
    expect(change.isThrough).toBe(true)
  })

  it.each(['pointerup', 'pointercancel'])('holds a change until shortly after %s', async type => {
    const { fire, arrive } = setup()
    fire('pointerdown')
    const change = arrive()
    await wait(1_000)
    fire(type)
    await wait(250)
    expect(change.isThrough).toBe(false)
    await wait(150)
    expect(change.isThrough).toBe(true)
  })

  it('also holds a change that arrives just after the release', async () => {
    const { fire, arrive } = setup()
    fire('pointerdown')
    fire('pointerup')
    const change = arrive()
    await wait(250)
    expect(change.isThrough).toBe(false)
    await wait(150)
    expect(change.isThrough).toBe(true)
  })

  it('waits for the last of two fingers', async () => {
    const { fire, arrive } = setup()
    fire('pointerdown', 1)
    fire('pointerdown', 2)
    fire('pointerup', 1)
    const change = arrive()
    await wait(1_000)
    expect(change.isThrough).toBe(false)
    fire('pointerup', 2)
    await wait(400)
    expect(change.isThrough).toBe(true)
  })

  it('does not wait for ever for a pointer whose release got lost, and forgets it with the next touch', async () => {
    const { fire, arrive } = setup()
    fire('pointerdown', 1)
    const change = arrive()
    await wait(4_900)
    expect(change.isThrough).toBe(false)
    await wait(200)
    expect(change.isThrough).toBe(true)

    fire('pointerdown', 7, true)
    fire('pointerup', 7, true)
    const next = arrive()
    await wait(400)
    expect(next.isThrough).toBe(true)
  })

  it('stops listening', async () => {
    const { hold, fire, arrive } = setup()
    hold.stop()
    fire('pointerdown')
    const change = arrive()
    await wait(0)
    expect(change.isThrough).toBe(true)
  })
})
