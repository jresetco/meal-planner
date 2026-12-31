import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tripsApi, universalItemsApi } from './api'
import {
  isOffline, isServerWell, isSilent, needsConnection, noteAnswer, noteFailing, noteWell, onRetry, subscribeToConnection,
} from './connection'
import { clearMessage, getMessage } from './messages'

/** Requests that nobody answers, until `answer` is set. */
let answer: (() => Response) | null

beforeEach(() => {
  vi.useFakeTimers()
  answer = null
  // The real one doesn't follow the fake timers.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), ms)
    return controller.signal
  })
  vi.stubGlobal('fetch', (_url: string, { signal }: { signal: AbortSignal }) =>
    answer
      ? Promise.resolve(answer())
      : new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))))
})
afterEach(() => {
  noteAnswer()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** How long a request that nobody answers is waited for. */
async function limitOf(send: () => Promise<unknown>) {
  let isDone = false
  void send().then(() => { isDone = true })
  for (let seconds = 0; seconds <= 200; seconds++) {
    if (isDone) return seconds
    await wait(1_000)
  }
  return Infinity
}

describe('time limits', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['changing an item', () => tripsApi.updateItem('t', 'i', { isChecked: true })],
    ['adding an item', () => tripsApi.addItem('t', { name: 'Foil' })],
    ['removing an item', () => tripsApi.removeItem('t', 'i')],
    ['loading the trip again', () => tripsApi.get('t')],
    ['changing a universal item', () => universalItemsApi.update('u', { isBought: true })],
    ['loading the universal list again', () => universalItemsApi.list()],
  ])('%s is given up soon', async (_, send) => {
    expect(await limitOf(send)).toBe(10)
  })

  it.each<[string, () => Promise<unknown>]>([
    ['creating a trip', () => tripsApi.create({ text: 'a' })],
    ['adding meals', () => tripsApi.addLines('t', 'a')],
    ['changing a meal', () => tripsApi.updateLine('t', 'l', { outcome: 'SIMPLE_MEAL' })],
    ['matching', () => tripsApi.resolve('t')],
    ['building', () => tripsApi.build('t')],
    ['rebuilding', () => tripsApi.rebuild('t')],
  ])('%s can wait for the AI', async (_, send) => {
    expect(await limitOf(send)).toBe(120)
  })
})

describe('isSilent', () => {
  const check = () => tripsApi.updateItem('t', 'i', { isChecked: true })

  it('is noticed after ten seconds without an answer, until there is one', async () => {
    void check()
    await wait(9_900)
    expect(isSilent()).toBe(false)
    await wait(200)
    expect(isSilent()).toBe(true)
    answer = () => new Response('{}')
    await tripsApi.active()
    expect(isSilent()).toBe(false)
  })

  it('is not noticed while other requests are answered', async () => {
    void tripsApi.addLines('t', 'a')
    await wait(6_000)
    answer = () => new Response('{}')
    await tripsApi.active()
    await wait(30_000)
    expect(isSilent()).toBe(false)
  })

  it('goes by the first of several changes, also when one was given up meanwhile', async () => {
    void check()
    await wait(6_000)
    void check()
    await wait(4_100)
    expect(isSilent()).toBe(true)
    await wait(20_000)
    expect(isSilent()).toBe(true)
  })
})

describe('isOffline', () => {
  it('holds as long as the poller or the outbox fails', () => {
    const listener = vi.fn()
    const stop = subscribeToConnection(listener)
    noteFailing('poll', true)
    noteFailing('outbox', true)
    noteFailing('poll', false)
    expect(isOffline()).toBe(true)
    noteFailing('outbox', false)
    expect(isOffline()).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
  })

  it('has the other one try again as soon as one works', () => {
    const [poll, outbox] = [vi.fn(), vi.fn()]
    const stops = [onRetry('poll', poll), onRetry('outbox', outbox)]
    noteFailing('outbox', true)
    noteFailing('poll', true)
    noteFailing('outbox', false)
    expect(poll).toHaveBeenCalledOnce()
    expect(outbox).not.toHaveBeenCalled()
    noteFailing('poll', false)
    stops.forEach(stop => stop())
  })

  it('says what needs a connection, and tries at once', () => {
    const retry = vi.fn()
    const stop = onRetry('poll', retry)
    expect(needsConnection('Finishing a trip')).toBe(false)
    noteFailing('poll', true)
    expect(needsConnection('Finishing a trip')).toBe(true)
    expect(getMessage()?.text).toBe('Finishing a trip needs a connection. Try again when you are back online.')
    expect(retry).toHaveBeenCalledOnce()
    stop()
    noteFailing('poll', false)
    clearMessage()
  })
})

it('knows whether the server has answered properly since', () => {
  // Later than anything the tests above were answered.
  vi.setSystemTime(Date.now() + 1_000_000)
  const before = Date.now() - 1
  expect(isServerWell(before)).toBe(false)
  noteWell()
  expect(isServerWell(before)).toBe(true)
})
