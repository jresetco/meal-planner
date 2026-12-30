'use client'

import { useState } from 'react'
import type { LeftoverAnswer } from '@/lib/trips/leftovers'
import { createFinishAttempt, showError, showMessage, tripsApi, type Trip } from '../data'
import type { Review } from './use-review'

const BUILT_BEFORE = 'List built, with the choices you made before the connection was lost.'

/**
 * Builds the list, asking first when that finishes the active trip, and what
 * becomes of that trip's unbought items. `onOpenLines` gets the lines the server
 * refused to build with. Without an answer the list may have been built all the
 * same: what `sayIfBuilt` gets is called if the trip, loaded again, shows that.
 */
export function useBuild(review: Review, { onOpenLines, sayIfBuilt }: {
  onOpenLines: (lineIds: string[]) => void
  sayIfBuilt: (say: (() => Promise<void>) | null) => void
}) {
  const [isBuilding, setIsBuilding] = useState(false)
  const [attempt] = useState(() => createFinishAttempt())
  /** The active trip that would be finished, while asking. */
  const [activeTrip, setActiveTrip] = useState<Trip | null>(null)

  /** Ask, or ask again with the items as they are now. */
  const ask = async (tripId: string) => {
    const active = await tripsApi.get(tripId)
    if (active.ok) setActiveTrip(active.data)
    else showError(active.message)
  }

  const start = async (leftovers?: LeftoverAnswer[]) => {
    setIsBuilding(true)
    // From here on the answer says it, unless there is none again.
    sayIfBuilt(null)
    const finishActive = activeTrip && leftovers && { tripId: activeTrip.id, leftovers, finishId: attempt.idFor(leftovers) }
    const { result, isEarlier } = await review.build(finishActive ? { finishActive } : {})
    if (!result.ok && (result.reason === 'network' || result.reason === 'server')) {
      sayIfBuilt(async () => {
        // The other shopper may have built it meanwhile, with other choices.
        const finished = activeTrip && (await tripsApi.get(activeTrip.id))
        showMessage(finished?.ok && attempt.hasChoicesIn(finished.data) ? BUILT_BEFORE : 'List built.')
      })
    }
    if (result.ok) {
      // The trip is active now, so the screen goes to its list.
      showMessage(isEarlier ? BUILT_BEFORE : 'List built.')
      return
    }
    if (result.reason === 'needs_confirmation') await ask(result.activeTrip.id)
    else if (result.reason === 'leftovers_changed' && activeTrip) await ask(activeTrip.id)
    // After a lost connection the dialog stays, with the choices made in it.
    else if (result.reason !== 'network' && result.reason !== 'server') setActiveTrip(null)
    if (result.reason === 'not_buildable') {
      showError(result.message)
      await review.refresh()
      onOpenLines(result.lineIds)
    }
    setIsBuilding(false)
  }

  return { isBuilding, activeTrip, start, cancel: () => setActiveTrip(null) }
}
