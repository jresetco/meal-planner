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
  /** Show data saved earlier, unless there is some from the server. */
  assume: (data: T) => void
  /** Put in what became known outside of `mutate`. */
  commit: (change: (data: T) => T) => void
  /** What `overlay` adds has changed. */
  touch: () => void
}

/** What a store needs when some of its changes are sent by something else. */
export interface StoreOptions<T> {
  onStart?: () => void
  onFailure?: (failure: ApiFailure) => void
  /** Gets everything the server says. */
  onData?: (data: T) => void
  /** Changes sent elsewhere, applied to what the server said. Must be pure. */
  overlay?: (data: T) => T
  /** Runs before every change, in its turn. A failure takes the place of the change. */
  before?: () => Promise<ApiFailure | null>
}

export interface Sync<T> {
  /** Whether nothing was changed or loaded, and no other sync begun, since the start. */
  isCurrent: () => boolean
  /** Take the loaded data over. False, and nothing done, when it is no longer current. */
  apply: (data: T) => boolean
}

/** Failures after which the server may hold something else than what is shown. */
const NEEDS_RELOAD: ApiFailure['reason'][] = ['network', 'server', 'not_found', 'wrong_status', 'leftovers_changed']

/** Runs calls one after another. */
export function createQueue() {
  let last: Promise<unknown> = Promise.resolve()
  return <R>(run: () => Promise<R>): Promise<R> => {
    const result = last.then(run)
    last = result.catch(() => undefined)
    return result
  }
}

export function createStore<T>(
  load: () => Promise<ApiResult<T>>,
  { onStart, onFailure, onData, overlay, before }: StoreOptions<T> = {}
): Store<T> {
  let server: T | null = null
  let error: ApiFailure | null = null
  const inOrder = createQueue()
  /** For each call under way, what was committed since it began: its answer may be older than that. */
  const underway = new Set<((data: T) => T)[]>()
  let sending = 0
  /** Goes up with every change or sync that begins and every load that ends. */
  let revision = 0
  /** How many syncs were taken over. */
  let synced = 0
  let unsent: ((data: T) => T)[] = []
  let state: StoreState<T> = { data: null, error: null, saving: false }
  const listeners = new Set<() => void>()

  const publish = () => {
    let data = server !== null && overlay ? overlay(server) : server
    for (const apply of unsent) data = data === null ? null : apply(data)
    state = { data, error, saving: sending > 0 }
    listeners.forEach(listener => listener())
  }

  const setServer = (data: T) => {
    server = data
    onData?.(data)
  }

  /** Runs a call. `take` is for data that its answer brought. */
  const during = async <R>(call: () => Promise<R>): Promise<{ result: R; take: (data: T) => void }> => {
    const meanwhile: ((data: T) => T)[] = []
    underway.add(meanwhile)
    try {
      return { result: await call(), take: data => setServer(meanwhile.reduce((current, change) => change(current), data)) }
    } finally {
      underway.delete(meanwhile)
    }
  }

  const refresh = () =>
    inOrder(async () => {
      const syncsBefore = synced
      const { result, take } = await during(load)
      // A sync finished meanwhile. This answer may be older, and the next sync asks only for what is newer than its own.
      if (synced !== syncsBefore) return result
      if (result.ok) take(result.data)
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
        const failure = await before?.()
        const { result, take } = await during(async () => failure ?? (await send()))
        if (result.ok && server !== null) take(commit(server, result.data))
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
          setServer(data)
          error = null
          revision++
          synced++
          publish()
          return true
        },
      }
    },
    assume(data) {
      if (server !== null) return
      server = data
      publish()
    },
    commit(change) {
      revision++
      for (const meanwhile of underway) meanwhile.push(change)
      if (server !== null) setServer(change(server))
      publish()
    },
    touch: publish,
  }
}
