'use client'

import { useCallback, useLayoutEffect, useRef } from 'react'

interface Place {
  scroller: HTMLElement
  /** The rows in sight, the one in use first, with what decides where they belong. */
  rows: { row: HTMLElement; belongs: string | undefined; top: number }[]
}

function readPlace(): Place | null {
  const scroller = document.querySelector<HTMLElement>('main')
  if (!scroller) return null
  const bounds = scroller.getBoundingClientRect()
  const stickyBottom = bounds.top + (scroller.querySelector<HTMLElement>('[data-sticky-bar]')?.offsetHeight ?? 0)
  const rows = [...scroller.querySelectorAll<HTMLElement>('[data-place]')]
    .map(row => ({ row, belongs: row.dataset.place, rect: row.getBoundingClientRect() }))
    .filter(({ rect }) => rect.bottom > stickyBottom && rect.top < bounds.bottom)
    .map(({ row, belongs, rect }) => ({ row, belongs, top: rect.top }))
  const inUse = rows.find(({ row }) => row.contains(document.activeElement))
  // At the very top nothing needs to be held, and new things may appear there.
  if (scroller.scrollTop === 0 && !inUse) return null
  return { scroller, rows: inUse ? [inUse, ...rows] : rows }
}

/**
 * Runs a change that comes from another device so that the rows in sight stay
 * where they are, although rows above them appear, leave or move. Browsers that
 * do this themselves are told not to; Safari doesn't. Rows are marked with
 * `data-place`, whose value changes when the row itself moves.
 */
export function useKeepPlace(): (apply: () => boolean) => boolean {
  const place = useRef<Place | null>(null)

  useLayoutEffect(() => {
    if (!place.current) return
    const { scroller, rows } = place.current
    place.current = null
    const kept = rows.find(({ row, belongs }) => row.isConnected && row.dataset.place === belongs)
    if (kept) scroller.scrollTop += kept.row.getBoundingClientRect().top - kept.top
    requestAnimationFrame(() => {
      scroller.style.overflowAnchor = ''
    })
  })

  return useCallback(apply => {
    const before = readPlace()
    if (before) before.scroller.style.overflowAnchor = 'none'
    place.current = before
    const isApplied = apply()
    if (!isApplied && before) {
      place.current = null
      before.scroller.style.overflowAnchor = ''
    }
    return isApplied
  }, [])
}
