/**
 * The pocket lock before the scripts of the page have started, as after a reload:
 * the links of the server's page would work until then.
 *
 * The script runs while the page is read, before anything is painted. It only
 * swallows clicks and changes nothing on the page. The real lock takes over with
 * `releaseEarlyLock`. When that never comes, it ends by itself: at once if a
 * script fails to load, else after a while.
 */
import { POCKET_LOCK_KEY } from './pocket-lock'

const NAME = 'releaseEarlyLock'
const LONGEST_MS = 10_000

export const EARLY_LOCK_SCRIPT = `(function () {
  try {
    var id = localStorage.getItem('${POCKET_LOCK_KEY}')
    if (!id || location.pathname !== '/trips/' + encodeURIComponent(id)) return
    var stop = function (event) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    var onError = function (event) {
      if (event.target && event.target.tagName === 'SCRIPT') release()
    }
    var release = function () {
      window.removeEventListener('click', stop, { capture: true })
      window.removeEventListener('error', onError, { capture: true })
    }
    window.addEventListener('click', stop, { capture: true })
    window.addEventListener('error', onError, { capture: true })
    window.${NAME} = release
    setTimeout(release, ${LONGEST_MS})
  } catch (error) {
    // Without storage nothing is locked.
  }
})()`

/** Once the real lock is in place, or there is none. */
export const releaseEarlyLock = (): void =>
  (window as Window & { [NAME]?: () => void })[NAME]?.()
