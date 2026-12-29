'use client'

import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { dropIndex, edgeScroll, makeRoom, type RowBounds } from './drag'
import { moveEntry } from './move'

interface Start {
  pointerId: number
  /** The order the drag began with. Dropping does nothing if it changed meanwhile. */
  order: string
  from: number
  rows: RowBounds[]
  scroller: Element
  scrollTop: number
  y: number
}

interface Drag {
  order: string
  from: number
  to: number
  offset: number
  height: number
}

/**
 * Reorders the rows of a list by dragging a handle, with a finger, a pen or the
 * mouse. The page scrolls along when the pointer is near its edge. Escape
 * cancels. The handle needs `touch-none`, or the browser scrolls instead.
 */
export function useSortDrag<T extends string>(
  listRef: RefObject<HTMLElement | null>,
  entries: T[],
  onChange: (entries: T[]) => void
) {
  const order = entries.join()
  const start = useRef<Start | null>(null)
  const pointerY = useRef(0)
  const [state, setState] = useState<Drag | null>(null)
  const drag = state?.order === order ? state : null
  const isDragging = drag !== null

  const measure = ({ from, rows, scroller, scrollTop, y, order }: Start): Drag => {
    const last = rows[rows.length - 1]
    const wanted = pointerY.current - y + scroller.scrollTop - scrollTop
    // The row stays inside its list.
    const offset = Math.min(last.top + last.height - rows[from].top - rows[from].height, Math.max(rows[0].top - rows[from].top, wanted))
    return { order, from, to: dropIndex(rows, from, offset), offset, height: rows[from].height }
  }

  const cancel = () => {
    start.current = null
    setState(null)
  }

  useEffect(() => {
    if (!isDragging) return
    let frame = requestAnimationFrame(function follow() {
      if (!start.current) return
      const { scroller } = start.current
      const { top, bottom } = scroller.getBoundingClientRect()
      const speed = edgeScroll(pointerY.current, top, bottom)
      if (speed !== 0) scroller.scrollTop += speed
      const next = measure(start.current)
      setState(current => (current && current.offset === next.offset && current.to === next.to ? current : next))
      frame = requestAnimationFrame(follow)
    })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isDragging])

  /** The event handlers of the handle of row `n`. */
  const handleProps = (n: number) => ({
    onPointerDown(event: PointerEvent<HTMLElement>) {
      const list = listRef.current
      const scroller = list?.closest('main')
      if (!list || !scroller || !event.isPrimary || event.button !== 0 || start.current) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      pointerY.current = event.clientY
      start.current = {
        pointerId: event.pointerId, order, from: n, scroller, scrollTop: scroller.scrollTop, y: event.clientY,
        rows: [...list.children].map(row => {
          const { top, height } = row.getBoundingClientRect()
          return { top, height }
        }),
      }
      setState(measure(start.current))
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (event.pointerId === start.current?.pointerId) pointerY.current = event.clientY
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const begun = start.current
      if (event.pointerId !== begun?.pointerId) return
      pointerY.current = event.clientY
      const { from, to } = measure(begun)
      cancel()
      if (from !== to && begun.order === order) onChange(moveEntry(entries, from, to))
    },
    // The system took the pointer away, for example for a call. After a drop there is nothing left to cancel.
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
  })

  /** Where row `n` is shown, as an index and as a transform. */
  const placeOf = (n: number) => {
    if (!drag) return { index: n, isDragged: false, style: undefined }
    if (n === drag.from) return { index: drag.to, isDragged: true, style: { transform: `translateY(${drag.offset}px)` } }
    const move = makeRoom(n, drag.from, drag.to)
    return { index: n + move, isDragged: false, style: { transform: `translateY(${move * drag.height}px)` } }
  }

  return { isDragging, handleProps, placeOf }
}
