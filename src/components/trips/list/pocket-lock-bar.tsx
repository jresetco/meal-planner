'use client'

import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { LockIcon, SlideIcon } from '../icons'
import { releaseEarlyLock } from './early-lock'
import { isFullSlide, makeRestInert, slideOffset } from './pocket-lock'

/**
 * Shown while the list is locked, in the place of the bottom navigation: the one
 * thing on the page that reacts. It lies beside `<main>`, which goes on scrolling.
 */
export function PocketLockBar({ onUnlock }: { onUnlock: () => void }) {
  const [frame] = useState(() => document.querySelector('main')?.parentElement ?? document.body)
  const bar = useRef<HTMLDivElement>(null)
  const slider = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    if (!bar.current) return
    const release = makeRestInert(bar.current, document.querySelector('main'))
    releaseEarlyLock()
    slider.current?.focus({ preventScroll: true })
    return release
  }, [])

  return createPortal(
    <div
      ref={bar}
      data-pocket-lock
      data-testid="pocket-lock"
      // Away from the edges of the screen, where a swipe belongs to the phone. As high as the bottom navigation.
      className="z-50 shrink-0 touch-none select-none border-t bg-gray-900 px-8 pb-[env(safe-area-inset-bottom)] md:fixed md:inset-x-0 md:bottom-0 print:hidden"
    >
      <div className="mx-auto flex h-14 max-w-md items-center">
        <Slide onUnlock={onUnlock}>
          {/* For VoiceOver and the keyboard: two steps to the right, or End. */}
          <input
            ref={slider}
            type="range"
            min={0}
            max={2}
            step={1}
            defaultValue={0}
            data-testid="pocket-lock-slider"
            aria-label="Locked. Slide to unlock"
            aria-valuetext="Locked"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
            onChange={event => {
              if (event.target.value === '2') onUnlock()
            }}
          />
        </Slide>
      </div>
    </div>,
    frame
  )
}

function Slide({ onUnlock, children }: { onUnlock: () => void; children: React.ReactNode }) {
  const track = useRef<HTMLDivElement>(null)
  const handle = useRef<HTMLDivElement>(null)
  /** The finger on the handle: where it came down and how far the handle can go. */
  const finger = useRef<{ id: number; from: number; travel: number } | null>(null)
  const [offset, setOffset] = useState(0)
  const [isHeld, setIsHeld] = useState(false)

  const offsetOf = (event: PointerEvent) =>
    finger.current?.id === event.pointerId ? slideOffset(finger.current.from, event.clientX, finger.current.travel) : null

  const letGo = () => {
    finger.current = null
    setIsHeld(false)
    setOffset(0)
  }

  return (
    <div
      ref={track}
      className="relative h-12 w-full rounded-full bg-gray-700 text-white has-focus-visible:ring-2 has-focus-visible:ring-white"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 pl-14 pr-3 text-sm font-medium"
      >
        <LockIcon className="h-4 w-4 shrink-0" />Locked, slide to unlock
      </span>
      {children}
      <div
        ref={handle}
        aria-hidden
        data-testid="pocket-lock-handle"
        className={cn(
          'absolute left-0 top-0 flex h-12 w-14 touch-none items-center justify-center rounded-full bg-white text-gray-900 shadow',
          !isHeld && 'transition-transform motion-reduce:transition-none'
        )}
        style={{ transform: `translateX(${offset}px)` }}
        onPointerDown={event => {
          // A new first finger means that the one noted here has left unseen.
          if ((finger.current && !event.isPrimary) || !track.current) return
          finger.current = {
            id: event.pointerId,
            from: event.clientX,
            travel: track.current.offsetWidth - event.currentTarget.offsetWidth,
          }
          event.currentTarget.setPointerCapture(event.pointerId)
          setIsHeld(true)
        }}
        onPointerMove={event => {
          const next = offsetOf(event)
          if (next !== null) setOffset(next)
        }}
        onPointerUp={event => {
          const end = offsetOf(event)
          if (end === null) return
          const isFull = isFullSlide(end, finger.current?.travel ?? 0)
          letGo()
          if (isFull) onUnlock()
        }}
        onPointerCancel={event => {
          if (offsetOf(event) !== null) letGo()
        }}
        // After a release too, which has done its work by then. iOS can lose the release itself.
        onLostPointerCapture={event => {
          if (offsetOf(event) !== null) letGo()
        }}
      >
        <SlideIcon className="h-6 w-6" />
      </div>
    </div>
  )
}
