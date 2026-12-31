'use client'

import { useEffect, useRef, useState } from 'react'
import { showMessage } from '../data'
import { useIsTouch } from '../use-is-phone'
import { createKeepAwake, type AwakeState } from './keep-awake'
import { useDeviceSwitch } from './use-device-switch'

const canKeepAwake = () => typeof navigator !== 'undefined' && Boolean(navigator.wakeLock)

/**
 * The switch that keeps a phone's screen on, remembered on this device. It
 * works while the component that uses it is on the page. A computer has no use
 * for it.
 */
export function useKeepAwake(): {
  /** What the user chose. */
  isOn: boolean
  /** What the phone does. */
  state: AwakeState
  onToggle: () => void
} {
  const isTouch = useIsTouch()
  const [isOn, setIsOn] = useDeviceSwitch('trip-keep-awake')
  const [state, setState] = useState<AwakeState>('off')
  const keeper = useRef<ReturnType<typeof createKeepAwake> | null>(null)
  const isWanted = isTouch && isOn && canKeepAwake()

  useEffect(() => {
    if (!isWanted) return
    const current = createKeepAwake({ wakeLock: navigator.wakeLock, page: document, view: window, onState: setState })
    keeper.current = current
    void current.ask()
    return () => {
      keeper.current = null
      current.stop()
    }
  }, [isWanted])

  /** Whether it waited for a touch when this tap began, which already asks again before the click arrives. */
  const wasWaiting = useRef(false)
  useEffect(() => {
    const onDown = () => {
      wasWaiting.current = state === 'waiting'
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [state])

  const tryAgain = async () => {
    if (await keeper.current?.ask()) return
    // The only way to switch it off while the phone keeps refusing.
    setIsOn(false)
    showMessage("Your phone doesn't allow this right now. A low battery can be the reason.")
  }

  return {
    isOn,
    state: canKeepAwake() ? state : 'unsupported',
    onToggle() {
      if (!canKeepAwake()) {
        showMessage("This browser can't keep the screen on. An iPhone needs iOS 16.4, or iOS 18.4 for an app on the Home Screen.")
      } else if (isOn && (state === 'waiting' || wasWaiting.current)) {
        wasWaiting.current = false
        void tryAgain()
      } else {
        setIsOn(!isOn)
      }
    },
  }
}
