'use client'

import { useSyncExternalStore } from 'react'

/** A day as "YYYY-MM-DD" in this device's time zone. `toISOString` would give the UTC day. */
export const localDay = (date: Date): string =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-')

const never = () => () => {}

/** Today on this device. Blank while the server renders the page: it doesn't know the user's time zone. */
export const useToday = (): string => useSyncExternalStore(never, () => localDay(new Date()), () => '')
