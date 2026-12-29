/**
 * Downloads recipe details from Paprika one request per recipe, with:
 * - failure classification (throttled / timeout / auth / not_found / server_error / network / ...)
 * - per-request retries: exponential backoff with jitter, Retry-After honored, capped attempts and delay
 * - adaptive concurrency: halves the number of requests in flight when Paprika throttles,
 *   pauses everyone for Retry-After, and creeps back up after a run of successes
 * - one final, slower pass over whatever still failed
 * - diagnostics (counts by failure kind, a capped sample of failures) so the cause is visible
 *   without access to server logs
 */

import { mapWithConcurrency } from './concurrency'

export type FetchFailureKind =
  | 'throttled' // 429, 503
  | 'timeout' // request timed out, 408
  | 'auth' // 401, 403: token expired
  | 'not_found' // 404
  | 'client_error' // other 4xx
  | 'server_error' // other 5xx
  | 'network' // connection reset, DNS, etc.
  | 'invalid_response' // 200 without the expected body
  | 'unknown'

export class PaprikaHttpError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfterMs?: number) {
    super(message)
    this.name = 'PaprikaHttpError'
  }
}

export class PaprikaInvalidResponseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaprikaInvalidResponseError'
  }
}

export interface ClassifiedError {
  kind: FetchFailureKind
  status?: number
  retryAfterMs?: number
  message: string
}

export function classifyFetchError(err: unknown): ClassifiedError {
  const message = (err instanceof Error ? err.message : String(err)).slice(0, 200)
  if (err instanceof PaprikaHttpError) {
    const { status, retryAfterMs } = err
    const kind: FetchFailureKind =
      status === 401 || status === 403 ? 'auth'
        : status === 404 ? 'not_found'
        : status === 429 || status === 503 ? 'throttled'
        : status === 408 ? 'timeout'
        : status >= 500 ? 'server_error'
        : 'client_error'
    return { kind, status, retryAfterMs, message }
  }
  if (err instanceof PaprikaInvalidResponseError) return { kind: 'invalid_response', message }
  const name = err instanceof Error ? err.name : ''
  if (name === 'TimeoutError' || name === 'AbortError') return { kind: 'timeout', message }
  if (err instanceof TypeError) return { kind: 'network', message } // undici: "fetch failed"
  return { kind: 'unknown', message }
}

const RETRYABLE: ReadonlySet<FetchFailureKind> = new Set([
  'throttled',
  'timeout',
  'server_error',
  'network',
  'invalid_response',
  'unknown',
])

export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(value)
  return Number.isNaN(date) ? undefined : Math.max(0, date - now)
}

export interface RetryPolicy {
  /** Attempts per recipe in the main pass, including the first (default 4). */
  attempts?: number
  /** First backoff delay; doubles per attempt, ±50% jitter (default 2000). */
  baseDelayMs?: number
  /** Longest single wait, including Retry-After (default 30000). */
  maxDelayMs?: number
  /** Most total waiting per recipe in one pass (default 60000). */
  maxTotalDelayMs?: number
  /** Pause before the final pass (default 10000). */
  finalPassDelayMs?: number
  /** Max concurrency in the final pass (default 2). */
  finalPassConcurrency?: number
  /** Attempts per recipe in the final pass (default 2). */
  finalPassAttempts?: number
}

export interface RecipeFetchFailure extends ClassifiedError {
  uid: string
  attempts: number
  /** Duration of the last attempt. */
  durationMs: number
}

export interface RecipeFetchStats {
  requested: number
  succeeded: number
  failed: number
  totalAttempts: number
  /** Every failed attempt, including ones a retry later recovered from. */
  failedAttemptsByKind: Partial<Record<FetchFailureKind, number>>
  /** Recipes still failing at the end, by the kind of their last error. */
  finalFailuresByKind: Partial<Record<FetchFailureKind, number>>
  throttleEvents: number
  lowestConcurrency: number
  slowestAttemptMs: number
  finalPassRecovered: number
}

export interface FetchProgress {
  pass: 'main' | 'final'
  done: number
  total: number
  failed: number
  concurrency: number
}

export interface FetchRecipesResult<T> {
  recipes: Map<string, T>
  failures: RecipeFetchFailure[]
  stats: RecipeFetchStats
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Gates how many requests are in flight. Throttling halves the limit and can pause
 * everyone (Retry-After); successes slowly raise it back to the max.
 */
export class AdaptiveLimiter {
  limit: number
  lowest: number
  private inFlight = 0
  private successStreak = 0
  private pauseUntil = 0
  private waiters: (() => void)[] = []

  constructor(private readonly max: number, private readonly min = 1) {
    this.limit = max
    this.lowest = max
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    for (;;) {
      const pause = this.pauseUntil - Date.now()
      if (pause > 0) {
        await sleep(pause)
        continue
      }
      if (this.inFlight < this.limit) break
      await new Promise<void>((resolve) => this.waiters.push(resolve))
    }
    this.inFlight++
    try {
      return await fn()
    } finally {
      this.inFlight--
      this.waiters.shift()?.()
    }
  }

  onSuccess() {
    this.successStreak++
    if (this.limit < this.max && this.successStreak >= this.limit * 4) {
      this.limit++
      this.successStreak = 0
      this.waiters.shift()?.()
    }
  }

  onThrottle(retryAfterMs?: number) {
    this.successStreak = 0
    this.limit = Math.max(this.min, Math.floor(this.limit / 2))
    this.lowest = Math.min(this.lowest, this.limit)
    if (retryAfterMs) this.pauseUntil = Math.max(this.pauseUntil, Date.now() + retryAfterMs)
  }
}

/** Thrown when Paprika rejects the token: every remaining request would fail the same way. */
export class PaprikaAuthExpiredError extends Error {
  constructor() {
    super('Authentication token expired. Please sync again.')
    this.name = 'PaprikaAuthExpiredError'
  }
}

export async function fetchRecipesResilient<T>(params: {
  uids: string[]
  fetchOne: (uid: string) => Promise<T>
  concurrency?: number
  retry?: RetryPolicy
  onProgress?: (p: FetchProgress) => void
  /** Structured log sink for failed attempts (default: console.warn as JSON). */
  log?: (event: Record<string, unknown>) => void
}): Promise<FetchRecipesResult<T>> {
  const { uids, fetchOne, concurrency = 8, onProgress } = params
  const policy = {
    attempts: 4,
    baseDelayMs: 2000,
    maxDelayMs: 30_000,
    maxTotalDelayMs: 60_000,
    finalPassDelayMs: 10_000,
    finalPassConcurrency: 2,
    finalPassAttempts: 2,
    ...params.retry,
  }
  const log = params.log ?? ((e) => console.warn(JSON.stringify(e)))

  const recipes = new Map<string, T>()
  const stats: RecipeFetchStats = {
    requested: uids.length,
    succeeded: 0,
    failed: 0,
    totalAttempts: 0,
    failedAttemptsByKind: {},
    finalFailuresByKind: {},
    throttleEvents: 0,
    lowestConcurrency: concurrency,
    slowestAttemptMs: 0,
    finalPassRecovered: 0,
  }
  let authExpired = false

  /** Try one recipe up to `attempts` times. Resolves with the failure, or null on success. */
  const fetchWithRetry = async (
    uid: string,
    limiter: AdaptiveLimiter,
    attempts: number,
    pass: FetchProgress['pass']
  ): Promise<RecipeFetchFailure | null> => {
    let waited = 0
    for (let attempt = 1; ; attempt++) {
      if (authExpired) throw new PaprikaAuthExpiredError()
      // Time only the request itself, not time spent queued behind the limiter or a Retry-After pause.
      let started = Date.now()
      try {
        const recipe = await limiter.run(() => {
          started = Date.now()
          return fetchOne(uid)
        })
        stats.totalAttempts++
        stats.slowestAttemptMs = Math.max(stats.slowestAttemptMs, Date.now() - started)
        limiter.onSuccess()
        recipes.set(uid, recipe)
        return null
      } catch (err) {
        const durationMs = Date.now() - started
        stats.totalAttempts++
        stats.slowestAttemptMs = Math.max(stats.slowestAttemptMs, durationMs)
        const c = classifyFetchError(err)
        stats.failedAttemptsByKind[c.kind] = (stats.failedAttemptsByKind[c.kind] ?? 0) + 1
        if (c.kind === 'auth') {
          authExpired = true
          throw new PaprikaAuthExpiredError()
        }
        if (c.kind === 'throttled') {
          stats.throttleEvents++
          limiter.onThrottle(c.retryAfterMs && Math.min(c.retryAfterMs, policy.maxDelayMs))
          stats.lowestConcurrency = Math.min(stats.lowestConcurrency, limiter.lowest)
        }

        const backoff = Math.min(
          policy.maxDelayMs,
          c.retryAfterMs ?? policy.baseDelayMs * 2 ** (attempt - 1) * (0.5 + Math.random())
        )
        const willRetry =
          RETRYABLE.has(c.kind) && attempt < attempts && waited + backoff <= policy.maxTotalDelayMs
        log({
          event: 'paprika_recipe_fetch_failed',
          uid,
          pass,
          attempt,
          kind: c.kind,
          status: c.status,
          retryAfterMs: c.retryAfterMs,
          durationMs,
          concurrency: limiter.limit,
          willRetry,
          message: c.message,
        })
        if (!willRetry) return { uid, ...c, attempts: attempt, durationMs }
        waited += backoff
        await sleep(backoff)
      }
    }
  }

  // Main pass
  const mainLimiter = new AdaptiveLimiter(concurrency)
  let done = 0
  let failures: RecipeFetchFailure[] = []
  onProgress?.({ pass: 'main', done, total: uids.length, failed: 0, concurrency })
  await mapWithConcurrency(uids, concurrency, async (uid) => {
    if (authExpired) return
    const failure = await fetchWithRetry(uid, mainLimiter, policy.attempts, 'main')
    if (failure) failures.push(failure)
    done++
    onProgress?.({ pass: 'main', done, total: uids.length, failed: failures.length, concurrency: mainLimiter.limit })
  })
  if (authExpired) throw new PaprikaAuthExpiredError()

  // Final pass over retryable failures, slower
  const retryable = failures.filter((f) => RETRYABLE.has(f.kind))
  if (retryable.length > 0) {
    failures = failures.filter((f) => !RETRYABLE.has(f.kind))
    const finalLimiter = new AdaptiveLimiter(Math.min(policy.finalPassConcurrency, concurrency))
    let finalDone = 0
    onProgress?.({ pass: 'final', done: 0, total: retryable.length, failed: failures.length, concurrency: finalLimiter.limit })
    await sleep(policy.finalPassDelayMs)
    await mapWithConcurrency(retryable, finalLimiter.limit, async (prev) => {
      if (authExpired) return
      const failure = await fetchWithRetry(prev.uid, finalLimiter, policy.finalPassAttempts, 'final')
      if (failure) {
        failures.push({ ...failure, attempts: prev.attempts + failure.attempts })
      } else {
        stats.finalPassRecovered++
      }
      finalDone++
      onProgress?.({
        pass: 'final',
        done: finalDone,
        total: retryable.length,
        failed: failures.length, // permanent failures from the main pass + final-pass failures so far
        concurrency: finalLimiter.limit,
      })
    })
    if (authExpired) throw new PaprikaAuthExpiredError()
    stats.lowestConcurrency = Math.min(stats.lowestConcurrency, finalLimiter.lowest)
  }

  stats.succeeded = recipes.size
  stats.failed = failures.length
  for (const f of failures) {
    stats.finalFailuresByKind[f.kind] = (stats.finalFailuresByKind[f.kind] ?? 0) + 1
  }
  if (failures.length > 0) {
    log({ event: 'paprika_recipe_fetch_summary', ...stats })
  }
  return { recipes, failures, stats }
}
