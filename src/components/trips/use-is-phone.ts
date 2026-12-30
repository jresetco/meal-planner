'use client'

import { useSyncExternalStore } from 'react'

/** Whether a media query matches, kept up to date. False on the server. */
function mediaQueryHook(text: string) {
  const subscribe = (onChange: () => void) => {
    const query = window.matchMedia(text)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }
  return () => useSyncExternalStore(subscribe, () => window.matchMedia(text).matches, () => false)
}

/**
 * Below the `md` breakpoint, where the bottom navigation and the phone layouts are
 * used. For what CSS can't switch, such as a sheet instead of a popup. Prefer
 * `max-md:` classes.
 */
export const useIsPhone = mediaQueryHook('not all and (min-width: 48rem)')

/** A device used with a finger, whatever the width of its page: also a phone that is turned. */
export const useIsTouch = mediaQueryHook('(pointer: coarse)')

/** From the `lg` breakpoint on, where a row of the list has room for its action buttons beside the name. */
export const useHasRowIcons = mediaQueryHook('(min-width: 64rem)')
