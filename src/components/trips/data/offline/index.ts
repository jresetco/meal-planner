'use client'

/** The one outbox of the page, and what the screens show of it. */
import { useSyncExternalStore } from 'react'
import { sendChange } from '../api'
import { isServerWell, noteFailing, onRetry } from '../connection'
import { showMessage } from '../messages'
import { currentAccount, deviceId } from './account'
import { clearDevice, deviceChanges, dropTripOfOthers, keepTrip, readTrip } from './device'
import { createOutbox, memoryStorage, type OutboxState } from './outbox'
import { exclusive, otherTabs } from './tabs'

const isBrowser = typeof window !== 'undefined'
const tabs = isBrowser ? otherTabs(currentAccount) : undefined

export const outbox = createOutbox({
  // On the server the outbox exists, but nothing is ever put in.
  storage: isBrowser ? deviceChanges : memoryStorage(),
  tabs,
  exclusive: isBrowser ? exclusive : undefined,
  isServerWell,
  send: (change, timing) =>
    sendChange(change, { ...timing, device: deviceId(), account: currentAccount() ?? undefined }),
  onProblem: problem => noteFailing('outbox', problem?.reason === 'network' || problem?.reason === 'server'),
  onOvertaken: ({ itemName }) => showMessage(`${itemName}: the later change from another device was kept.`),
  onSignedOut: () => window.location.replace('/auth/login'),
})

/** Where `useTrip` keeps the active trip. */
export const device = { readTrip, keepTrip }

const EMPTY: OutboxState = { unsent: 0, problem: null, justSent: 0, refused: [], isDurable: true }

export const useOutbox = (): OutboxState => useSyncExternalStore(outbox.subscribe, outbox.getState, () => EMPTY)

/** Send what waits whenever there is a new chance to. Returns what ends that. */
export function startOutbox(): () => void {
  void dropTripOfOthers()
  outbox.start()
  const flush = () => {
    if (!document.hidden) void outbox.flush()
  }
  const warn = (event: BeforeUnloadEvent) => {
    const { unsent, isDurable } = outbox.getState()
    if (unsent > 0 && !isDurable) event.preventDefault()
  }
  const stopRetrying = onRetry('outbox', flush)
  document.addEventListener('visibilitychange', flush)
  window.addEventListener('pageshow', flush)
  window.addEventListener('online', flush)
  window.addEventListener('beforeunload', warn)
  return () => {
    stopRetrying()
    document.removeEventListener('visibilitychange', flush)
    window.removeEventListener('pageshow', flush)
    window.removeEventListener('online', flush)
    window.removeEventListener('beforeunload', warn)
  }
}

/** For signing out, once the session has ended: empties this device and the other tabs. */
export async function clearOutbox(): Promise<void> {
  outbox.close()
  await clearDevice()
  tabs?.tell({ type: 'signed-out' })
}
