'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * A row's menu or section picker. `onMenu` hears when it opens and closes, also
 * when it goes away while open, as when the window becomes wider.
 */
export function useHeldMenu(onMenu: (isOpen: boolean) => void) {
  const [isOpen, setOpenState] = useState(false)
  /** Set while it is open. */
  const release = useRef<(() => void) | null>(null)
  // Most actions decide themselves where the focus goes.
  const isFocusSet = useRef(false)

  const setIsOpen = (next: boolean) => {
    if (next) isFocusSet.current = false
    release.current = next ? () => onMenu(false) : null
    setOpenState(next)
    onMenu(next)
  }
  useEffect(() => () => release.current?.(), [])

  return {
    isOpen,
    setIsOpen,
    /** Close, then act. Without `setsFocus` the focus returns to the button that opened it. */
    run(action: () => void, { setsFocus = true } = {}) {
      isFocusSet.current = setsFocus
      setIsOpen(false)
      action()
    },
    onCloseAutoFocus(event: Event) {
      if (isFocusSet.current) event.preventDefault()
    },
  }
}
