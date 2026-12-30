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
  /** Fingers on the screen, by the touch events, which go on while a finger scrolls. */
  let touches = 0
  /** A touch that became a scroll: its pointer is cancelled at once, and the finger is still down. */
  let isScrolling = false
  let releasedAt = -Infinity
  let isStopped = false

  const onDown = (event: Event) => {
    const { pointerId, isPrimary } = event as PointerEvent
    // The first finger: any other one still noted here has left unseen.
    if (isPrimary) {
      down.clear()
      isScrolling = false
    }
    down.add(pointerId)
  }
  const onUp = (event: Event) => {
    down.delete((event as PointerEvent).pointerId)
    releasedAt = Date.now()
  }
  const onCancel = (event: Event) => {
    if (touches > 0) isScrolling = true
    onUp(event)
  }
  const onTouch = (event: Event) => {
    touches = (event as TouchEvent).touches.length
    if (touches > 0 || !isScrolling) return
    isScrolling = false
    releasedAt = Date.now()
  }
  const listeners = {
    pointerdown: onDown, pointerup: onUp, pointercancel: onCancel,
    touchstart: onTouch, touchend: onTouch, touchcancel: onTouch,
  }
  // Capturing, so that no handler on the page can keep an event from arriving.
  const options = { capture: true, passive: true }
  for (const [type, listener] of Object.entries(listeners)) target.addEventListener(type, listener, options)

  return {
    /** Resolves once nothing was touched for `afterMs`. */
    async untilFree({ afterMs = AFTER_MS, longestMs = LONGEST_MS } = {}) {
      const end = Date.now() + longestMs
      const isHeld = () => down.size > 0 || isScrolling || Date.now() < releasedAt + afterMs
      while (!isStopped && isHeld() && Date.now() < end) {
        await new Promise(resolve => setTimeout(resolve, CHECK_MS))
      }
    },
    stop() {
      isStopped = true
      for (const [type, listener] of Object.entries(listeners)) target.removeEventListener(type, listener, options)
    },
  }
}
