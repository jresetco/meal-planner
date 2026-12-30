/** Which trip's list is locked for the pocket on this device. It survives a reload. */
export const POCKET_LOCK_KEY = 'trip-pocket-lock'

export function createPocketLock(storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  const listeners = new Set<() => void>()
  /** Undefined until it is read. */
  let tripId: string | null | undefined

  const get = (): string | null => {
    if (tripId !== undefined) return tripId
    try {
      tripId = storage().getItem(POCKET_LOCK_KEY)
    } catch {
      tripId = null
    }
    return tripId
  }
  const set = (next: string | null) => {
    if (next === get()) return
    tripId = next
    try {
      if (next === null) storage().removeItem(POCKET_LOCK_KEY)
      else storage().setItem(POCKET_LOCK_KEY, next)
    } catch {
      // Without storage it holds until the page is loaded again.
    }
    for (const listener of listeners) listener()
  }
  return {
    get,
    lock: (id: string) => set(id),
    /** Ends the lock of this trip's list, and leaves that of another one alone. */
    unlock(id: string) {
      if (get() === id) set(null)
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

/** How far the slide has to go: nearly to the end, so that a brush against it does nothing. */
const FULL = 0.95

/** How far the handle is, in pixels, for a finger that went from one place to another. */
export const slideOffset = (from: number, to: number, travel: number): number =>
  Math.min(Math.max(to - from, 0), Math.max(travel, 0))

/** Whether letting go here unlocks. */
export const isFullSlide = (offset: number, travel: number): boolean => travel > 0 && offset >= travel * FULL

/**
 * Takes everything on the page out of reach except `bar`. The content of `scroller`
 * becomes inert and the scroller itself doesn't, so that it still scrolls. Also
 * for what is added to the page later, such as a dialog. Returns the way back.
 */
export function makeRestInert(bar: Element, scroller: Element | null): () => void {
  const changed = new Set<Element>()
  const path: Element[] = []
  for (let element: Element | null = bar; element && element !== document.body; element = element.parentElement) {
    path.push(element)
  }
  const apply = () => {
    const beside = path.flatMap(element => [...(element.parentElement?.children ?? [])])
      .filter(element => !path.includes(element) && element !== scroller)
    for (const element of [...beside, ...(scroller?.children ?? [])]) {
      if (element.hasAttribute('inert')) continue
      element.setAttribute('inert', '')
      changed.add(element)
    }
  }
  apply()
  const observer = new MutationObserver(apply)
  for (const element of path) if (element.parentElement) observer.observe(element.parentElement, { childList: true })
  if (scroller) observer.observe(scroller, { childList: true })
  return () => {
    observer.disconnect()
    for (const element of changed) element.removeAttribute('inert')
  }
}
