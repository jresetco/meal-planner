/**
 * Changes to list items on their way to the server.
 *
 * Every change is shown and saved on the device at once, then sent; they go out
 * one at a time and in order. Without an answer a change stays and is sent again
 * later. One that the server refuses is undone: with a message right away, or,
 * when nobody waits for its answer any more, by staying in `refused` until the
 * user has read it. So nothing is lost without a word.
 *
 * All tabs share what is saved on the device. Each sends whatever is next there,
 * and only one at a time does.
 */
import type { ApiFailure, ApiResult } from '../request'
import { createQueue } from '../store'
import type { ItemChange, NewItem, TripItem } from '../types'
import { explainRefusal, newId, type QueuedChange } from './changes'

export interface ChangeStorage {
  /** The changes of the signed-in person. */
  read: () => Promise<QueuedChange[]>
  /** All of it or nothing. */
  write: (change: { put?: QueuedChange[]; remove?: string[] }) => Promise<void>
}

export type TabMessage =
  /** What is saved on the device has changed. */
  | { type: 'changed' }
  | { type: 'saved'; change: QueuedChange; item: TripItem }
  | { type: 'signed-out' }

export interface OtherTabs {
  tell: (message: TabMessage) => void
  listen: (listener: (message: TabMessage) => void) => void
}

export interface OutboxState {
  /** How many changes the server hasn't answered. */
  unsent: number
  /** Why sending stopped; null while there is nothing to worry about. */
  problem: ApiFailure | null
  /** For a moment after changes that had waited were sent: how many. */
  justSent: number
  /** Not saved, and not yet read by the user. */
  refused: QueuedChange[]
  /** False when the device can't save changes; closing the page then loses them. */
  isDurable: boolean
}

/** `data` is null when the change waits for a connection. */
export type Outcome = ApiResult<TripItem | null>

export type OutboxEvent =
  | { type: 'saved'; change: QueuedChange; item: TripItem }
  | { type: 'refused'; change: QueuedChange; failure: ApiFailure }

type NewChange = { tripId: string; itemName: string } & (
  | { input: NewItem; itemId?: undefined }
  | { input: ItemChange; itemId: string; seen?: Extract<QueuedChange['action'], { kind: 'change' }>['seen'] })

interface Options {
  storage: ChangeStorage
  send: (change: QueuedChange, timing: { ageMs: number; isLate: boolean }) => Promise<ApiResult<TripItem>>
  tabs?: OtherTabs
  /** Runs one at a time across all tabs. */
  exclusive?: <R>(run: () => Promise<R>) => Promise<R>
  /** Whether the server has answered anything properly since then. */
  isServerWell?: (since: number) => boolean
  onProblem?: (problem: ApiFailure | null) => void
  /** Someone else's later check-off was kept instead of this one. */
  onOvertaken?: (change: QueuedChange) => void
  /** Another tab signed out. */
  onSignedOut?: () => void
}

/** After so many errors, while the server answers other requests, it is the change itself. */
const MAX_SERVER_ERRORS = 6
/** A change that is on its way for so long counts as one that waited. */
const PROMPT_MS = 10_000
const JUST_SENT_MS = 4_000
const RETRY_MS = [2_000, 4_000, 8_000, 16_000, 30_000]

const isUnsent = ({ refused }: QueuedChange) => !refused

export function createOutbox({
  storage, send, tabs, exclusive = run => run(), isServerWell = () => true, onProblem, onOvertaken, onSignedOut,
}: Options) {
  /** In the order they were made. */
  let changes: QueuedChange[] = []
  let problem: ApiFailure | null = null
  let justSent = 0
  let isDurable = true
  let isClosed = false
  let state: OutboxState = { unsent: 0, problem, justSent, refused: [], isDurable }

  /** Not yet written to the device, or that failed. */
  const unsaved = new Map<string, QueuedChange>()
  /** Removed here. A read that began earlier may still bring them. */
  const removed = new Set<string>()
  /** Found out to wait for a connection. */
  const late = new Set<string>()
  const waiters = new Map<string, (outcome: Outcome) => void>()
  const serverErrors = new Map<string, { count: number; at: number }>()
  const listeners = new Set<(event?: OutboxEvent) => void>()

  /** How many that had waited were sent since the last pause ended. */
  let lateSent = 0
  let justSentTimer: ReturnType<typeof setTimeout> | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let retries = 0

  const setProblem = (next: ApiFailure | null) => {
    if (problem === next) return
    problem = next
    onProblem?.(next)
  }

  const publish = (event?: OutboxEvent) => {
    const unsent = changes.filter(isUnsent).length
    // Another tab may have sent the last one.
    if (unsent === 0) setProblem(null)
    state = { unsent, problem, justSent, refused: changes.filter(change => change.refused), isDurable }
    listeners.forEach(listener => listener(event))
  }

  const settle = (id: string, outcome: Outcome) => {
    waiters.get(id)?.(outcome)
    waiters.delete(id)
  }

  // ───────────────────────── The device ─────────────────────────

  const inStorage = createQueue()

  const setDurable = (next: boolean) => {
    if (isDurable === next) return
    isDurable = next
    publish()
  }

  const write = ({ put = [], remove = [] }: { put?: QueuedChange[]; remove?: string[] }): Promise<void> => {
    for (const change of put) unsaved.set(change.id, change)
    for (const id of remove) {
      unsaved.delete(id)
      removed.add(id)
    }
    return inStorage(async () => {
      if (isClosed) return
      // Those that could not be written before are tried again.
      const written = [...unsaved.values()]
      try {
        await storage.write({ put: written, remove })
      } catch {
        return setDurable(false)
      }
      for (const change of written) if (unsaved.get(change.id) === change) unsaved.delete(change.id)
      setDurable(true)
      tabs?.tell({ type: 'changed' })
    })
  }

  /** Take over what other tabs or an earlier visit saved. */
  const read = (): Promise<void> =>
    inStorage(async () => {
      let saved: QueuedChange[]
      try {
        saved = await storage.read()
      } catch {
        return setDurable(false)
      }
      if (isClosed) return
      const next = [...saved.filter(({ id }) => !removed.has(id) && !unsaved.has(id)), ...unsaved.values()]
        .sort((a, b) => a.madeAt - b.madeAt)
      const isSame = next.length === changes.length &&
        next.every(({ id, refused }, n) => id === changes[n].id && !refused === !changes[n].refused)
      changes = next
      const unsent = new Set(changes.filter(isUnsent).map(({ id }) => id))
      for (const id of [...waiters.keys()]) if (!unsent.has(id)) settle(id, { ok: true, data: null })
      if (!isSame) publish()
    })

  // ───────────────────────── Sending ─────────────────────────

  const accept = async (change: QueuedChange, item: TripItem, isLate: boolean) => {
    changes = changes.filter(({ id }) => id !== change.id)
    const { action } = change
    if (isLate) {
      lateSent++
      const wanted = action.kind === 'change' ? action.input.isChecked : undefined
      if (wanted !== undefined && wanted !== item.isChecked) onOvertaken?.(change)
    }
    publish({ type: 'saved', change, item })
    settle(change.id, { ok: true, data: item })
    tabs?.tell({ type: 'saved', change, item })
    await write({ remove: [change.id] })
  }

  const refuse = async (change: QueuedChange, failure: ApiFailure) => {
    // What was done to an item that couldn't be added goes with it.
    const isAffected = (other: QueuedChange) =>
      isUnsent(other) && (other.id === change.id || (change.action.kind === 'add' && other.itemId === change.itemId))
    const affected = changes.filter(isAffected)
    // The user has just made it and is told at once; otherwise they may be elsewhere by now.
    const isTold = waiters.has(change.id)
    const refused = { reason: failure.reason, text: explainRefusal(failure) }
    changes = isTold
      ? changes.filter(other => !isAffected(other))
      : changes.map(other => (isAffected(other) ? { ...other, refused } : other))
    publish({ type: 'refused', change, failure })
    for (const { id } of affected) settle(id, failure)
    const ids = new Set(affected.map(({ id }) => id))
    await write(isTold ? { remove: [...ids] } : { put: changes.filter(({ id }) => ids.has(id)) })
  }

  /** Send the oldest change. Only one tab at a time does this. */
  const sendNext = async (): Promise<'sent' | 'empty' | ApiFailure> => {
    // Waits until it is saved here: the page may be closed at any moment.
    await read()
    const change = changes.find(isUnsent)
    if (!change || isClosed) return 'empty'
    const ageMs = Math.max(0, Date.now() - change.madeAt)
    const isLate = late.has(change.id) || ageMs > PROMPT_MS
    const result = await send(change, { ageMs, isLate })
    if (isClosed) return 'empty'
    if (result.ok) {
      await accept(change, result.data, isLate)
      return 'sent'
    }
    if (result.reason === 'network' || result.reason === 'unauthorized') return result
    if (result.reason === 'server') {
      const earlier = serverErrors.get(change.id)
      const count = (earlier?.count ?? 0) + 1
      serverErrors.set(change.id, { count, at: Date.now() })
      if (!earlier || count < MAX_SERVER_ERRORS || !isServerWell(earlier.at)) return result
    }
    await refuse(change, result)
    return 'sent'
  }

  /** Stop for now. Whoever waits for an answer learns that it will take longer. */
  const pause = (failure: ApiFailure): ApiFailure => {
    setProblem(failure)
    for (const { id } of changes.filter(isUnsent)) {
      late.add(id)
      settle(id, { ok: true, data: null })
    }
    publish()
    clearTimeout(retryTimer)
    // Signing in happens on another page, and coming back from there tries again.
    if (failure.reason !== 'unauthorized') {
      retryTimer = setTimeout(() => void flush(), RETRY_MS[Math.min(retries++, RETRY_MS.length - 1)])
    }
    return failure
  }

  const finish = () => {
    clearTimeout(retryTimer)
    retries = 0
    if (problem === null && lateSent === 0) return
    setProblem(null)
    if (lateSent > 0) {
      justSent = lateSent
      lateSent = 0
      clearTimeout(justSentTimer)
      justSentTimer = setTimeout(() => {
        justSent = 0
        publish()
      }, JUST_SENT_MS)
    }
    publish()
  }

  let sending: Promise<ApiFailure | null> | null = null
  let started: Promise<void> = Promise.resolve()

  const drain = async (): Promise<ApiFailure | null> => {
    await started
    for (;;) {
      const result = await exclusive(sendNext)
      if (result === 'sent') {
        retries = 0
        continue
      }
      // A change made since then relies on being sent by this run.
      if (result === 'empty' && state.unsent > 0) continue
      // No `await` from here on: one made now starts its own run.
      sending = null
      if (result !== 'empty') return pause(result)
      finish()
      return null
    }
  }

  /** Send all there is, now. Resolves to why something is left, or to null. */
  const flush = (): Promise<ApiFailure | null> => {
    if (state.unsent === 0) return Promise.resolve(null)
    clearTimeout(retryTimer)
    return (sending ??= drain())
  }

  /** For signing out: nothing is kept, sent or saved any more. What the device holds is cleared separately. */
  const close = () => {
    isClosed = true
    clearTimeout(retryTimer)
    clearTimeout(justSentTimer)
    justSent = 0
    changes = []
    for (const id of [...waiters.keys()]) settle(id, { ok: true, data: null })
    publish()
  }

  tabs?.listen(message => {
    if (isClosed) return
    if (message.type === 'signed-out') {
      close()
      return onSignedOut?.()
    }
    if (message.type === 'changed') return void read()
    const { change, item } = message
    removed.add(change.id)
    changes = changes.filter(({ id }) => id !== change.id)
    publish({ type: 'saved', change, item })
    settle(change.id, { ok: true, data: item })
  })

  let isStarted = false

  return {
    getState: () => state,
    getChanges: () => changes,
    /** The listener also gets what the server answered to a change. */
    subscribe(listener: (event?: OutboxEvent) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Take over what an earlier visit left, and send it. */
    start() {
      if (isStarted) return
      isStarted = true
      started = read()
      void started.then(() => {
        for (const { id } of changes) if (!waiters.has(id)) late.add(id)
        return flush()
      })
    },
    /** Shown at once. Resolves when the server answered, or when it turns out that it can't be reached. */
    async add({ tripId, itemName, input, ...rest }: NewChange): Promise<Outcome> {
      if (isClosed) return { ok: true, data: null }
      const id = newId()
      const latest = Math.max(0, ...changes.map(({ madeAt }) => madeAt))
      const isAdded = (itemId: string) => changes.some(({ action, itemId: added }) => action.kind === 'add' && added === itemId)
      const change: QueuedChange = {
        id, tripId, itemName, madeAt: Math.max(Date.now(), latest + 1),
        ...(rest.itemId === undefined
          ? { itemId: id, action: { kind: 'add', input: input as NewItem } }
          // Of an item that isn't stored yet, the server may fill in what the user can't see.
          : { itemId: rest.itemId, action: { kind: 'change', input, ...(!isAdded(rest.itemId) && { seen: rest.seen }) } }),
      }
      changes = [...changes, change]
      justSent = 0
      const isStuck = problem !== null
      const answered = isStuck
        ? Promise.resolve<Outcome>({ ok: true, data: null })
        : new Promise<Outcome>(resolve => waiters.set(id, resolve))
      if (isStuck) late.add(id)
      const saved = write({ put: [change] })
      publish()
      void flush()
      if (isStuck) await saved
      return answered
    },
    flush,
    /** The user has read what was not saved. */
    dismissRefused() {
      const remove = state.refused.map(({ id }) => id)
      changes = changes.filter(isUnsent)
      publish()
      return write({ remove })
    },
    /** Send what was refused once more, for example after the trip was reopened. */
    resendRefused() {
      const ids = new Set(state.refused.filter(canResend).map(({ id }) => id))
      changes = changes.map(change => (ids.has(change.id) ? { ...change, refused: undefined } : change))
      for (const id of ids) {
        late.add(id)
        serverErrors.delete(id)
      }
      void write({ put: changes.filter(({ id }) => ids.has(id)) })
      publish()
      return flush()
    },
    close,
  }
}

/** Whether sending it again can make a difference. */
export const canResend = ({ refused }: QueuedChange): boolean =>
  refused?.reason === 'wrong_status' || refused?.reason === 'server'

export type Outbox = ReturnType<typeof createOutbox>

/** Keeps changes for as long as the page is open. */
export const memoryStorage = (): ChangeStorage => {
  const saved = new Map<string, QueuedChange>()
  return {
    read: async () => [...saved.values()],
    write: async ({ put = [], remove = [] }) => {
      for (const change of put) saved.set(change.id, change)
      for (const id of remove) saved.delete(id)
    },
  }
}
