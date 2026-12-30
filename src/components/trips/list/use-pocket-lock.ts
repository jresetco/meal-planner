'use client'

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { releaseEarlyLock } from './early-lock'
import { createPocketLock } from './pocket-lock'
import { focusFirst } from './use-next-focus'

const pocketLock = createPocketLock(() => window.localStorage)

const isGuard = () => Boolean((window.history.state as { pocketLock?: boolean } | null)?.pocketLock)
const addGuard = () => window.history.pushState({ pocketLock: true }, '')

/**
 * Whether the list of a trip is locked for the pocket. The lock ends when the
 * trip is not active any more (`canLock`), and when the list is left.
 */
export function usePocketLock(tripId: string, canLock: boolean): {
  isLocked: boolean
  lock: () => void
  unlock: () => void
} {
  const isLocked = useSyncExternalStore(pocketLock.subscribe, () => pocketLock.get() === tripId, () => false) && canLock
  /** Whether there is an entry in the history that only this page load made. */
  const hasGuard = useRef(false)

  useEffect(() => {
    if (!canLock) pocketLock.unlock(tripId)
    // If there is a lock, its bar does that once it is in place.
    if (pocketLock.get() !== tripId) releaseEarlyLock()
  }, [canLock, tripId])

  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    clearTimeout(leaving.current)
    return () => {
      // A moment later, since React mounts everything twice during development.
      leaving.current = setTimeout(() => pocketLock.unlock(tripId))
    }
  }, [tripId])

  useEffect(() => {
    if (!isLocked) return
    return () => focusFirst(['lock-floating', 'lock'], { preventScroll: true })
  }, [isLocked])

  // Swiping back is up to the browser. With an entry more in the history it leads to this same list first.
  useEffect(() => {
    if (!isLocked) return
    const guard = () => {
      if (isGuard()) return
      addGuard()
      hasGuard.current = true
    }
    guard()
    window.addEventListener('popstate', guard)
    return () => window.removeEventListener('popstate', guard)
  }, [isLocked])

  return {
    isLocked,
    lock: () => pocketLock.lock(tripId),
    unlock() {
      pocketLock.unlock(tripId)
      if (hasGuard.current && isGuard()) window.history.back()
      hasGuard.current = false
    },
  }
}
