'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  describeSyncProgress, getLatestPaprikaSyncRun, startPaprikaSync, waitForPaprikaSync, type PaprikaSyncRunView,
} from '@/lib/paprika/sync-client'
import { showError, showMessage, tripsApi, useTrip, type ApiResult, type Line, type LineChange, type Trip } from '../data'
import { countLabel } from '../trip-view'
import { openLines, type Outcome } from './review-view'

/**
 * Matching a trip's lines: switching what a line is, picking a recipe, adding a
 * meal and re-syncing Paprika. Used for a trip under review and an active one.
 *
 * Changes to a trip are sent one after another. The ones that may wait for the
 * AI (starting a simple meal, adding a meal, matching again) go around that
 * queue, so that a slow answer holds up only the row it is for. Their answers
 * may be older than another change, so the trip is loaded again afterwards.
 */
export function useLineActions(tripId: string, store: ReturnType<typeof useTrip>, { watchSync }: {
  /** Follow a Paprika sync that is already running, to match the open lines when it ends. */
  watchSync: boolean
}) {
  const { getState, refresh, updateLine } = store
  /** What the rows that wait for an answer are becoming, by line id. */
  const [switching, setSwitching] = useState<Record<string, Outcome>>({})
  const [isAdding, setIsAdding] = useState(false)
  /** Progress of the Paprika sync; null when none is running. */
  const [syncProgress, setSyncProgress] = useState<string | null>(null)
  const isSyncing = useRef(false)
  const isMounted = useRef(true)

  const sendAside = useCallback(async (send: () => Promise<ApiResult<Trip>>) => {
    // Earlier changes to the same row must arrive first.
    if (getState().saving) await refresh()
    const result = await send()
    const loaded = await refresh()
    const failure = !result.ok ? result : !loaded.ok ? loaded : null
    if (failure && isMounted.current) showError(failure.message)
    return result
  }, [getState, refresh])

  const whileSwitching = async (lineId: string, outcome: Outcome, send: () => Promise<unknown>) => {
    setSwitching(current => ({ ...current, [lineId]: outcome }))
    await send()
    setSwitching(current => Object.fromEntries(Object.entries(current).filter(([id]) => id !== lineId)))
  }

  /** On an active trip a recipe's ingredients go on the list at once, and reading them can wait for the AI. */
  const isActive = store.trip?.status === 'ACTIVE'

  /** Brings back what the line held as this outcome, or starts it. */
  const switchOutcome = (line: Line, outcome: Outcome) =>
    whileSwitching(line.id, outcome, () =>
      outcome === 'SIMPLE_MEAL' || isActive
        ? sendAside(() => tripsApi.updateLine(tripId, line.id, { outcome }))
        : updateLine(line.id, { outcome }))

  const pickMatch = (line: Line, match: LineChange) =>
    whileSwitching(line.id, match.simpleMealId ? 'SIMPLE_MEAL' : 'RECIPE', () =>
      isActive ? sendAside(() => tripsApi.updateLine(tripId, line.id, match)) : updateLine(line.id, match))

  const addMeal = async (text: string): Promise<ApiResult<Trip>> => {
    setIsAdding(true)
    const result = await sendAside(() => tripsApi.addLines(tripId, text))
    setIsAdding(false)
    return result
  }

  /** Wait for a sync, then try the open rows again. */
  const followSync = useCallback(async (sync: typeof startPaprikaSync) => {
    if (isSyncing.current) return
    isSyncing.current = true
    setSyncProgress('Syncing...')
    try {
      const { failedCount } = await sync((run: PaprikaSyncRunView) => setSyncProgress(describeSyncProgress(run)))
      setSyncProgress('Matching recipes...')
      const result = await sendAside(() => tripsApi.resolve(tripId))
      if (result.ok && isMounted.current) {
        const open = openLines(getState().data?.lines ?? []).length
        if (failedCount) {
          showError(`Paprika synced, but ${countLabel(failedCount, 'recipe')} could not be downloaded. Sync again to retry.`)
        } else {
          showMessage(open ? `Paprika synced. ${countLabel(open, 'meal still needs', 'meals still need')} attention.` : 'Paprika synced. Every meal is matched.')
        }
      }
    } catch (error) {
      if (isMounted.current) showError(error instanceof Error ? error.message : 'The Paprika sync failed')
    } finally {
      isSyncing.current = false
      setSyncProgress(null)
    }
  }, [getState, sendAside, tripId])

  useEffect(() => {
    isMounted.current = true
    return () => {
      isMounted.current = false
    }
  }, [])

  useEffect(() => {
    if (!watchSync) return
    // After a reload, pick up a sync that is still running.
    getLatestPaprikaSyncRun()
      .then(run => {
        if (run?.status === 'RUNNING' && isMounted.current) void followSync(waitForPaprikaSync)
      })
      .catch(() => {
        // Nothing was asked for yet. "Re-sync and retry" reports its own errors.
      })
  }, [followSync, watchSync])

  return {
    switching, switchOutcome, pickMatch,
    isAdding, addMeal,
    syncProgress, resync: () => followSync(startPaprikaSync),
    /** A row or a new meal still waits for its answer. */
    isWaiting: isAdding || Object.keys(switching).length > 0,
  }
}

export type LineActions = ReturnType<typeof useLineActions>

/** The trip under review and its changes. */
export function useReview(tripId: string) {
  const store = useTrip(tripId)
  return { ...store, ...useLineActions(tripId, store, { watchSync: true }) }
}

export type Review = ReturnType<typeof useReview>
