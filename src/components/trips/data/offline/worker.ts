/** The page's side of the service worker, `public/sw.js`, which opens the trip list without a connection. */

/** The start of the name of every cache of the worker. */
const CACHE_PREFIX = 'meal-planner-'

type Message = { type: 'keep-list'; path: string } | { type: 'forget-list' }

const isSupported = () => 'serviceWorker' in navigator

async function tell(message: Message): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration()
  registration?.active?.postMessage(message)
}

let kept: string | null = null

/** Have the worker keep the list's page and its code. Once per visit is enough. */
export function keepList(tripId: string) {
  if (!isSupported() || kept === tripId) return
  kept = tripId
  // Waits until there is a worker, which can be never.
  void navigator.serviceWorker.ready.then(() => {
    if (kept === tripId) return tell({ type: 'keep-list', path: `/trips/${tripId}` })
  }).catch(() => undefined)
}

const dropCaches = async () => {
  if (!('caches' in window)) return
  const names = await caches.keys()
  await Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX)).map(name => caches.delete(name)))
}

export async function forgetList(): Promise<void> {
  kept = null
  if (!isSupported()) return
  await tell({ type: 'forget-list' }).catch(() => undefined)
  await dropCaches().catch(() => undefined)
}

/** Nothing here may keep the app from working: without a worker it only needs a connection. */
export async function startWorker(): Promise<void> {
  if (!isSupported()) return
  try {
    await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
  } catch {
    // Refused by the browser, or the file could not be loaded.
  }
}

export async function removeWorker(): Promise<void> {
  if (!isSupported()) return
  try {
    const registrations = await navigator.serviceWorker.getRegistrations()
    if (registrations.length === 0) return
    await Promise.all(registrations.map(registration => registration.unregister()))
    await dropCaches()
  } catch {
    // Tried again on the next page.
  }
}

/**
 * The page was opened from what is kept because the server took too long, and
 * then came a newer version of the app. Take it, unless something is being typed or chosen.
 */
export function reloadForNewVersion(): () => void {
  if (!isSupported()) return () => {}
  let isWaiting = false
  const isInUse = () =>
    document.querySelector('[role="dialog"]') !== null ||
    [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type="checkbox"]), textarea')]
      .some(field => field.value !== '')
  const reload = () => {
    if (isWaiting && !isInUse()) window.location.reload()
  }
  const onMessage = ({ data }: MessageEvent<{ type?: string } | null>) => {
    if (data?.type !== 'new-version') return
    isWaiting = true
    reload()
  }
  navigator.serviceWorker.addEventListener('message', onMessage)
  document.addEventListener('visibilitychange', reload)
  return () => {
    navigator.serviceWorker.removeEventListener('message', onMessage)
    document.removeEventListener('visibilitychange', reload)
  }
}
