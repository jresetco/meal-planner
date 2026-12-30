import { describe, expect, it } from 'vitest'
import { createKeepAwake, type AwakeState } from './keep-awake'

/** Lets everything that only waits for promises happen. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

function setup({ refuses = false, hidden = false } = {}) {
  const page = Object.assign(new EventTarget(), { hidden })
  const view = new EventTarget()
  const states: AwakeState[] = []
  const phone = { refuses, requests: 0, held: [] as (EventTarget & { released: boolean })[] }
  const request = async () => {
    phone.requests++
    if (phone.refuses) throw new DOMException('no', 'NotAllowedError')
    const sentinel = Object.assign(new EventTarget(), {
      released: false,
      type: 'screen' as const,
      onrelease: null,
      async release() {
        sentinel.released = true
        phone.held = phone.held.filter(other => other !== sentinel)
        sentinel.dispatchEvent(new Event('release'))
      },
    })
    phone.held.push(sentinel)
    return sentinel as unknown as WakeLockSentinel
  }
  const keeper = createKeepAwake({ wakeLock: { request }, page, view, onState: state => states.push(state) })
  const show = (isShown: boolean) => {
    page.hidden = !isShown
    // The phone takes the lock back from a page that is out of sight.
    if (!isShown) for (const sentinel of phone.held) void (sentinel as unknown as WakeLockSentinel).release()
    page.dispatchEvent(new Event('visibilitychange'))
  }
  return { keeper, view, states, phone, show }
}

describe('createKeepAwake', () => {
  it('keeps the screen on until it is stopped', async () => {
    const { keeper, states, phone } = setup()
    expect(await keeper.ask()).toBe(true)
    expect(states).toEqual(['asking', 'on'])
    expect(phone.held).toHaveLength(1)
    keeper.stop()
    expect(phone.held).toHaveLength(0)
    expect(states.at(-1)).toBe('off')
  })

  it('asks again when the page is back in front', async () => {
    const { keeper, states, phone, show } = setup()
    await keeper.ask()
    show(false)
    expect(states.at(-1)).toBe('waiting')
    await settle()
    expect(phone.requests).toBe(1)
    show(true)
    await settle()
    expect(states.at(-1)).toBe('on')
    expect(phone.held).toHaveLength(1)
  })

  it.each(['touchend', 'click', 'keydown'])('after a refusal, asks again with the next %s', async type => {
    const { keeper, view, states, phone } = setup({ refuses: true })
    expect(await keeper.ask()).toBe(false)
    expect(states.at(-1)).toBe('waiting')
    view.dispatchEvent(new Event(type))
    await settle()
    expect(states.at(-1)).toBe('waiting')
    phone.refuses = false
    view.dispatchEvent(new Event(type))
    await settle()
    expect(states.at(-1)).toBe('on')
    // Nothing more is asked while it holds.
    view.dispatchEvent(new Event(type))
    await settle()
    expect(phone.requests).toBe(3)
  })

  it('says so when the phone takes it back, as with a low battery', async () => {
    const { keeper, states, phone } = setup()
    await keeper.ask()
    await (phone.held[0] as unknown as WakeLockSentinel).release()
    await settle()
    expect(states.at(-1)).toBe('waiting')
    expect(phone.requests).toBe(1)
  })

  it('asks once for a touch and the click that follows it', async () => {
    const { keeper, view, phone } = setup()
    view.dispatchEvent(new Event('touchend'))
    view.dispatchEvent(new Event('click'))
    expect(await keeper.ask()).toBe(true)
    expect(phone.requests).toBe(1)
  })

  it('gives back a lock that arrives after it was stopped, and listens no more', async () => {
    const { keeper, view, states, phone, show } = setup()
    const answer = keeper.ask()
    keeper.stop()
    expect(await answer).toBe(false)
    expect(phone.held).toHaveLength(0)
    view.dispatchEvent(new Event('touchend'))
    show(true)
    await settle()
    expect(phone.requests).toBe(1)
    expect(states.at(-1)).toBe('off')
  })
})
