'use client'

import { useCallback, useEffect, useRef } from 'react'

/** Focuses the first of these `data-focus-id`s that is on the page and not hidden. */
export function focusFirst(focusIds: string[], options?: FocusOptions): void {
  for (const id of focusIds) {
    const target = document.querySelector<HTMLElement>(`[data-focus-id="${CSS.escape(id)}"]`)
    if (target && target.getClientRects().length > 0) return target.focus(options)
  }
}

/**
 * Keeps keyboard focus in a sensible place when the focused control moves or
 * disappears. Call the returned function just before the change; after the next
 * render the element with that `data-focus-id` gets the focus, or the first of
 * several that isn't hidden.
 */
export function useNextFocus(): (...focusIds: string[]) => void {
  const next = useRef<string[]>([])
  useEffect(() => {
    if (next.current.length === 0) return
    const focusIds = next.current
    next.current = []
    focusFirst(focusIds)
  })
  return useCallback((...focusIds) => {
    next.current = focusIds
  }, [])
}
