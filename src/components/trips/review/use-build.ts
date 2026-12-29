'use client'

import { useState } from 'react'
import { showError, showMessage, tripsApi } from '../data'
import { tripName } from '../trip-view'
import type { Review } from './use-review'

/**
 * Builds the list, asking first when that finishes the active trip. `onOpenLines`
 * gets the lines the server refused to build with.
 */
export function useBuild(review: Review, onOpenLines: (lineIds: string[]) => void) {
  const [isBuilding, setIsBuilding] = useState(false)
  /** The active trip that would be finished, while asking. */
  const [activeTripName, setActiveTripName] = useState<string | null>(null)

  const start = async (confirmFinishActive?: true) => {
    setActiveTripName(null)
    setIsBuilding(true)
    const result = await review.build({ confirmFinishActive })
    if (result.ok) {
      // The trip is active now, so the screen goes to its list.
      showMessage('List built.')
      return
    }
    if (result.reason === 'needs_confirmation') {
      const { label } = result.activeTrip
      // Without a label the trip goes by its dates, which only the trip list has.
      const list = label ? null : await tripsApi.list()
      setActiveTripName(label ?? (list?.ok && list.data.active ? tripName(list.data.active) : 'the active trip'))
    }
    if (result.reason === 'not_buildable') {
      showError(result.message)
      await review.refresh()
      onOpenLines(result.lineIds)
    }
    setIsBuilding(false)
  }

  return { isBuilding, activeTripName, start, cancel: () => setActiveTripName(null) }
}
