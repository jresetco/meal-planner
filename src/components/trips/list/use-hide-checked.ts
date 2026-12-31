'use client'

import { useEffect, useRef, useState } from 'react'
import { createPointerHold } from '../data/pointer-hold'
import { useKeepPlace } from '../use-keep-place'
import { neighborKey } from './list-view'
import { useDeviceSwitch } from './use-device-switch'
import { focusFirst } from './use-next-focus'

/** How long the list has to be left alone before checked rows leave it. */
const LINGER_MS = 1_500
/** A tap so soon after rows have moved was meant for what was there before. */
const TOO_SOON_MS = 350

/**
 * Hiding what is checked off, remembered on this device. A row that is checked
 * while this is on leaves a moment later, once no finger has been on the screen
 * for that long, so that no row moves away from under the next tap.
 */
export function useHideChecked(checkedKeys: string[], heldKeys: string[]) {
  const [isHiding, setIsHiding] = useDeviceSwitch('trip-hide-checked')
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set(checkedKeys))
  const keepPlace = useKeepPlace()
  const hold = useRef<ReturnType<typeof createPointerHold> | null>(null)
  const nextFocus = useRef<string[]>([])

  // Unchecked, a row is back; checked again, it lingers again.
  const checked = new Set(checkedKeys)
  if ([...gone].some(key => !checked.has(key))) setGone(new Set([...gone].filter(key => checked.has(key))))

  const leaving = isHiding ? checkedKeys.filter(key => !gone.has(key) && !heldKeys.includes(key)).join(' ') : ''

  useEffect(() => {
    if (!isHiding) return
    const current = createPointerHold(window)
    hold.current = current
    return () => {
      current.stop()
      hold.current = null
    }
  }, [isHiding])

  useEffect(() => {
    if (!leaving) return
    let isOver = false
    let movedAt = -Infinity
    const timer = setTimeout(async () => {
      await hold.current?.untilFree({ afterMs: LINGER_MS, longestMs: Infinity })
      if (isOver) return
      const keys = leaving.split(' ')
      nextFocus.current = focusAfter(keys)
      movedAt = performance.now()
      keepPlace(() => {
        setGone(current => new Set([...current, ...keys]))
        return true
      })
    }, LINGER_MS)
    // On the window, so that it comes before anything the page does with the click. Keys have no `detail`.
    const onClick = (event: MouseEvent) => {
      const isOnRow = event.target instanceof Element && event.target.closest('[data-place]') !== null
      if (!isOnRow || event.detail === 0 || performance.now() - movedAt > TOO_SOON_MS) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('click', onClick, true)
    return () => {
      isOver = true
      clearTimeout(timer)
      setTimeout(() => window.removeEventListener('click', onClick, true), TOO_SOON_MS)
    }
  }, [leaving, keepPlace])

  useEffect(() => {
    if (nextFocus.current.length === 0) return
    focusFirst(nextFocus.current, { preventScroll: true })
    nextFocus.current = []
  }, [gone])

  return {
    isHiding,
    /** The checked rows that are not shown; null while all are. */
    gone: isHiding ? gone : null,
    toggle() {
      setGone(new Set(checkedKeys))
      setIsHiding(!isHiding)
    },
  }
}

/** Where the focus goes when it is on a row that leaves: the same control of the nearest row that stays. */
function focusAfter(leaving: string[]): string[] {
  const focused = document.activeElement?.closest<HTMLElement>('[data-focus-id]')?.dataset.focusId
  const [, control, key] = /^(check|menu)-(.+)$/.exec(focused ?? '') ?? []
  if (!key || !leaving.includes(key)) return []
  const shown = [...document.querySelectorAll<HTMLElement>('[data-place] [data-focus-id^="check-"]')]
    .map(check => check.dataset.focusId!.replace('check-', ''))
  const neighbor = neighborKey(shown.filter(other => other === key || !leaving.includes(other)), key)
  return neighbor === null ? ['list'] : [`${control}-${neighbor}`, 'list']
}
