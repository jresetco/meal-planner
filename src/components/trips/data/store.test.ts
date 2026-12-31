import { describe, expect, it, vi } from 'vitest'
import type { ApiFailure, ApiResult } from './request'
import { createStore } from './store'

type Data = Record<string, number>

/** A server call that is answered by hand. */
function call<T>() {
  let answer: (result: ApiResult<T>) => void = () => {}
  const result = new Promise<ApiResult<T>>(resolve => { answer = resolve })
  return { send: () => result, answer }
}
const failure = (reason: 'validation' | 'network'): ApiFailure => ({ ok: false, reason, message: reason })
const set = (key: string, value: number) => (data: Data): Data => ({ ...data, [key]: value })

async function loaded(onFailure?: (f: ApiFailure) => void) {
  const load = vi.fn(async (): Promise<ApiResult<Data>> => ({ ok: true, data: { a: 0, b: 0 } }))
  const store = createStore<Data>(load, { onFailure })
  await store.refresh()
  return { store, load }
}

describe('createStore', () => {
  it('shows a change at once and keeps the server answer', async () => {
    const { store } = await loaded()
    const { send, answer } = call<number>()
    const done = store.mutate({ optimistic: set('a', 1), send, commit: (data, n) => set('a', n)(data) })
    expect(store.getState()).toMatchObject({ data: { a: 1 }, saving: true })
    answer({ ok: true, data: 5 })
    await done
    expect(store.getState()).toMatchObject({ data: { a: 5 }, saving: false })
  })

  it('undoes only the change that failed', async () => {
    const onFailure = vi.fn()
    const { store, load } = await loaded(onFailure)
    const first = call<number>()
    const second = call<number>()
    const one = store.mutate({ optimistic: set('a', 1), send: first.send, commit: (data, n) => set('a', n)(data) })
    const two = store.mutate({ optimistic: set('b', 2), send: second.send, commit: (data, n) => set('b', n)(data) })
    first.answer(failure('validation'))
    await one
    expect(store.getState().data).toEqual({ a: 0, b: 2 })
    second.answer({ ok: true, data: 2 })
    await two
    expect(store.getState().data).toEqual({ a: 0, b: 2 })
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(failure('validation'))
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('sends one change after another', async () => {
    const { store } = await loaded()
    const first = call<number>()
    const send = vi.fn(async (): Promise<ApiResult<number>> => ({ ok: true, data: 2 }))
    const one = store.mutate({ send: first.send, commit: data => data })
    const two = store.mutate({ send, commit: data => data })
    await Promise.resolve()
    expect(send).not.toHaveBeenCalled()
    first.answer({ ok: true, data: 1 })
    await Promise.all([one, two])
    expect(send).toHaveBeenCalledOnce()
  })

  it('loads again when the answer got lost', async () => {
    const { store, load } = await loaded()
    await store.mutate({ optimistic: set('a', 1), send: async () => failure('network'), commit: data => data })
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    expect(store.getState().data).toEqual({ a: 0, b: 0 })
  })

  it('keeps earlier data when loading again fails', async () => {
    const load = vi.fn(async (): Promise<ApiResult<Data>> => failure('network'))
    load.mockResolvedValueOnce({ ok: true, data: { a: 1 } })
    const store = createStore<Data>(load)
    await store.refresh()
    await store.refresh()
    expect(store.getState()).toMatchObject({ data: { a: 1 }, error: { reason: 'network' } })
  })
})

describe('commit', () => {
  it('is kept when a load or change that began before answers with older data', async () => {
    const { store, load } = await loaded()
    const slow = call<Data>()
    load.mockImplementationOnce(slow.send)
    const loading = store.refresh()
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    store.commit(set('a', 1))
    slow.answer({ ok: true, data: { a: 0, b: 5 } })
    await loading
    expect(store.getState().data).toEqual({ a: 1, b: 5 })

    const change = call<Data>()
    const send = vi.fn(change.send)
    const done = store.mutate<Data>({ send, commit: (_, data) => data })
    await vi.waitFor(() => expect(send).toHaveBeenCalled())
    store.commit(set('a', 2))
    change.answer({ ok: true, data: { a: 0, b: 6 } })
    await done
    expect(store.getState().data).toEqual({ a: 2, b: 6 })
    await store.refresh()
    expect(store.getState().data).toEqual({ a: 0, b: 0 })
  })
})

describe('startSync', () => {
  const commit = (data: Data, n: number) => set('a', n)(data)

  it('takes over data loaded on the side', async () => {
    const { store } = await loaded()
    expect(store.startSync()?.apply({ a: 7, b: 7 })).toBe(true)
    expect(store.getState()).toMatchObject({ data: { a: 7, b: 7 }, error: null })
  })

  it('does not begin while a change is being sent', async () => {
    const { store } = await loaded()
    const { send, answer } = call<number>()
    const done = store.mutate({ optimistic: set('a', 1), send, commit })
    expect(store.startSync()).toBeNull()
    answer({ ok: true, data: 1 })
    await done
    expect(store.startSync()).not.toBeNull()
  })

  it('drops an answer that a change overtook, also when the change is already done', async () => {
    const { store } = await loaded()
    const sync = store.startSync()
    const { send, answer } = call<number>()
    const done = store.mutate({ optimistic: set('a', 1), send, commit })
    expect(sync?.apply({ a: 0, b: 9 })).toBe(false)
    expect(store.getState().data).toEqual({ a: 1, b: 0 })
    answer({ ok: true, data: 1 })
    await done
    expect(sync?.isCurrent()).toBe(false)
    expect(sync?.apply({ a: 0, b: 9 })).toBe(false)
    expect(store.getState().data).toEqual({ a: 1, b: 0 })
  })

  it('drops an answer that a load overtook', async () => {
    const { store } = await loaded()
    const sync = store.startSync()
    await store.refresh()
    expect(sync?.apply({ a: 9, b: 9 })).toBe(false)
  })

  it.each<[string, ApiResult<Data>]>([
    ['old data', { ok: true, data: { a: 0, b: 0 } }],
    ['a failure', failure('network')],
  ])('keeps what it took over when a load that began before ends with %s', async (_, late) => {
    const { store, load } = await loaded()
    const slow = call<Data>()
    load.mockImplementationOnce(slow.send)
    const loading = store.refresh()
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    expect(store.startSync()?.apply({ a: 7, b: 7 })).toBe(true)
    slow.answer(late)
    expect(await loading).toEqual(late)
    expect(store.getState()).toMatchObject({ data: { a: 7, b: 7 }, error: null })
  })

  it('makes way for a load that begins afterwards', async () => {
    const { store } = await loaded()
    store.startSync()?.apply({ a: 7, b: 7 })
    await store.refresh()
    expect(store.getState().data).toEqual({ a: 0, b: 0 })
  })

  it('drops an answer that is held back when the next sync begins', async () => {
    const { store } = await loaded()
    const held = store.startSync()
    const next = store.startSync()
    expect(held?.apply({ a: 1, b: 1 })).toBe(false)
    expect(next?.apply({ a: 2, b: 2 })).toBe(true)
  })
})
