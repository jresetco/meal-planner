'use client'

import { useSyncExternalStore } from 'react'

/** The `md` breakpoint, below which the bottom navigation and the phone layouts are used. */
const WIDE = '(min-width: 48rem)'

function subscribe(onChange: () => void) {
  const query = window.matchMedia(WIDE)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** For what CSS can't switch, such as a sheet instead of a popup. Prefer `max-md:` classes. */
export const useIsPhone = () =>
  useSyncExternalStore(subscribe, () => !window.matchMedia(WIDE).matches, () => false)
