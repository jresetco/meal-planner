/**
 * Notices when the server doesn't answer at all: a request hangs, or was given
 * up, and no other one has been answered since it was sent.
 */
const SILENCE_MS = 10_000

let timer: ReturnType<typeof setTimeout> | undefined
let silent = false
const listeners = new Set<() => void>()

function setSilent(next: boolean) {
  if (silent === next) return
  silent = next
  listeners.forEach(listener => listener())
}

export const isSilent = () => silent
export function subscribeToSilence(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** A request was sent. The time runs from the first one that waits. */
export function noteRequest() {
  timer ??= setTimeout(() => setSilent(true), SILENCE_MS)
}

export function noteAnswer() {
  clearTimeout(timer)
  timer = undefined
  setSilent(false)
}
