/**
 * Keeps the phone's screen on through the browser's wake lock.
 *
 * iOS gives one only in answer to a touch, and takes it back whenever the page
 * goes to the background or the battery runs low. So it is asked for again when
 * the page is back in front, and after a refusal with every touch.
 */
export type AwakeState =
  | 'off'
  /** Asked for, not answered yet. */
  | 'asking'
  | 'on'
  /** Refused or taken back: the next touch asks again. */
  | 'waiting'
  | 'unsupported'

type Listening = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

/** The events after which a browser allows what needs a touch or a key. */
const TOUCHES = ['touchend', 'click', 'keydown']

export function createKeepAwake({ wakeLock, page, view, onState }: {
  wakeLock: Pick<WakeLock, 'request'>
  page: Listening & Pick<Document, 'hidden'>
  view: Listening
  onState: (state: AwakeState) => void
}) {
  let held: WakeLockSentinel | null = null
  let asking: Promise<boolean> | null = null
  let isOver = false

  const letGo = (sentinel: WakeLockSentinel) => void sentinel.release().catch(() => undefined)

  const request = async (): Promise<boolean> => {
    try {
      const sentinel = await wakeLock.request('screen')
      if (isOver) {
        letGo(sentinel)
        return false
      }
      held = sentinel
      sentinel.addEventListener('release', () => {
        if (held !== sentinel) return
        held = null
        if (!isOver) onState('waiting')
      })
      onState('on')
      return true
    } catch {
      if (!isOver) onState('waiting')
      return false
    }
  }

  /** Resolves to whether the screen stays on. */
  const ask = (): Promise<boolean> => {
    if (isOver || held || page.hidden) return Promise.resolve(held !== null)
    if (!asking) {
      onState('asking')
      asking = request().finally(() => {
        asking = null
      })
    }
    return asking
  }

  const again = () => void ask()
  const options = { capture: true, passive: true }
  page.addEventListener('visibilitychange', again)
  // Safari can bring a page back from its cache without a visibility change.
  view.addEventListener('pageshow', again)
  for (const type of TOUCHES) view.addEventListener(type, again, options)

  return {
    ask,
    stop() {
      isOver = true
      page.removeEventListener('visibilitychange', again)
      view.removeEventListener('pageshow', again)
      for (const type of TOUCHES) view.removeEventListener(type, again, options)
      if (held) letGo(held)
      held = null
      onState('off')
    },
  }
}
