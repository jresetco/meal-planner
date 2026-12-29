/** Longest wait for one call, its retry included. */
export const CALL_TIMEOUT_MS = 25_000
/**
 * Longest time all AI calls of one request may take together. The browser gives
 * up after 120 seconds, and the server has to answer before that.
 */
export const REQUEST_BUDGET_MS = 75_000
export const MAX_AT_ONCE = 8

/** Runs one AI call with the options to pass on to the SDK. Rejects when it fails or its time is up. */
export type RunAi = <T>(call: (options: { abortSignal: AbortSignal; maxRetries: number }) => Promise<T>) => Promise<T>

export interface AiBudget {
  run: RunAi
  /** Whether any call failed or ran out of time. */
  hasFailed: () => boolean
}

/** The time limits for the AI calls of one request. The time starts now. */
export function createAiBudget(): AiBudget {
  const endsAt = Date.now() + REQUEST_BUDGET_MS
  const waiting: (() => void)[] = []
  let running = 0
  let failed = false

  const run: RunAi = async call => {
    // A call that ends hands its place to the next one. None outlasts the budget, so neither does the wait.
    if (running < MAX_AT_ONCE) running++
    else await new Promise<void>(resolve => waiting.push(resolve))

    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const left = endsAt - Date.now()
      if (left <= 0) throw new Error('The time for AI calls in this request is used up')
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error('The AI call took too long')
          controller.abort(error)
          reject(error)
        }, Math.min(CALL_TIMEOUT_MS, left))
      })
      // Raced, so that the wait ends even if the call ignores the signal.
      return await Promise.race([call({ abortSignal: controller.signal, maxRetries: 1 }), timeout])
    } catch (error) {
      failed = true
      throw error
    } finally {
      clearTimeout(timer)
      const next = waiting.shift()
      if (next) next()
      else running--
    }
  }
  return { run, hasFailed: () => failed }
}
