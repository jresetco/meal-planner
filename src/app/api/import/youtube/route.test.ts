import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ImportTimeoutError, importVideo, PaprikaImportError } from '@/lib/recipe-import/import-video'
import { VideoUnavailableError } from '@/lib/recipe-import/youtube'
import { queueTask } from '@/lib/recipe-import/todoist'
import { middleware } from '@/middleware'
import { POST } from './route'

vi.mock('@/lib/recipe-import/default-deps', () => ({ defaultDeps: () => ({}) }))
vi.mock('@/lib/recipe-import/import-video', async (original) => ({ ...(await original<object>()), importVideo: vi.fn() }))
vi.mock('@/lib/recipe-import/todoist', async (original) => ({ ...(await original<object>()), queueTask: vi.fn() }))

const LINK = 'https://youtu.be/abcdefghijk'
const send = (body: unknown, key: string | null = 'test-import-key') =>
  POST(
    new Request('http://localhost/api/import/youtube', {
      method: 'POST',
      headers: key === null ? {} : { 'x-import-key': key },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
const codeOf = async (res: Response) => [res.status, (await res.json()).code]

beforeEach(() => {
  vi.stubEnv('IMPORT_API_KEY', 'test-import-key')
  vi.mocked(importVideo).mockResolvedValue({ status: 'imported' } as never)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

describe('POST /api/import/youtube', () => {
  it.each([[null], [''], ['wrong'], ['test-import-key2']])('refuses key %j', async (key) => {
    expect(await codeOf(await send({ url: LINK }, key))).toEqual([401, 'IMPORT_KEY_INVALID'])
    expect(importVideo).not.toHaveBeenCalled()
  })

  it('refuses everything when no key is configured', async () => {
    vi.stubEnv('IMPORT_API_KEY', '')
    expect(await codeOf(await send({ url: LINK }, ''))).toEqual([503, 'IMPORT_NOT_CONFIGURED'])
  })

  it.each([
    ['not json', 'BAD_REQUEST'],
    ['null', 'BAD_REQUEST'],
    [{ url: LINK, dryRun: 'true' }, 'BAD_REQUEST'],
    [{ url: LINK, force: 1 }, 'BAD_REQUEST'],
    [JSON.stringify({ url: LINK, pad: 'x'.repeat(20_000) }), 'BAD_REQUEST'],
    [{ url: 'https://example.com' }, 'BAD_LINK'],
    [{}, 'BAD_LINK'],
  ])('rejects a bad request (%#)', async (body, code) => {
    expect(await codeOf(await send(body))).toEqual([400, code])
    expect(importVideo).not.toHaveBeenCalled()
  })

  it('passes the video id and options on', async () => {
    const res = await send({ url: `Make this ${LINK}?si=x`, dryRun: true })
    expect([res.status, await res.json()]).toEqual([200, { status: 'imported' }])
    expect(importVideo).toHaveBeenCalledWith('abcdefghijk', { dryRun: true, force: false }, {})
  })

  it.each([
    [new VideoUnavailableError(), 404, 'VIDEO_UNAVAILABLE'],
    [new PaprikaImportError('busy'), 502, 'PAPRIKA_FAILED'],
    [new ImportTimeoutError(), 504, 'IMPORT_TIMEOUT'],
  ])('maps %s', async (err, status, code) => {
    vi.mocked(importVideo).mockRejectedValue(err)
    expect(await codeOf(await send({ url: LINK }))).toEqual([status, code])
  })

  it('queues a Todoist task and answers at once', async () => {
    vi.stubEnv('TODOIST_API_TOKEN', 'test-token')
    vi.mocked(queueTask).mockReturnValue('queued')
    const res = await send({ todoistTaskId: '6h4xfHHjHJchQgQR' })
    expect([res.status, await res.json()]).toEqual([202, { status: 'queued' }])
    expect(importVideo).not.toHaveBeenCalled()
    vi.mocked(queueTask).mockReturnValue('full')
    expect(await codeOf(await send({ todoistTaskId: '6h4xfHHjHJchQgQR' }))).toEqual([429, 'QUEUE_FULL'])
  })

  it('refuses a bad Todoist request', async () => {
    expect(await codeOf(await send({ todoistTaskId: 'a1' }, 'wrong'))).toEqual([401, 'IMPORT_KEY_INVALID'])
    vi.stubEnv('TODOIST_API_TOKEN', '')
    expect(await codeOf(await send({ todoistTaskId: 'a1' }))).toEqual([503, 'TODOIST_NOT_CONFIGURED'])
    for (const body of [{ todoistTaskId: '../x' }, { todoistTaskId: 'a1', force: true }, { todoistTaskId: 'a1', url: LINK }]) {
      expect(await codeOf(await send(body))).toEqual([400, 'BAD_REQUEST'])
    }
    expect(queueTask).not.toHaveBeenCalled()
  })

  it('hides the details of an unexpected error', async () => {
    vi.mocked(importVideo).mockRejectedValue(new Error('internal detail'))
    const res = await send({ url: LINK })
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('internal detail')
  })

  it('runs one import per video at a time, then frees it', async () => {
    let finish = () => {}
    vi.mocked(importVideo).mockReturnValueOnce(new Promise((resolve) => { finish = () => resolve({} as never) }))
    const first = send({ url: LINK })
    await vi.waitFor(() => expect(importVideo).toHaveBeenCalled())
    expect(await codeOf(await send({ url: LINK }))).toEqual([409, 'IMPORT_IN_PROGRESS'])
    expect(await codeOf(await send({ url: 'https://youtu.be/zzzzzzzzzzz' }))).toEqual([409, 'IMPORT_BUSY'])
    finish()
    await first
    expect((await send({ url: LINK })).status).toBe(200)
  })
})

describe('daily limit', () => {
  it('stops at 100 a day and starts over the next day', async () => {
    vi.useFakeTimers({ now: new Date('2030-01-01T12:00:00Z'), toFake: ['Date'] })
    for (let i = 0; i < 100; i++) expect((await send({ url: LINK })).status).toBe(200)
    expect(await codeOf(await send({ url: LINK }))).toEqual([429, 'DAILY_LIMIT'])
    vi.setSystemTime(new Date('2030-01-02T12:00:00Z'))
    expect((await send({ url: LINK })).status).toBe(200)
    vi.useRealTimers()
  })
})

describe('middleware', () => {
  const visit = (path: string) => middleware(new NextRequest(`http://localhost${path}`, { method: 'POST' }))

  it('lets exactly the import path through without a login', async () => {
    vi.stubEnv('APP_AUTH_SECRET', 'test-secret')
    expect((await visit('/api/import/youtube')).headers.get('x-middleware-next')).toBe('1')
    for (const path of ['/api/import/youtube-other', '/api/import/youtube/x', '/api/import', '/api/recipes']) {
      expect((await visit(path)).status).toBe(401)
    }
  })
})
