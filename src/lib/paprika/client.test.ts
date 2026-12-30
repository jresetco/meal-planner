import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaprikaClient, PaprikaHttpError } from './client'
import { parseRetryAfter, type RetryPolicy } from './recipe-fetcher'

type Reply = { status: number; headers?: Record<string, string> } | 'network-error'

/** Fake fetch: the manifest lists `uids`; each recipe request takes the next scripted reply (default 200). */
function fakePaprika(uids: string[], script: Record<string, Reply[]> = {}) {
  const calls: Record<string, number> = {}
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/sync/recipes/')) {
      return Response.json({ result: uids.map((uid) => ({ uid, hash: `h-${uid}` })) })
    }
    const uid = url.match(/\/sync\/recipe\/([^/]+)\//)![1]
    calls[uid] = (calls[uid] ?? 0) + 1
    const reply = script[uid]?.shift() ?? { status: 200 }
    if (reply === 'network-error') throw new TypeError('fetch failed')
    if (reply.status !== 200) return new Response('nope', { status: reply.status, headers: reply.headers })
    return Response.json({ result: { uid, name: uid, hash: `h-${uid}`, categories: [], in_trash: false } })
  }))
  const client = new PaprikaClient()
  Object.assign(client, { token: 'test-token' }) // skip login()
  return { client, calls }
}

const fast: RetryPolicy = { baseDelayMs: 1, finalPassDelayMs: 1 }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('PaprikaClient.getRecipe errors', () => {
  it('carries the HTTP status and Retry-After', async () => {
    const { client } = fakePaprika(['a'], { a: [{ status: 429, headers: { 'retry-after': '12' } }] })
    const err = await client.getRecipe('a').catch((e) => e)
    expect(err).toBeInstanceOf(PaprikaHttpError)
    expect(err).toMatchObject({ status: 429, retryAfterMs: 12_000 })
  })

  it('marks 401 as an auth failure', async () => {
    const { client } = fakePaprika(['a'], { a: [{ status: 401 }] })
    await expect(client.getRecipe('a')).rejects.toMatchObject({ status: 401 })
  })
})

describe('parseRetryAfter', () => {
  it('reads seconds and HTTP dates', () => {
    expect(parseRetryAfter('3')).toBe(3000)
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:10 GMT', Date.parse('2026-01-01T00:00:00Z'))).toBe(10_000)
    expect(parseRetryAfter(null)).toBeUndefined()
    expect(parseRetryAfter('soon')).toBeUndefined()
  })
})

describe('PaprikaClient.getRecipesDetailed', () => {
  it('retries through the client and reports what still failed, in manifest order', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client, calls } = fakePaprika(['a', 'b', 'c'], {
      a: [{ status: 503 }, 'network-error'],
      c: [{ status: 404 }],
    })
    const { recipes, failures } = await client.getRecipesDetailed({ retry: fast })
    expect(recipes.map((r) => r.uid)).toEqual(['a', 'b'])
    expect(failures).toMatchObject([{ uid: 'c', kind: 'not_found', status: 404 }])
    expect(calls).toEqual({ a: 3, b: 1, c: 1 })
  })

  it('getRecipes still returns just the recipes', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client } = fakePaprika(['a', 'b'], { a: [{ status: 404 }] })
    expect((await client.getRecipes({ retry: fast })).map((r) => r.uid)).toEqual(['b'])
  })
})

describe('PaprikaClient.getSyncStatus', () => {
  function clientReturning(response: Response) {
    vi.stubGlobal('fetch', vi.fn(async () => response))
    const client = new PaprikaClient()
    Object.assign(client, { token: 'test-token' })
    return client
  }

  it('returns the numeric counters', async () => {
    const client = clientReturning(Response.json({ result: { recipes: 412, categories: 9, junk: 'x' } }))
    await expect(client.getSyncStatus()).resolves.toEqual({ recipes: 412, categories: 9 })
  })

  it('throws PaprikaHttpError on failure', async () => {
    const client = clientReturning(new Response('nope', { status: 503 }))
    await expect(client.getSyncStatus()).rejects.toMatchObject({ status: 503 })
  })
})
