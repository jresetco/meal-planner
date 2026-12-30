'use client'

import { useState } from 'react'

function read(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

/** Something that is on or off, remembered on this device. Off to begin with. */
export function useDeviceSwitch(key: string): [isOn: boolean, setIsOn: (isOn: boolean) => void] {
  const [isOn, setOnState] = useState(() => typeof window !== 'undefined' && read(key))
  return [isOn, next => {
    setOnState(next)
    try {
      if (next) window.localStorage.setItem(key, '1')
      else window.localStorage.removeItem(key)
    } catch {
      // Without storage it holds until the page is left.
    }
  }]
}
