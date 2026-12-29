import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AdaptiveLimiter,
  classifyFetchError,
  fetchRecipesResilient,
  PaprikaAuthExpiredError,
  PaprikaHttpError,
  type FetchProgress,
  type RetryPolicy,
} from './recipe-fetcher'

type Reply = number | { status: number; retryAfterMs?: number } | 'timeout' | 'network'

/** fetchOne that plays a scripted reply per attempt (default: success) and records when each call started. */
function scripted(script: Record<string, Reply[]>) {
  const calls: { uid: string; at: number }[] = []
  const fetchOne = vi.fn(async (uid: string) => {
    calls.push({ uid, at: Date.now() })
    const reply = script[uid]?.shift()
    if (reply === undefined) return { uid }
    if (reply === 'timeout') throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })
    if (reply === 'network') throw new TypeError('fetch failed')
    const { status, retryAfterMs } = typeof reply === 'number' ? { status: reply, retryAfterMs: undefined } : reply
    throw new PaprikaHttpError(`HTTP ${status}`, status, retryAfterMs)
  })
  const attemptsFor = (uid: string) => calls.filter((c) => c.uid === uid)
  return { fetchOne, calls, attemptsFor }
}

const policy: RetryPolicy = {
  attempts: 4,
  baseDelayMs: 1000,
  maxDelayMs: 30_000,
  maxTotalDelayMs: 60_000,
  finalPassDelayMs: 10_000,
  finalPassConcurrency: 2,
  finalPassAttempts: 2,
}

async function run(params: Parameters<typeof fetchRecipesResilient>[0]) {
  const promise = fetchRecipesResilient({ log: () => {}, ...params })
  const settled = promise.then(
    (value) => ({ value, error: undefined }),
    (error: unknown) => ({ value: undefined, error })
  )
  await vi.runAllTimersAsync()
  return settled
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5) // jitter factor 1.0
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('classifyFetchError', () => {
  it.each([
    [new PaprikaHttpError('x', 429), 'throttled'],
    [new PaprikaHttpError('x', 503), 'throttled'],
    [new PaprikaHttpError('x', 500), 'server_error'],
    [new PaprikaHttpError('x', 401), 'auth'],
    [new PaprikaHttpError('x', 404), 'not_found'],
    [new PaprikaHttpError('x', 400), 'client_error'],
    [Object.assign(new Error('t'), { name: 'TimeoutError' }), 'timeout'],
    [new TypeError('fetch failed'), 'network'],
  ])('%s -> %s', (err, kind) => {
    expect(classifyFetchError(err).kind).toBe(kind)
  })
})

describe('fetchRecipesResilient', () => {
  it('retries transient failures with exponential backoff', async () => {
    const { fetchOne, attemptsFor } = scripted({ a: [500, 'network', 'timeout'] })
    const { value } = await run({ uids: ['a'], fetchOne, concurrency: 1, retry: policy })

    expect(value!.recipes.has('a')).toBe(true)
    expect(value!.failures).toEqual([])
    const at = attemptsFor('a').map((c) => c.at - attemptsFor('a')[0].at)
    expect(at).toEqual([0, 1000, 3000, 7000]) // waits of 1s, 2s, 4s
    expect(value!.stats.failedAttemptsByKind).toEqual({ server_error: 1, network: 1, timeout: 1 })
  })

  it('honors Retry-After instead of the backoff delay, capped at maxDelayMs', async () => {
    const { fetchOne, attemptsFor } = scripted({
      a: [{ status: 429, retryAfterMs: 7000 }, { status: 429, retryAfterMs: 120_000 }],
    })
    const { value } = await run({ uids: ['a'], fetchOne, concurrency: 1, retry: policy })

    expect(value!.failures).toEqual([])
    const at = attemptsFor('a').map((c) => c.at - attemptsFor('a')[0].at)
    expect(at).toEqual([0, 7000, 37_000]) // 7s, then 120s capped to 30s
  })

  it('does not retry 404 and reports it', async () => {
    const { fetchOne, attemptsFor } = scripted({ a: [404] })
    const { value } = await run({ uids: ['a', 'b'], fetchOne, concurrency: 2, retry: policy })

    expect(attemptsFor('a')).toHaveLength(1) // not in the final pass either
    expect(value!.failures).toMatchObject([{ uid: 'a', kind: 'not_found', status: 404, attempts: 1 }])
    expect(value!.recipes.has('b')).toBe(true)
  })

  it('stops on 401 without retrying and fails the whole fetch', async () => {
    const { fetchOne, attemptsFor } = scripted({ b: [401] })
    const { error } = await run({ uids: ['a', 'b', 'c', 'd'], fetchOne, concurrency: 1, retry: policy })

    expect(error).toBeInstanceOf(PaprikaAuthExpiredError)
    expect(attemptsFor('b')).toHaveLength(1)
    expect(attemptsFor('c')).toHaveLength(0) // nothing scheduled after the 401
  })

  it('caps total retry delay per recipe', async () => {
    const { fetchOne, attemptsFor } = scripted({ a: Array(10).fill(500) })
    const { value } = await run({
      uids: ['a'],
      fetchOne,
      concurrency: 1,
      retry: { ...policy, attempts: 10, baseDelayMs: 20_000, maxTotalDelayMs: 50_000, finalPassAttempts: 1 },
    })

    // Main pass: 20s + 30s (capped) = 50s waited, a 3rd wait would pass 50s. Then one final-pass try.
    expect(attemptsFor('a')).toHaveLength(4)
    expect(value!.failures).toMatchObject([{ uid: 'a', kind: 'server_error', attempts: 4 }])
  })

  it('gives persistent failures one final, slower pass and reports what is left', async () => {
    const { fetchOne, attemptsFor } = scripted({
      a: Array(6).fill(500), // fails everything
      b: [500, 500, 500, 500], // fails the main pass, recovers in the final pass
    })
    const progress: FetchProgress[] = []
    const { value } = await run({
      uids: ['a', 'b', 'c'],
      fetchOne,
      concurrency: 3,
      retry: policy,
      onProgress: (p) => progress.push(p),
    })

    expect([...value!.recipes.keys()].sort()).toEqual(['b', 'c'])
    expect(value!.failures).toMatchObject([{ uid: 'a', kind: 'server_error', attempts: 6 }])
    expect(attemptsFor('a')).toHaveLength(6) // 4 main + 2 final
    expect(value!.stats).toMatchObject({ succeeded: 2, failed: 1, finalPassRecovered: 1, finalFailuresByKind: { server_error: 1 } })
    expect(progress.filter((p) => p.pass === 'main').at(-1)).toMatchObject({ done: 3, total: 3, failed: 2 })
    expect(progress.at(-1)).toMatchObject({ pass: 'final', done: 2, total: 2, failed: 1 })
  })

  it('times only the request, not time queued behind a Retry-After pause', async () => {
    const fetchOne = vi.fn(async (uid: string) => {
      await new Promise((r) => setTimeout(r, 100))
      if (uid === 'a' && fetchOne.mock.calls.length === 1) throw new PaprikaHttpError('x', 429, 20_000)
      return { uid }
    })
    const { value } = await run({ uids: ['a', 'b'], fetchOne, concurrency: 1, retry: policy })
    expect(value!.failures).toEqual([])
    expect(value!.stats.slowestAttemptMs).toBe(100)
  })

  it('halves concurrency when Paprika throttles', async () => {
    const { fetchOne } = scripted({ a: [429], b: [429] })
    const { value } = await run({ uids: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], fetchOne, concurrency: 8, retry: policy })

    expect(value!.failures).toEqual([])
    expect(value!.stats.throttleEvents).toBe(2)
    expect(value!.stats.lowestConcurrency).toBe(2) // 8 -> 4 -> 2
  })

  it('logs each failed attempt as structured data', async () => {
    const { fetchOne } = scripted({ a: [{ status: 503, retryAfterMs: 2000 }] })
    const events: Record<string, unknown>[] = []
    await run({ uids: ['a'], fetchOne, concurrency: 1, retry: policy, log: (e) => events.push(e) })

    expect(events).toEqual([
      expect.objectContaining({
        event: 'paprika_recipe_fetch_failed',
        uid: 'a',
        kind: 'throttled',
        status: 503,
        retryAfterMs: 2000,
        willRetry: true,
      }),
    ])
  })
})

describe('AdaptiveLimiter', () => {
  it('never runs more than the current limit at once', async () => {
    const limiter = new AdaptiveLimiter(4)
    limiter.onThrottle() // 4 -> 2
    let inFlight = 0
    let peak = 0
    const tasks = Array.from({ length: 10 }, () =>
      limiter.run(async () => {
        inFlight++
        peak = Math.max(peak, inFlight)
        await new Promise((r) => setTimeout(r, 100))
        inFlight--
      })
    )
    await vi.runAllTimersAsync()
    await Promise.all(tasks)
    expect(peak).toBe(2)
  })

  it('climbs back toward the max after a run of successes', () => {
    const limiter = new AdaptiveLimiter(8)
    limiter.onThrottle() // 4
    for (let i = 0; i < 16; i++) limiter.onSuccess()
    expect(limiter.limit).toBe(5)
    expect(limiter.lowest).toBe(4)
  })
})
