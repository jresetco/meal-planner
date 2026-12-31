import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiFailure, ApiResult } from '../request'
import { draftItem } from '../trip-changes'
import type { Trip, TripItem } from '../types'
import { describeChange, newId, seenBefore, withQueued, withStored, type QueuedChange } from './changes'
import { createOutbox, memoryStorage, type ChangeStorage, type OtherTabs, type TabMessage } from './outbox'

const stored = (id: string, fields: Partial<TripItem> = {}): TripItem =>
  ({ ...draftItem(id, { name: id, section: 'PRODUCE' }), ...fields })
const failure = (reason: 'network' | 'server' | 'unauthorized' | 'not_found' | 'wrong_status' | 'validation'): ApiFailure =>
  ({ ok: false, reason, message: reason })
const OFFLINE = failure('network')

/** Tabs of one browser: what one tells, the others hear a little later. */
function browser() {
  const all: ((message: TabMessage) => void)[] = []
  let running: Promise<unknown> = Promise.resolve()
  const tab = (): OtherTabs => {
    let own: (message: TabMessage) => void
    return {
      listen: listener => all.push(own = listener),
      tell: message => all.filter(listener => listener !== own).forEach(listener => queueMicrotask(() => listener(message))),
    }
  }
  const exclusive = <R>(run: () => Promise<R>): Promise<R> => {
    const result = running.then(run)
    running = result.catch(() => undefined)
    return result
  }
  return { tab, exclusive }
}

/** A server that remembers what it was sent, and fails as told. */
function setUp({ storage = memoryStorage(), ...options }: Partial<Parameters<typeof createOutbox>[0]> = {}) {
  const sent: { change: QueuedChange; ageMs: number; isLate: boolean }[] = []
  const server = {
    failWith: null as ApiFailure | null,
    answer: (change: QueuedChange): ApiResult<TripItem> => ({
      ok: true,
      data: change.action.kind === 'add'
        ? stored(change.itemId, { name: change.itemName })
        : stored(change.itemId, { isChecked: change.action.input.isChecked ?? false }),
    }),
  }
  const onOvertaken = vi.fn()
  const onProblem = vi.fn()
  const outbox = createOutbox({
    storage,
    onOvertaken,
    onProblem,
    send: async (change, timing) => {
      sent.push({ change, ...timing })
      return server.failWith ?? server.answer(change)
    },
    ...options,
  })
  const check = (itemId: string, isChecked = true, tripId = 't') =>
    outbox.add({ tripId, itemId, itemName: itemId, input: { isChecked } })
  const add = (name: string, tripId = 't') => outbox.add({ tripId, itemName: name, input: { name } })
  return { outbox, sent, server, storage, onOvertaken, onProblem, check, add, names: () => sent.map(({ change }) => change.itemName) }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
})
afterEach(() => vi.useRealTimers())

describe('with a connection', () => {
  it('sends a change at once, as one that did not wait', async () => {
    const { outbox, sent, storage, check } = setUp()
    expect(await check('a')).toMatchObject({ ok: true, data: { id: 'a', isChecked: true } })
    expect(sent).toMatchObject([{ isLate: false }])
    expect(outbox.getState()).toMatchObject({ unsent: 0, problem: null, justSent: 0 })
    await vi.waitFor(async () => expect(await storage.read()).toEqual([]))
  })

  it('saves a change on the device before it is sent', async () => {
    const storage = memoryStorage()
    const saved: number[] = []
    const { check } = setUp({
      storage, send: async change => {
        saved.push((await storage.read()).length)
        return { ok: true, data: stored(change.itemId) }
      },
    })
    await check('a')
    expect(saved).toEqual([1])
  })

  it('takes further changes while one is on its way, and sends them in order', async () => {
    let answer = () => {}
    const sent: string[] = []
    const { outbox, check } = setUp({
      send: change => new Promise(resolve => {
        sent.push(change.itemId)
        answer = () => resolve({ ok: true, data: stored(change.itemId) })
      }),
    })
    const all = ['a', 'b', 'c'].map(id => check(id))
    expect(outbox.getState().unsent).toBe(3)
    for (const expected of [['a'], ['a', 'b'], ['a', 'b', 'c']]) {
      await vi.waitFor(() => expect(sent).toEqual(expected))
      answer()
    }
    expect(await Promise.all(all)).toHaveLength(3)
    expect(outbox.getState().unsent).toBe(0)
  })

  it('hands a refusal back and keeps nothing', async () => {
    const { outbox, server, check, storage } = setUp()
    server.failWith = failure('not_found')
    expect(await check('a')).toEqual(failure('not_found'))
    expect(outbox.getState()).toMatchObject({ unsent: 0, refused: [] })
    await vi.waitFor(async () => expect(await storage.read()).toEqual([]))
  })

  it('drops what was done to an item that could not be added', async () => {
    const { outbox, sent, server, add } = setUp()
    server.failWith = failure('validation')
    const added = add('Foil')
    const [{ itemId }] = outbox.getChanges()
    const checked = outbox.add({ tripId: 't', itemId, itemName: 'Foil', input: { isChecked: true } })
    expect([await added, await checked]).toEqual([failure('validation'), failure('validation')])
    expect(sent).toHaveLength(1)
  })
})

describe('without a connection', () => {
  it('keeps the changes, tells at once that they wait, and sends them in order later', async () => {
    const { outbox, sent, server, storage, onProblem, check, add, names } = setUp()
    server.failWith = OFFLINE
    expect(await check('a')).toEqual({ ok: true, data: null })
    expect(await add('Foil')).toEqual({ ok: true, data: null })
    expect(await check('b')).toEqual({ ok: true, data: null })
    await outbox.flush()
    expect(outbox.getState()).toMatchObject({ unsent: 3, problem: OFFLINE })
    expect(onProblem).toHaveBeenLastCalledWith(OFFLINE)
    expect((await storage.read()).map(change => change.itemName)).toEqual(['a', 'Foil', 'b'])

    server.failWith = null
    sent.length = 0
    vi.setSystemTime(Date.now() + 60_000)
    expect(await outbox.flush()).toBeNull()
    expect(names()).toEqual(['a', 'Foil', 'b'])
    expect(sent.every(({ ageMs, isLate }) => isLate && ageMs >= 59_000)).toBe(true)
    expect(outbox.getState()).toMatchObject({ unsent: 0, problem: null, justSent: 3 })
    expect(onProblem).toHaveBeenLastCalledWith(null)
    expect(await storage.read()).toEqual([])
    vi.advanceTimersByTime(5_000)
    expect(outbox.getState().justSent).toBe(0)
  })

  it('tries again by itself, less and less often', async () => {
    const { sent, server, check } = setUp()
    server.failWith = OFFLINE
    await check('a')
    for (const pause of [2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
      const count = sent.length
      await vi.advanceTimersByTimeAsync(pause - 1)
      expect(sent).toHaveLength(count)
      await vi.advanceTimersByTimeAsync(1)
      expect(sent).toHaveLength(count + 1)
    }
    server.failWith = null
    await vi.advanceTimersByTimeAsync(30_000)
    const count = sent.length
    await vi.advanceTimersByTimeAsync(120_000)
    expect(sent).toHaveLength(count)
  })

  it('sends the same id again when the answer was lost', async () => {
    const { outbox, sent, server, add } = setUp()
    server.failWith = OFFLINE
    await add('Foil')
    server.failWith = null
    await outbox.flush()
    expect(sent).toHaveLength(2)
    expect(sent[0].change.id).toBe(sent[1].change.id)
  })

  it('survives a reload and an app that was closed, in order', async () => {
    const storage = memoryStorage()
    const before = setUp({ storage })
    before.server.failWith = OFFLINE
    await before.add('Foil')
    const [{ itemId }] = before.outbox.getChanges()
    await before.outbox.add({ tripId: 't', itemId, itemName: 'Foil', input: { quantity: 2 }, seen: { quantity: null } })
    await before.check('a')

    const after = setUp({ storage })
    after.outbox.start()
    await vi.waitFor(() => expect(after.outbox.getState()).toMatchObject({ unsent: 0, justSent: 3 }))
    expect(after.sent.map(({ change }) => change.itemId)).toEqual([itemId, itemId, 'a'])
    // What the server filled in for the new item can't be told from someone else's change.
    expect(after.sent[1].change.action).toEqual({ kind: 'change', input: { quantity: 2 } })
    expect(await storage.read()).toEqual([])
  })

  it('keeps everything when the session ended, and does not ask again by itself', async () => {
    const { outbox, server, sent, check, onProblem } = setUp()
    server.failWith = failure('unauthorized')
    expect(await check('a')).toEqual({ ok: true, data: null })
    expect(outbox.getState()).toMatchObject({ unsent: 1, problem: { reason: 'unauthorized' } })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(sent).toHaveLength(1)
    server.failWith = null
    await outbox.flush()
    expect(outbox.getState()).toMatchObject({ unsent: 0, justSent: 1 })
    expect(onProblem).toHaveBeenLastCalledWith(null)
  })

  it('says when the device cannot save changes, and still sends them', async () => {
    const storage: ChangeStorage = {
      read: async () => { throw new Error('gone') }, write: async () => { throw new Error('full') },
    }
    const { outbox, server, check, names } = setUp({ storage })
    server.failWith = OFFLINE
    outbox.start()
    await check('a')
    await check('b')
    expect(outbox.getState()).toMatchObject({ unsent: 2, isDurable: false })
    server.failWith = null
    await outbox.flush()
    expect(outbox.getState().unsent).toBe(0)
    expect(names().slice(-2)).toEqual(['a', 'b'])
  })

  it('saves what the device could not take before along with the next change', async () => {
    const saved = memoryStorage()
    let isFull = true
    const storage: ChangeStorage = {
      ...saved, write: change => (isFull ? Promise.reject(new Error('full')) : saved.write(change)),
    }
    const { outbox, server, check } = setUp({ storage })
    server.failWith = OFFLINE
    await check('a')
    isFull = false
    await check('b')
    expect((await saved.read()).map(change => change.itemId)).toEqual(['a', 'b'])
    expect(outbox.getState().isDurable).toBe(true)
  })
})

describe('what cannot be saved after waiting', () => {
  it('stays with its reason until it was read, also after a reload', async () => {
    const storage = memoryStorage()
    const { outbox, server, check, add } = setUp({ storage })
    server.failWith = OFFLINE
    await check('a')
    await add('Foil')
    await outbox.flush()
    // The other shopper finished the trip.
    server.failWith = failure('wrong_status')
    expect(await outbox.flush()).toBeNull()
    expect(outbox.getState()).toMatchObject({ unsent: 0, justSent: 0 })
    expect(outbox.getState().refused.map(change => [change.itemName, describeChange(change), change.refused?.text])).toEqual([
      ['a', 'checked off', 'The trip was finished on another device.'],
      ['Foil', 'added', 'The trip was finished on another device.'],
    ])

    const reloaded = setUp({ storage })
    reloaded.outbox.start()
    await vi.waitFor(() => expect(reloaded.outbox.getState().refused).toHaveLength(2))
    expect(reloaded.sent).toEqual([])
    await reloaded.outbox.dismissRefused()
    expect(reloaded.outbox.getState().refused).toEqual([])
    expect(await storage.read()).toEqual([])
  })

  it('can be sent once more after the trip was reopened', async () => {
    const { outbox, server, check, storage } = setUp()
    server.failWith = OFFLINE
    await check('a')
    server.failWith = failure('wrong_status')
    await outbox.flush()
    expect(outbox.getState().refused).toHaveLength(1)
    server.failWith = null
    expect(await outbox.resendRefused()).toBeNull()
    expect(outbox.getState()).toMatchObject({ unsent: 0, refused: [], justSent: 1 })
    expect(await storage.read()).toEqual([])
  })

  it('does not hold up the changes after it', async () => {
    const { outbox, server, check } = setUp()
    server.failWith = OFFLINE
    await check('gone')
    await check('b')
    await outbox.flush()
    server.failWith = null
    const { answer } = server
    server.answer = change => (change.itemId === 'gone' ? failure('not_found') : answer(change))
    await outbox.flush()
    expect(outbox.getState()).toMatchObject({ unsent: 0, justSent: 1, refused: [{ itemId: 'gone' }] })
  })

  it('tells when a later check-off of someone else was kept', async () => {
    const { outbox, server, check, onOvertaken } = setUp()
    server.failWith = OFFLINE
    await check('a')
    server.failWith = null
    server.answer = change => ({ ok: true, data: stored(change.itemId, { isChecked: false }) })
    await outbox.flush()
    expect(onOvertaken).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ itemId: 'a' }))
  })
})

describe('when the server fails', () => {
  it('keeps a change however long the server answers nothing properly', async () => {
    const { outbox, server, check } = setUp({ isServerWell: () => false })
    server.failWith = failure('server')
    expect(await check('a')).toEqual({ ok: true, data: null })
    for (let n = 0; n < 20; n++) expect(await outbox.flush()).toEqual(failure('server'))
    expect(outbox.getState()).toMatchObject({ unsent: 1, refused: [] })
  })

  it('gives a change up, with a reason, when only that one keeps failing', async () => {
    const { outbox, server, check, sent } = setUp()
    server.failWith = failure('server')
    await check('a')
    for (let n = 2; n < 6; n++) expect(await outbox.flush()).toEqual(failure('server'))
    await outbox.flush()
    expect(sent).toHaveLength(6)
    expect(outbox.getState()).toMatchObject({ unsent: 0, refused: [{ itemId: 'a', refused: { reason: 'server' } }] })
  })
})

describe('two tabs', () => {
  const twoTabs = () => {
    const storage = memoryStorage()
    const { tab, exclusive } = browser()
    const [one, two] = [tab(), tab()].map(tabs => setUp({ storage, tabs, exclusive }))
    return { storage, one, two }
  }

  it('send each change once, in the order they were made', async () => {
    const { storage, one, two } = twoTabs()
    one.server.failWith = two.server.failWith = OFFLINE
    await one.check('a')
    vi.setSystemTime(Date.now() + 1_000)
    await two.check('b')
    vi.setSystemTime(Date.now() + 1_000)
    await one.check('a', false)
    await vi.waitFor(() => expect([one, two].map(({ outbox }) => outbox.getState().unsent)).toEqual([3, 3]))

    const order: string[] = []
    for (const { server, sent } of [one, two]) {
      sent.length = 0
      server.failWith = null
      const { answer } = server
      server.answer = change => {
        order.push(`${change.itemId} ${change.action.kind === 'change' && change.action.input.isChecked}`)
        return answer(change)
      }
    }
    await Promise.all([one.outbox.flush(), two.outbox.flush()])
    expect(order).toEqual(['a true', 'b true', 'a false'])
    expect(await storage.read()).toEqual([])
    await vi.waitFor(() => expect([one, two].map(({ outbox }) => outbox.getState())).toMatchObject([
      { unsent: 0, problem: null }, { unsent: 0, problem: null },
    ]))
  })

  it('tell each other what the server answered', async () => {
    const { one, two } = twoTabs()
    const heard = vi.fn()
    two.outbox.subscribe(event => event && heard(event.type, event.change.itemId))
    await one.check('a')
    await vi.waitFor(() => expect(heard).toHaveBeenCalledExactlyOnceWith('saved', 'a'))
    expect(two.sent).toEqual([])
  })

  it('stop together when one signs out', async () => {
    const { tab } = browser()
    const onSignedOut = vi.fn()
    const first = tab()
    const { outbox, server, check } = setUp({ tabs: tab(), onSignedOut })
    server.failWith = OFFLINE
    await check('a')
    first.tell({ type: 'signed-out' })
    await vi.waitFor(() => expect(onSignedOut).toHaveBeenCalledOnce())
    expect(outbox.getState().unsent).toBe(0)
  })
})

it('sends and keeps nothing after signing out', async () => {
  const { outbox, sent, server, check, storage } = setUp()
  server.failWith = OFFLINE
  await check('a')
  outbox.close()
  expect(outbox.getState()).toMatchObject({ unsent: 0, problem: null })
  const count = sent.length
  await check('b')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(sent).toHaveLength(count)
  expect(await storage.read()).toHaveLength(1)
})

describe('withQueued', () => {
  const trip = { id: 't', sectionOrder: ['PRODUCE', 'OTHER'], items: [stored('a'), stored('b')] } as unknown as Trip

  it('shows the unsent changes of this trip on top of what the server said', async () => {
    const { outbox, server, check, add } = setUp()
    server.failWith = OFFLINE
    await check('a')
    await add('Foil')
    const added = outbox.getChanges()[1].itemId
    await outbox.add({ tripId: 't', itemId: added, itemName: 'Foil', input: { quantity: 3 } })
    await check('b', true, 'another-trip')
    const shown = withQueued(trip, outbox.getChanges())
    expect(shown.items?.map(item => [item.name, item.isChecked, item.quantity]))
      .toEqual([['b', false, null], ['a', true, null], ['Foil', false, 3]])

    // The server had saved it, but its answer got lost.
    const reloaded = withQueued(withStored(trip, stored(added, { name: 'Foil' })), outbox.getChanges())
    expect(reloaded.items?.filter(item => item.name === 'Foil')).toMatchObject([{ section: 'PRODUCE', quantity: 3 }])
  })
})

it('remembers what the changed fields showed', () => {
  const item = stored('a', { quantity: 1, unit: 'cup' })
  expect(seenBefore(item, { quantity: 2, unit: 'cup' })).toEqual({ quantity: 1, unit: 'cup' })
  expect(seenBefore(item, { isChecked: true })).toBeUndefined()
})

it('makes ids like those of the server', () => {
  expect(newId()).toMatch(/^c[a-z0-9]{24}$/)
  expect(newId()).not.toBe(newId())
})
