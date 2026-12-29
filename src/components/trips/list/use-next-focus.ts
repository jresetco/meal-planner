'use client'

import { useCallback, useEffect, useRef } from 'react'

/**
 * Keeps keyboard focus in a sensible place when the focused control moves or
 * disappears. Call the returned function just before the change; after the next
 * render the element with that `data-focus-id` gets the focus.
 */
export function useNextFocus(): (focusId: string) => void {
  const next = useRef<string | null>(null)
  useEffect(() => {
    if (next.current === null) return
    const target = document.querySelector<HTMLElement>(`[data-focus-id="${CSS.escape(next.current)}"]`)
    next.current = null
    target?.focus()
  })
  return useCallback(focusId => {
    next.current = focusId
  }, [])
}
