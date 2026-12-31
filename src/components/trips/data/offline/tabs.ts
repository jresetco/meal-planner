/** What the tabs of one browser have to agree on. Both work without the browser's support, for one tab. */
import type { OtherTabs, TabMessage } from './outbox'

const NAME = 'meal-planner-changes'
/** A tab in the background can be stopped by the phone while it sends. */
const PATIENCE_MS = 15_000

/**
 * Runs `run` while no other tab does. One that holds on for too long is passed
 * over: the server recognizes a change that is sent twice.
 */
export async function exclusive<R>(run: () => Promise<R>): Promise<R> {
  if (!('locks' in navigator)) return run()
  let running: Promise<R> | undefined
  const start = () => (running = run())
  try {
    return await navigator.locks.request(NAME, { signal: AbortSignal.timeout(PATIENCE_MS) }, start)
  } catch (error) {
    // Passed over itself, or `run` failed.
    if (running) return running
    if (!(error instanceof DOMException)) throw error
  }
  try {
    return await navigator.locks.request(NAME, { steal: true }, start)
  } catch {
    return running ?? run()
  }
}

/** Messages of another account's tabs are left out. */
export function otherTabs(currentAccount: () => string | null): OtherTabs {
  if (typeof BroadcastChannel === 'undefined') return { tell: () => {}, listen: () => {} }
  const channel = new BroadcastChannel(NAME)
  return {
    tell: message => channel.postMessage({ account: currentAccount(), message }),
    listen(listener) {
      channel.onmessage = ({ data }: MessageEvent<{ account: string | null; message: TabMessage }>) => {
        if (data.account === currentAccount()) listener(data.message)
      }
    },
  }
}
