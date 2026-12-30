import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LeftoverAnswer } from '@/lib/trips/leftovers'
import { tripsApi } from './api'
import { createFinishAttempt, createFinishIds, orEarlierFinish } from './finish-attempt'
import type { Trip } from './types'

const choices = (choice: LeftoverAnswer['choice']): LeftoverAnswer[] =>
  [{ itemId: 'a', choice, name: 'Rice', quantity: null, unit: null }]

function memory() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) }
}

describe('the ids of this device', () => {
  it('are known after a reload, the last ten of them', () => {
    const storage = memory()
    const first = createFinishIds(() => storage).create()
    const later = Array.from({ length: 10 }, () => createFinishIds(() => storage).create())
    const reloaded = createFinishIds(() => storage)
    expect(later.every(reloaded.has)).toBe(true)
    expect(reloaded.has(first)).toBe(false)
    expect(reloaded.has('of-another-device')).toBe(false)
  })

  it('are known on the page itself without storage, or with nonsense in it', () => {
    const blocked = createFinishIds(() => { throw new Error('SecurityError') })
    expect(blocked.has(blocked.create())).toBe(true)
    expect(blocked.has('other')).toBe(false)
    const odd = createFinishIds(() => ({ getItem: () => '{"a":1}', setItem: () => {} }))
    expect(odd.has('a')).toBe(false)
  })
})

it('finishing gives up after ten seconds, so that a dead connection doesn\'t hold the dialog', async () => {
  const limit = vi.spyOn(AbortSignal, 'timeout')
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
  expect(await tripsApi.finish('t', choices('BOUGHT'), 'mine')).toMatchObject({ reason: 'network' })
  expect(limit).toHaveBeenCalledWith(10_000)
  vi.restoreAllMocks()
})

it('an attempt has one id for the same choices and another one for others', () => {
  const attempt = createFinishAttempt(createFinishIds(memory))
  const first = attempt.idFor(choices('BOUGHT'))
  const second = attempt.idFor(choices('LEAVE_OFF'))
  expect(second).not.toBe(first)
  expect(attempt.idFor(choices('BOUGHT'))).toBe(first)
  expect(attempt.idFor(choices('LEAVE_OFF'))).toBe(second)

  const without = attempt.idFor([])
  expect([first, second, without, 'other', null].map(finishId => attempt.hasChoicesIn({ finishId })))
    .toEqual([true, true, false, false, false])
})

describe('a finish that is refused because the trip is finished', () => {
  const refusal = { ok: false, reason: 'wrong_status', message: 'This trip was finished on another device' } as const
  const setup = (trips: Record<string, Partial<Trip> | null>) =>
    vi.spyOn(tripsApi, 'get').mockImplementation(async id => {
      const trip = trips[id]
      return trip ? { ok: true, data: { id, ...trip } as Trip } : { ok: false, reason: 'network', message: 'No answer' }
    })
  beforeEach(() => {
    const localStorage = memory()
    vi.stubGlobal('window', { localStorage })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('counts as done when an earlier one of this device was saved', async () => {
    const mine = createFinishAttempt().idFor(choices('BOUGHT'))
    setup({ old: { status: 'FINISHED', finishId: mine }, next: { status: 'ACTIVE' } })
    expect(await orEarlierFinish(refusal, 'old')).toMatchObject({ ok: true, data: { id: 'old', finishId: mine } })
    expect(await orEarlierFinish(refusal, 'old', 'next')).toMatchObject({ ok: true, data: { id: 'next' } })
  })

  it('stays refused after one of another device, and when only the old trip was finished', async () => {
    const mine = createFinishAttempt().idFor(choices('BOUGHT'))
    setup({
      theirs: { status: 'FINISHED', finishId: 'theirs' }, old: { status: 'FINISHED', finishId: mine }, next: { status: 'REVIEW' },
    })
    expect(await orEarlierFinish(refusal, 'theirs')).toBe(refusal)
    expect(await orEarlierFinish(refusal, 'old', 'next')).toBe(refusal)
  })

  it('claims nothing when the trip can\'t be loaded', async () => {
    const get = setup({ old: null })
    expect(await orEarlierFinish(refusal, 'old')).toMatchObject({ reason: 'network' })
    get.mockClear()
    const changed = { ...refusal, reason: 'leftovers_changed' } as const
    expect(await orEarlierFinish(changed, 'old')).toBe(changed)
    expect(get).not.toHaveBeenCalled()
  })
})
