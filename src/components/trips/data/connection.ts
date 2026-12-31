/**
 * Whether the server can be reached, judged by the requests that fail:
 * `navigator.onLine` is still true with a signal too weak to use.
 *
 * It can't be reached while the poller or the outbox gets no answer, or when a
 * request hangs, or was given up, and no other one has been answered since it was sent.
 */
import { useSyncExternalStore } from 'react'
import { showError } from './messages'

const SILENCE_MS = 10_000

type Source = 'poll' | 'outbox'

let timer: ReturnType<typeof setTimeout> | undefined
let silent = false
/** When the server last answered with something other than an error of its own. */
let wellAt = 0
const failing = new Set<Source>()
const listeners = new Set<() => void>()
const retries = new Map<Source, () => void>()

/** Run a change of the above, and tell when it made a difference. */
function update(change: () => void) {
  const before = [silent, isOffline()].join()
  change()
  if ([silent, isOffline()].join() !== before) listeners.forEach(listener => listener())
}

export const isSilent = () => silent
export const isOffline = (): boolean => silent || failing.size > 0
/** For `isSilent` and `isOffline`. */
export function subscribeToConnection(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useIsOffline = () => useSyncExternalStore(subscribeToConnection, isOffline, () => false)

/** A request was sent. The time runs from the first one that waits. */
export function noteRequest() {
  timer ??= setTimeout(() => update(() => { silent = true }), SILENCE_MS)
}

export function noteAnswer() {
  clearTimeout(timer)
  timer = undefined
  update(() => { silent = false })
}

export const noteWell = () => {
  wellAt = Date.now()
}
export const isServerWell = (since: number): boolean => wellAt > since

/** The poller or the outbox failed, or works again. The other one then tries again as well. */
export function noteFailing(source: Source, isFailing: boolean) {
  const isRecovered = !isFailing && failing.has(source)
  update(() => void (isFailing ? failing.add(source) : failing.delete(source)))
  if (isRecovered) for (const other of failing) retries.get(other)?.()
}

/** How to try again at once, instead of at the next time it is due. */
export function onRetry(source: Source, retry: () => void) {
  retries.set(source, retry)
  return () => {
    if (retries.get(source) === retry) retries.delete(source)
  }
}

/**
 * For actions that can't wait on the device: without a connection, says so and
 * returns true. `action` begins the sentence: "Finishing a trip".
 */
export function needsConnection(action: string): boolean {
  if (!isOffline()) return false
  showError(`${action} needs a connection. Try again when you are back online.`)
  // It may be back already.
  for (const retry of retries.values()) retry()
  return true
}
