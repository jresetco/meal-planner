/**
 * Data loaded from the server plus the user's changes that are still being sent.
 *
 * What is shown is the last answer from the server with the unsent changes
 * applied on top. A failed change is dropped, which undoes exactly that change
 * and no other. Calls run one after another, so an older answer never
 * overwrites a newer one.
 */
import type { ApiFailure, ApiResult } from './request'

export interface StoreState<T> {
  /** Null until the first load succeeds. */
  data: T | null
  /** Why the last load failed. Data from an earlier load is kept. */
  error: ApiFailure | null
  /** Whether a change is being sent. */
  saving: boolean
}

export interface Change<T, R> {
  /** The change as shown until the server answers. Must be pure: it can run several times. */
  optimistic?: (data: T) => T
  send: () => Promise<ApiResult<R>>
  /** Put the server's answer into the data. */
  commit: (data: T, answer: R) => T
}

export interface Store<T> {
  getState: () => StoreState<T>
  subscribe: (listener: () => void) => () => void
  /** Load again. Unsent changes stay visible. */
  refresh: () => Promise<ApiResult<T>>
  mutate: <R>(change: Change<T, R>) => Promise<ApiResult<R>>
  /**
   * Begin loading outside the queue, which a slow answer must not hold up. Null
   * while a change is being sent: the answer might miss it.
   */
  startSync: () => Sync<T> | null
}

export interface Sync<T> {
  /** Whether nothing was changed or loaded, and no other sync begun, since the start. */
  isCurrent: () => boolean
  /** Take the loaded data over. False, and nothing done, when it is no longer current. */
  apply: (data: T) => boolean
}

/** Failures after which the server may hold something else than what is shown. */
const NEEDS_RELOAD: ApiFailure['reason'][] = ['network', 'server', 'not_found', 'wrong_status']

export function createStore<T>(
  load: () => Promise<ApiResult<T>>,
  { onStart, onFailure }: { onStart?: () => void; onFailure?: (failure: ApiFailure) => void } = {}
): Store<T> {
  let server: T | null = null
  let error: ApiFailure | null = null
  let sending = 0
  /** Goes up with every change or sync that begins and every load that ends. */
  let revision = 0
  /** How many syncs were taken over. */
  let synced = 0
  let unsent: ((data: T) => T)[] = []
  let state: StoreState<T> = { data: null, error: null, saving: false }
  let last: Promise<unknown> = Promise.resolve()
  const listeners = new Set<() => void>()

  const publish = () => {
    let data = server
    for (const apply of unsent) data = data === null ? null : apply(data)
    state = { data, error, saving: sending > 0 }
    listeners.forEach(listener => listener())
  }

  const inOrder = <R>(run: () => Promise<R>): Promise<R> => {
    const result = last.then(run)
    last = result.catch(() => undefined)
    return result
  }

  const refresh = () =>
    inOrder(async () => {
      const before = synced
      const result = await load()
      // A sync finished meanwhile. This answer may be older, and the next sync asks only for what is newer than its own.
      if (synced !== before) return result
      if (result.ok) server = result.data
      error = result.ok ? null : result
      revision++
      publish()
      return result
    })

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    refresh,
    mutate({ optimistic, send, commit }) {
      onStart?.()
      sending++
      revision++
      if (optimistic) unsent = [...unsent, optimistic]
      publish()
      return inOrder(async () => {
        const result = await send()
        if (result.ok && server !== null) server = commit(server, result.data)
        unsent = unsent.filter(change => change !== optimistic)
        sending--
        publish()
        if (!result.ok) {
          onFailure?.(result)
          if (NEEDS_RELOAD.includes(result.reason)) void refresh()
        }
        return result
      })
    },
    startSync() {
      if (sending > 0) return null
      // One that is still held back must not be taken over after this one.
      const started = ++revision
      const isCurrent = () => revision === started
      return {
        isCurrent,
        apply(data) {
          if (!isCurrent()) return false
          server = data
          error = null
          revision++
          synced++
          publish()
          return true
        },
      }
    },
  }
}
