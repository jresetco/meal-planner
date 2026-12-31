import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EARLY_LOCK_SCRIPT, releaseEarlyLock } from './early-lock'
import { POCKET_LOCK_KEY } from './pocket-lock'

/** A page on which the script has run. */
function open(pathname: string, getItem: (key: string) => string | null) {
  const page = new EventTarget()
  runInNewContext(EARLY_LOCK_SCRIPT, { window: page, location: { pathname }, localStorage: { getItem }, setTimeout })
  vi.stubGlobal('window', page)
  /** Whether a click gets through. */
  return () => page.dispatchEvent(new Event('click', { cancelable: true }))
}
const locked = (key: string) => (key === POCKET_LOCK_KEY ? 't1' : null)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('swallows clicks on the locked list until it is released', () => {
  const click = open('/trips/t1', locked)
  expect(click()).toBe(false)
  releaseEarlyLock()
  expect(click()).toBe(true)
})

it('ends by itself when the scripts never start', () => {
  const click = open('/trips/t1', locked)
  vi.advanceTimersByTime(9_000)
  expect(click()).toBe(false)
  vi.advanceTimersByTime(1_000)
  expect(click()).toBe(true)
})

it('ends when a script fails to load, and not with a picture', () => {
  const click = open('/trips/t1', locked)
  const fail = (tagName: string) => {
    const event = new Event('error')
    Object.defineProperty(event, 'target', { value: { tagName } })
    window.dispatchEvent(event)
  }
  fail('IMG')
  expect(click()).toBe(false)
  fail('SCRIPT')
  expect(click()).toBe(true)
})

it.each<[string, string, (key: string) => string | null]>([
  ['another trip', '/trips/t2', locked],
  ['another page', '/', locked],
  ['no lock', '/trips/t1', () => null],
  ['no storage', '/trips/t1', () => { throw new Error('SecurityError') }],
])('leaves the page alone with %s', (_, path, getItem) => {
  expect(open(path, getItem)()).toBe(true)
  expect(releaseEarlyLock).not.toThrow()
})
