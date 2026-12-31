/**
 * The trips for which the AI helper failed since the app was opened. Lives
 * outside React because a trip is made on one screen and reviewed on the next.
 */
import { useSyncExternalStore } from 'react'

const failedTrips = new Set<string>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const hasAiFailed = (tripId: string): boolean => failedTrips.has(tripId)

export function noteAiFailure(tripId: string): void {
  failedTrips.add(tripId)
  listeners.forEach(listener => listener())
}

export const useAiFailed = (tripId: string): boolean =>
  useSyncExternalStore(subscribe, () => hasAiFailed(tripId), () => false)
