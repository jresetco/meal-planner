import { afterEach, describe, expect, it, vi } from 'vitest'
import { tripsApi, universalItemsApi } from './api'
import { readFailure, request } from './request'

afterEach(() => vi.unstubAllGlobals())

const answer = (status: number, body: string) => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(body, { status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('readFailure', () => {
  it('keeps the reason and its details', () => {
    expect(readFailure(422, { error: 'Fix these', reason: 'not_buildable', lineIds: ['a'] }))
      .toEqual({ ok: false, reason: 'not_buildable', message: 'Fix these', lineIds: ['a'] })
    expect(readFailure(409, { error: 'Sure?', reason: 'needs_confirmation', activeTrip: { id: 't', label: null } }))
      .toEqual({ ok: false, reason: 'needs_confirmation', message: 'Sure?', activeTrip: { id: 't', label: null } })
    expect(readFailure(409, { error: 'No', reason: 'reopen_refused' }).reason).toBe('reopen_refused')
    expect(readFailure(409, { error: 'No', reason: 'wrong_status' }).reason).toBe('wrong_status')
  })

  it('goes by the status when no reason is given', () => {
    expect(readFailure(404, { error: 'Item not found' })).toMatchObject({ reason: 'not_found', message: 'Item not found' })
    expect(readFailure(400, { error: 'Invalid input' }).reason).toBe('validation')
    expect(readFailure(401, { error: 'Unauthorized' }).reason).toBe('unauthorized')
    expect(readFailure(500, null)).toMatchObject({ reason: 'server', message: 'Something went wrong' })
  })
})

describe('request', () => {
  it('returns the data and sends JSON', async () => {
    const fetch = answer(200, '{"id":"t"}')
    expect(await tripsApi.updateItem('t 1', 'i', { isChecked: true })).toEqual({ ok: true, data: { id: 't' } })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/trips/t%201/items/i')
    expect(init).toMatchObject({ method: 'PATCH', body: '{"isChecked":true}' })
  })

  it('escapes what goes in the address', async () => {
    const fetch = answer(200, '[]')
    await tripsApi.searchRecipes('mac & cheese', 5)
    await universalItemsApi.list({ includeBought: true })
    expect(fetch.mock.calls.map(call => call[0]))
      .toEqual(['/api/trips/recipe-search?q=mac+%26+cheese&limit=5', '/api/universal-items?includeBought=true'])
  })

  it('reports no connection and unreadable answers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    expect(await request('GET', '/x')).toMatchObject({ ok: false, reason: 'network' })
    answer(200, '<html>')
    expect(await request('GET', '/x')).toMatchObject({ ok: false, reason: 'server' })
    answer(502, '<html>')
    expect(await request('GET', '/x')).toMatchObject({ ok: false, reason: 'server' })
    // A proxy's page says nothing about the item asked for.
    answer(404, '<html>')
    expect(await request('GET', '/x')).toMatchObject({ ok: false, reason: 'server' })
    answer(429, '{"error":"Too many requests"}')
    expect(await request('GET', '/x')).toMatchObject({ ok: false, reason: 'server' })
  })
})
