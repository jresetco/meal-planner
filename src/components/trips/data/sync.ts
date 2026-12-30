'use client'

/** Keeps the open list up to date with what the other shopper does. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { tripName } from '../trip-view'
import { tripsApi, universalItemsApi } from './api'
import { isSilent, noteFailing, onRetry, subscribeToConnection } from './connection'
import { isFinishedHere } from './finish-attempt'
import type { useTrip, useUniversalItems } from './hooks'
import { createPointerHold } from './pointer-hold'
import { createPoller, POLL_MS, type Poller, type PollOutcome, type PollProblem } from './poller'
import type { ApiFailure } from './request'
import type { Trip } from './types'

/** Runs a change of the screen's data; the screen uses it to keep its place. */
type Around = (apply: () => boolean) => boolean
/** `untilFree` resolves once nothing is being touched. To wait for before anything on the screen is changed. */
type Poll = (signal: AbortSignal, untilFree: () => Promise<void>) => Promise<PollOutcome>

const failed = ({ reason }: ApiFailure): PollOutcome => (reason === 'unauthorized' ? 'signed_out' : 'failed')
const canRecover = (error: ApiFailure | null) => error?.reason === 'network' || error?.reason === 'server'

/** Polls while `isOn` and the page is visible, and at once when it becomes visible or the connection returns. */
function usePolling(poll: Poll, isOn: boolean, firstDelay: number) {
  const [problem, setProblem] = useState<PollProblem | null>(null)
  // While a change of our own hangs, nothing is polled that could find it out.
  const isUnanswered = useSyncExternalStore(subscribeToConnection, isSilent, () => false)
  const latest = useRef(poll)
  const poller = useRef<Poller | null>(null)
  useEffect(() => {
    latest.current = poll
  })

  useEffect(() => {
    if (!isOn) return
    const hold = createPointerHold(window)
    const current = createPoller(signal => latest.current(signal, hold.untilFree), next => {
      setProblem(next)
      noteFailing('poll', next === 'unreachable')
    }, () => !navigator.onLine)
    poller.current = current
    const resume = () => (document.hidden ? current.stop() : current.now())
    // Safari can bring a page back from its cache without a visibility change.
    const onPageShow = (event: PageTransitionEvent) => event.persisted && resume()
    if (!document.hidden) current.start(firstDelay)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('online', resume)
    // Asked at once, so that the notice doesn't wait for the next time it is due.
    window.addEventListener('offline', resume)
    const stopRetrying = onRetry('poll', resume)
    return () => {
      current.stop()
      hold.stop()
      poller.current = null
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('online', resume)
      window.removeEventListener('offline', resume)
      stopRetrying()
      noteFailing('poll', false)
    }
  }, [isOn, firstDelay])

  const [pollNow] = useState(() => () => {
    if (!document.hidden) poller.current?.now()
  })
  return { problem: isOn ? problem ?? (isUnanswered ? 'unreachable' as const : null) : null, pollNow }
}

/**
 * Keeps the active trip up to date. A change of our own that is still being
 * sent always wins: what the server said before it finished is not used.
 */
export function useTripSync(store: ReturnType<typeof useTrip>, id: string, { isPaused, around }: {
  /** While this screen itself is finishing the trip. */
  isPaused: boolean
  around: Around
}) {
  const { trip, error, getState, refresh, startSync } = store
  const status = trip?.status
  const version = useRef<string | undefined>(undefined)
  /** Null when no trip is active, undefined when that isn't known yet. */
  const [currentTrip, setCurrentTrip] = useState<{ id: string; name: string } | null | undefined>(undefined)

  const [wasActive, setWasActive] = useState(false)
  if (status === 'ACTIVE' && !wasActive) setWasActive(true)
  const isOver = wasActive && status === 'FINISHED' && !isPaused
  /** It was finished from here, and the answer got lost. */
  const isFinished = isOver && isFinishedHere(trip!)
  /** It was finished on another device while it was open here. */
  const hasEnded = isOver && !isFinished

  const poll: Poll = async (signal, untilFree) => {
    const sync = startSync()
    if (!sync) return 'busy'
    const result = await tripsApi.active(version.current, signal)
    if (!result.ok) return failed(result)
    const snapshot = result.data
    if (!snapshot.changed) return 'ok'

    await untilFree()
    const { trip: active } = snapshot
    if (active?.id === id) {
      if (!around(() => sync.apply(active))) return 'busy'
    } else {
      if (!sync.isCurrent()) return 'busy'
      setCurrentTrip(active && { id: active.id, name: tripName(active) })
      if (getState().data?.status === 'ACTIVE') {
        const reloaded = await refresh()
        if (!reloaded.ok) return failed(reloaded)
      }
    }
    version.current = snapshot.version
    return 'ok'
  }

  // An ended trip can be reopened on the other device, or followed by a new one.
  const isOn = !isPaused && (status === 'ACTIVE' || hasEnded || (!trip && canRecover(error)))
  const { problem } = usePolling(poll, isOn, POLL_MS)
  return { problem, hasEnded, isFinished, currentTrip }
}

/** Keeps the universal list up to date, and holds the active trip for the "on this trip" tags. */
export function useUniversalSync(store: ReturnType<typeof useUniversalItems>, { around }: { around: Around }) {
  const { items, error, startSync } = store
  const version = useRef<string | undefined>(undefined)
  const [activeTrip, setActiveTrip] = useState<Trip | null>(null)

  const poll: Poll = async (signal, untilFree) => {
    const sync = startSync()
    if (!sync) return 'busy'
    const result = await tripsApi.active(version.current, signal)
    if (!result.ok) return failed(result)
    const snapshot = result.data
    if (!snapshot.changed) return 'ok'

    // The version covers the universal items too, but the snapshot doesn't hold them.
    const list = await universalItemsApi.list({ includeBought: true }, signal)
    if (!list.ok) return failed(list)
    await untilFree()
    if (!around(() => sync.apply(list.data))) return 'busy'
    setActiveTrip(snapshot.trip)
    version.current = snapshot.version
    return 'ok'
  }

  const { problem, pollNow } = usePolling(poll, items !== null || canRecover(error), 0)
  return { problem, activeTrip, pollNow }
}
