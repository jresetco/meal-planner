/**
 * Holds changes from other devices back while a finger or mouse button is down
 * and until the click that follows is over, so that no row moves away from under it.
 */
const AFTER_MS = 300
/** The release of a pointer can get lost, so nothing is held longer than this. */
const LONGEST_MS = 5_000
const CHECK_MS = 50

export function createPointerHold(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>) {
  const down = new Set<number>()
  let releasedAt = -Infinity

  const onDown = (event: Event) => {
    const { pointerId, isPrimary } = event as PointerEvent
    // The first finger: any other one still noted here has left unseen.
    if (isPrimary) down.clear()
    down.add(pointerId)
  }
  const onRelease = (event: Event) => {
    down.delete((event as PointerEvent).pointerId)
    releasedAt = Date.now()
  }
  // Capturing, so that no handler on the page can keep an event from arriving.
  const options = { capture: true, passive: true }
  target.addEventListener('pointerdown', onDown, options)
  target.addEventListener('pointerup', onRelease, options)
  target.addEventListener('pointercancel', onRelease, options)

  return {
    async untilFree() {
      const end = Date.now() + LONGEST_MS
      while ((down.size > 0 || Date.now() < releasedAt + AFTER_MS) && Date.now() < end) {
        await new Promise(resolve => setTimeout(resolve, CHECK_MS))
      }
    },
    stop() {
      target.removeEventListener('pointerdown', onDown, options)
      target.removeEventListener('pointerup', onRelease, options)
      target.removeEventListener('pointercancel', onRelease, options)
    },
  }
}
