/**
 * Finishing a trip when the answer gets lost. The server may have saved it, or
 * may still do so, and each finish has an id for that: sent again it does no
 * harm, and a trip that carries an id of this device was finished here, whatever
 * happened to the answer.
 *
 * An id stands for one set of choices. With other choices the finish gets a new
 * id, so that the server never takes it for the first one.
 */
import type { LeftoverAnswer } from '@/lib/trips/leftovers'
import { tripsApi } from './api'
import { newId } from './offline/changes'
import type { ApiFailure, ApiResult } from './request'
import type { Trip } from './types'

const KEY = 'trip-finish-ids'
const MOST = 10

export function createFinishIds(storage: () => Pick<Storage, 'getItem' | 'setItem'>) {
  /** Those of this page, for when there is no storage. */
  const own = new Set<string>()
  const stored = (): string[] => {
    try {
      const ids: unknown = JSON.parse(storage().getItem(KEY) ?? '[]')
      return Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []
    } catch {
      return []
    }
  }
  return {
    create(): string {
      const id = newId()
      own.add(id)
      try {
        storage().setItem(KEY, JSON.stringify([id, ...stored()].slice(0, MOST)))
      } catch {
        // Known until the page is loaded again.
      }
      return id
    },
    has: (id: string) => own.has(id) || stored().includes(id),
  }
}

export const finishIds = createFinishIds(() => window.localStorage)

/** Whether this device finished the trip. */
export const isFinishedHere = ({ status, finishId }: Pick<Trip, 'status' | 'finishId'>): boolean =>
  status === 'FINISHED' && Boolean(finishId) && finishIds.has(finishId ?? '')

/** The finishes that a dialog has sent, also those before it was closed and opened again. */
export function createFinishAttempt(ids: Pick<typeof finishIds, 'create'> = finishIds) {
  const sent = new Map<string, string>()
  return {
    /** The id to send with these choices: the same one for the same choices. */
    idFor(leftovers: LeftoverAnswer[]): string {
      const choices = JSON.stringify(leftovers)
      const id = sent.get(choices) ?? ids.create()
      sent.set(choices, id)
      return id
    },
    /** Whether the trip was finished with choices that were made in this dialog. */
    hasChoicesIn: ({ finishId }: Pick<Trip, 'finishId'>): boolean =>
      [...sent].some(([choices, id]) => id === finishId && choices !== '[]'),
  }
}

/**
 * When a finish is refused because the trip is finished: the trip, if an earlier
 * finish of this device did that after all. Else the refusal. `built` is the trip
 * whose building finished it; it is then returned instead.
 */
export async function orEarlierFinish(refusal: ApiFailure, tripId: string, built?: string): Promise<ApiResult<Trip>> {
  if (refusal.reason !== 'wrong_status') return refusal
  const finished = await tripsApi.get(tripId)
  if (!finished.ok) return finished
  if (!isFinishedHere(finished.data)) return refusal
  if (!built) return finished
  const next = await tripsApi.get(built)
  return next.ok && next.data.status !== 'ACTIVE' ? refusal : next
}
