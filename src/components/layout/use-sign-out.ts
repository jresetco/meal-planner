'use client'

import { useState } from 'react'
import { clearOutbox, outbox } from '@/components/trips/data/offline'

/** How long signing out waits for list changes that are still being sent. */
const PATIENCE_MS = 3_000

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** Changes to the list that only this device has. */
const countUnsaved = () => {
  const { unsent, refused } = outbox.getState()
  return unsent + refused.length
}

/**
 * Ends the session, clears what this device keeps, and goes to the sign-in page.
 * Render `<SignOutDialog {...} />` with the result: it asks first when that would lose changes.
 */
export function useSignOut() {
  const [unsaved, setUnsaved] = useState(0)
  const [hasFailed, setHasFailed] = useState(false)
  const [isBusy, setIsBusy] = useState(false)

  const leave = async () => {
    setIsBusy(true)
    const isSignedOut = await fetch('/api/auth/logout', { method: 'POST', signal: AbortSignal.timeout(15_000) })
      .then(response => response.ok, () => false)
    setUnsaved(0)
    // Only the server can end the session, so nothing is cleared before it has.
    setHasFailed(!isSignedOut)
    if (!isSignedOut) return setIsBusy(false)
    await clearOutbox()
    // A whole new page, so that nothing stays in memory either.
    window.location.replace('/auth/login')
  }

  const signOut = async () => {
    if (isBusy) return
    setIsBusy(true)
    if (outbox.getState().unsent > 0) await Promise.race([outbox.flush(), wait(PATIENCE_MS)])
    if (countUnsaved() === 0) return leave()
    setIsBusy(false)
    setUnsaved(countUnsaved())
  }

  const cancel = () => {
    setUnsaved(0)
    setHasFailed(false)
  }
  return { signOut, dialog: { unsaved, hasFailed, isBusy, onConfirm: () => void leave(), onCancel: cancel } }
}
