import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSimpleModel } from '@/lib/ai/provider'
import { createAiHelpers, failureResponse, readBody, resultResponse, serverError, tripResponse } from './http'
import type { Failure } from './service/common'
import { z } from 'zod'

vi.mock('@/lib/ai/provider', () => ({ getSimpleModel: vi.fn(() => ({})) }))

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('failureResponse', () => {
  const cases: [Failure, number][] = [
    [{ ok: false, reason: 'not_found', message: 'm' }, 404],
    [{ ok: false, reason: 'validation', message: 'm' }, 400],
    [{ ok: false, reason: 'wrong_status', message: 'm' }, 409],
    [{ ok: false, reason: 'reopen_refused', message: 'm' }, 409],
    [{ ok: false, reason: 'not_buildable', message: 'm', lineIds: ['l1'] }, 422],
    [{ ok: false, reason: 'needs_confirmation', message: 'm', activeTrip: { id: 't1', label: null } }, 409],
  ]

  it.each(cases)('maps %o', async (failure, status) => {
    const expected: Record<string, unknown> = { ...failure, error: failure.message }
    delete expected.ok
    delete expected.message
    const response = failureResponse(failure)
    expect(response.status).toBe(status)
    expect(await response.json()).toEqual(expected)
  })
})

describe('responses and bodies', () => {
  it('returns data, or success when there is none', async () => {
    expect(await resultResponse({ ok: true, data: { a: 1 } }).json()).toEqual({ a: 1 })
    expect(await resultResponse({ ok: true, data: null }).json()).toEqual({ success: true })
    expect(resultResponse({ ok: true, data: 1 }, 201).status).toBe(201)
  })

  it('hides unexpected errors', async () => {
    const response = serverError('/x', new Error('secret detail'))
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Something went wrong' })
  })

  it('answers 400 to a body that is not JSON', async () => {
    const request = new Request('http://localhost/x', { method: 'POST', body: 'nope' })
    const body = await readBody(request, z.object({}), '/x')
    expect(body.response?.status).toBe(400)
  })
})

describe('createAiHelpers', () => {
  it('builds every helper', () => {
    const fn = expect.any(Function)
    expect(createAiHelpers()).toEqual({ classify: fn, aiNormalize: fn, aiStructure: fn, hasFailed: fn })
  })

  it('returns none when the model cannot be made', () => {
    vi.mocked(getSimpleModel).mockImplementationOnce(() => {
      throw new Error('no key')
    })
    const helpers = createAiHelpers()
    expect(helpers).toEqual({ hasFailed: expect.any(Function) })
    expect(helpers.hasFailed?.()).toBe(true)
  })

  it('remember a failed call, and the response says so without details', async () => {
    const helpers = createAiHelpers()
    const trip = { ok: true, data: { id: 't' } } as const
    expect(await tripResponse(trip, helpers).json()).toEqual({ id: 't' })
    // The mocked model is no model at all.
    await expect(helpers.classify!('tacos')).rejects.toThrow()
    const response = tripResponse(trip, helpers, 201)
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ id: 't', aiFailed: true })
    expect(tripResponse({ ok: false, reason: 'not_found', message: 'm' }, helpers).status).toBe(404)
  })
})
