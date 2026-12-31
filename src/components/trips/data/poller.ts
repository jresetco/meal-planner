/**
 * Asks the server again and again whether something changed: every few seconds,
 * less often while it doesn't answer. One request at a time.
 */
export type PollOutcome =
  | 'ok'
  /** A change of our own was under way, so the answer could not be used. Soon again. */
  | 'busy'
  | 'failed'
  /** The session ended. Stops until `now()`. */
  | 'signed_out'

export type PollProblem = 'unreachable' | 'signed_out'

export const POLL_MS = 4_000
const BUSY_MS = 1_000
const LONGEST_MS = 60_000
/** A phone that wakes up can hold a dead connection, so an answer is not waited for long. */
const ANSWER_MS = 10_000

export interface Poller {
  /** Ask after `delay`, then regularly. */
  start: (delay?: number) => void
  /** Ask at once, then regularly. */
  now: () => void
  stop: () => void
}

export function createPoller(
  poll: (signal: AbortSignal) => Promise<PollOutcome>,
  onProblem: (problem: PollProblem | null) => void = () => {},
  /** Whether something else also says that there is no connection. */
  isCutOff: () => boolean = () => false
): Poller {
  let timer: ReturnType<typeof setTimeout> | undefined
  let asking: AbortController | null = null
  let failures = 0

  const stop = () => {
    clearTimeout(timer)
    asking?.abort()
    asking = null
  }
  const start = (delay = POLL_MS) => {
    stop()
    timer = setTimeout(ask, delay)
  }
  const ask = async () => {
    const mine = new AbortController()
    asking = mine
    const limit = setTimeout(() => mine.abort(), ANSWER_MS)
    const outcome = await poll(mine.signal)
    clearTimeout(limit)
    // Stopped or started again in the meantime.
    if (asking !== mine) return
    asking = null

    if (outcome === 'signed_out') return onProblem('signed_out')
    if (outcome === 'busy') return start(BUSY_MS)
    failures = outcome === 'failed' ? failures + 1 : 0
    // One lost answer in a store is normal and not worth a message.
    if (failures !== 1 || isCutOff()) onProblem(failures ? 'unreachable' : null)
    start(Math.min(POLL_MS * 2 ** failures, LONGEST_MS))
  }
  return { start, stop, now: () => start(0) }
}
