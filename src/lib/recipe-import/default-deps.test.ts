import { afterEach, describe, expect, it, vi } from 'vitest'
import prisma from '@/lib/db'
import { createPaprikaClient } from '@/lib/paprika/client'
import { connectPaprika, defaultDeps, fetchPagePhoto, fetchStill } from './default-deps'
import { safeFetchBytes } from './safe-fetch'

vi.mock('@/lib/db', () => ({ default: { mealSettings: { findUnique: vi.fn() } } }))
vi.mock('@/lib/auth', () => ({ DEFAULT_HOUSEHOLD_ID: 'default-household' }))
vi.mock('@/lib/crypto', () => ({ isEncrypted: (t: string) => t.startsWith('enc:'), decrypt: (t: string) => t.slice(4) }))
vi.mock('./safe-fetch', async (original) => ({ ...(await original<object>()), safeFetchBytes: vi.fn() }))
vi.mock('@/lib/paprika/client', async (original) => ({ ...(await original<object>()), createPaprikaClient: vi.fn() }))
afterEach(() => vi.resetAllMocks())

const STILL = 'https://i.ytimg.com/vi/x/oar1.jpg'
const reply = (bytes: number[] | Uint8Array, init?: ResponseInit) => vi.fn<typeof fetch>(async () => new Response(new Uint8Array(bytes), init))

describe('fetchStill', () => {
  it('returns a JPEG and refuses redirects', async () => {
    const fetchImpl = reply([0xff, 0xd8, 0xff, 1])
    await expect(fetchStill(STILL, fetchImpl)).resolves.toHaveLength(4)
    expect(fetchImpl.mock.calls[0][1]?.redirect).toBe('error')
  })

  it.each(['http://i.ytimg.com/a.jpg', 'https://i.ytimg.com.bad.example/a.jpg', 'https://i.ytimg.com:8443/a.jpg', 'https://127.0.0.1/a.jpg'])('never requests %s', async (url) => {
    const fetchImpl = reply([])
    await expect(fetchStill(url, fetchImpl)).rejects.toThrow('Not a YouTube image')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects other files, errors and oversized images', async () => {
    await expect(fetchStill(STILL, reply([1, 2, 3]))).rejects.toThrow('not a JPEG')
    await expect(fetchStill(STILL, reply([], { status: 404 }))).rejects.toThrow('HTTP 404')
    await expect(fetchStill(STILL, reply(new Uint8Array(3 * 1024 * 1024 + 1)))).rejects.toThrow('too large')
  })
})

describe('fetchPagePhoto', () => {
  const answer = (status: number, bytes: number[]) =>
    vi.mocked(safeFetchBytes).mockResolvedValue({ url: '', status, contentType: 'image/jpeg', body: Buffer.from(bytes) })

  it('accepts only a JPEG that loaded', async () => {
    answer(200, [0xff, 0xd8, 0xff, 1])
    await expect(fetchPagePhoto('https://cook.example/a.jpg')).resolves.toHaveLength(4)
    expect(vi.mocked(safeFetchBytes).mock.calls[0][1]).toMatchObject({ maxBytes: 3 * 1024 * 1024 })
    answer(200, [0x89, 0x50, 0x4e, 0x47])
    await expect(fetchPagePhoto('https://cook.example/a.png')).rejects.toThrow('not a JPEG')
    answer(404, [0xff, 0xd8, 0xff])
    await expect(fetchPagePhoto('https://cook.example/b.jpg')).rejects.toThrow('HTTP 404')
  })
})

describe('connectPaprika', () => {
  const settings = (value: unknown) => vi.mocked(prisma.mealSettings.findUnique).mockResolvedValue(value as never)

  it('uses the login of the default household', async () => {
    settings({ paprikaEmail: 'me@mail.example', paprikaPassword: 'enc:test-pass' })
    await connectPaprika()
    expect(vi.mocked(prisma.mealSettings.findUnique).mock.calls[0][0].where).toEqual({ householdId: 'default-household' })
    expect(createPaprikaClient).toHaveBeenCalledWith('me@mail.example', 'test-pass')
  })

  it('says so when no login is set', async () => {
    settings(null)
    await expect(connectPaprika()).rejects.toMatchObject({ name: 'ImportSetupError' })
  })
})

it('switches off the steps whose keys are missing', () => {
  expect(defaultDeps({} as NodeJS.ProcessEnv)).toMatchObject({ ai: null, recipeFromVideo: null })
  expect(defaultDeps({ AI_PROVIDER: 'anthropic', OPENAI_API_KEY: 'x' } as unknown as NodeJS.ProcessEnv).ai).toBeNull()
  expect(defaultDeps({ OPENAI_API_KEY: 'x' } as unknown as NodeJS.ProcessEnv).ai).not.toBeNull()
})
