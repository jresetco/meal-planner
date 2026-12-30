// The rules of signing in by link or code, through the routes. The database is in
// memory, the clock is set by the tests, and the mailer only records.
import { createHash } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { db, mailer, afterResponse, cookieJar, compare } = await vi.hoisted(async () => ({
  db: (await import('@/lib/sign-in/fake-db')).createFakeDb(),
  mailer: { sendSignInEmail: vi.fn() },
  afterResponse: [] as (() => Promise<void>)[],
  cookieJar: { value: undefined as string | undefined },
  compare: vi.fn(),
}))
vi.mock('@/lib/db', () => ({ default: db.client }))
vi.mock('@/lib/sign-in/email', () => mailer)
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (cookieJar.value === undefined ? undefined : { value: cookieJar.value }) }),
}))
vi.mock('next/server', async importActual => ({
  ...(await importActual<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => afterResponse.push(task),
}))
vi.mock('node:crypto', async importActual => {
  const actual = await importActual<typeof import('node:crypto')>()
  compare.mockImplementation(actual.timingSafeEqual)
  return { ...actual, timingSafeEqual: compare }
})

import { auth, DEFAULT_HOUSEHOLD_ID, DEFAULT_USER_ID } from '@/lib/auth'
import { createMagicLinkToken, verifyMagicLinkToken } from '@/lib/magic-link'
import { AUTH_COOKIE_NAME, createSessionToken, verifySessionToken } from '@/lib/session-token'
import { LIMITS, MAX_ATTEMPTS_PER_CODE, MAX_LIVE_CODES } from '@/lib/sign-in/limits'
import { CODE_DIGITS } from '@/lib/sign-in/rules'
import { middleware } from '@/middleware'
import * as requestLink from './request-link/route'
import * as verifyLink from './verify/route'
import * as verifyCode from './verify-code/route'

const ANA = 'ana@example.test'
const BEN = 'ben@example.test'
const STRANGER = 'stranger@example.test'
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const OTHER_IP = '203.0.113.2'

const call = (route: { POST: (request: NextRequest) => Promise<Response> }, body: object, ip = '203.0.113.1') =>
  route.POST(new NextRequest('http://localhost/api/auth', {
    method: 'POST', body: JSON.stringify(body), headers: { 'x-real-ip': ip },
  }))

async function runAfterResponse() {
  for (const task of afterResponse.splice(0)) await task()
}

interface Mail { to: string; url: string; code: string; token: string }

/** Ask for an email and return it. */
async function requestMail(email: string, { from, ip }: { from?: string; ip?: string } = {}): Promise<Mail> {
  mailer.sendSignInEmail.mockClear()
  expect((await call(requestLink, { email, from }, ip)).status).toBe(200)
  await runAfterResponse()
  const mail = mailer.sendSignInEmail.mock.calls[0][0] as Omit<Mail, 'token'>
  return { ...mail, token: new URL(mail.url).searchParams.get('token') ?? '' }
}

const openLink = (mail: Pick<Mail, 'token'>) => call(verifyLink, { token: mail.token })
const enterCode = (email: string, code: string, ip?: string) => call(verifyCode, { email, code }, ip)
/** A code that differs from the right one. */
const wrong = (code: string, step = 1) => String((Number(code) + step) % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, '0')
/** For tries where being wrong by chance doesn't matter. */
const NO_CODE = '00000000'

const sessionOf = (response: Response) =>
  new RegExp(`${AUTH_COOKIE_NAME}=([^;]+)`).exec(response.headers.get('set-cookie') ?? '')?.[1]

async function expectRefused(response: Response, status = 401) {
  expect(response.status).toBe(status)
  expect(sessionOf(response)).toBeUndefined()
}
async function expectSignedIn(response: Response, email: string) {
  expect(response.status).toBe(200)
  expect(await verifySessionToken(sessionOf(response))).toMatchObject({ sub: email })
}

beforeEach(() => {
  // Just after the start of an hour and a day, so that no limit window ends during a test.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 0, 4, 0, 1) })
  vi.stubEnv('APP_AUTH_SECRET', 'unit-test-secret')
  vi.stubEnv('APP_AUTH_LINK_SECRET', '')
  vi.stubEnv('APP_AUTH_EMAIL', '')
  vi.stubEnv('ALLOWED_EMAILS', `${ANA}, ${BEN}`)
  vi.stubEnv('RESEND_API_KEY', 'not-a-key')
  vi.stubEnv('APP_BASE_URL', 'https://meals.example.test')
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {})
  db.reset()
  afterResponse.length = 0
  cookieJar.value = undefined
  mailer.sendSignInEmail.mockReset().mockResolvedValue(undefined)
  compare.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('asking for an email', () => {
  it('sends one with a link and an eight-digit code', async () => {
    const mail = await requestMail(ANA, { from: '/universal' })
    expect(mail).toMatchObject({ to: ANA, code: expect.stringMatching(/^\d{8}$/) })
    expect(mail.url).toMatch(/^https:\/\/meals\.example\.test\/auth\/verify\?token=/)
    expect(verifyMagicLinkToken(mail.token)).toMatchObject({ email: ANA, from: '/universal' })
  })

  it('answers the same, after the same work, whether or not the address is allowed', async () => {
    const answers = []
    for (const email of [ANA, STRANGER]) {
      db.reset()
      const response = await call(requestLink, { email })
      answers.push({
        status: response.status,
        headers: [...response.headers],
        body: await response.json(),
        rows: [db.rows('signInChallenge').length, db.rows('signInLimit').length],
        // The email goes out after the answer, so its duration doesn't show.
        sentBeforeAnswer: mailer.sendSignInEmail.mock.calls.length,
        laterTasks: afterResponse.length,
      })
      afterResponse.length = 0
    }
    expect(answers[0]).toEqual(answers[1])
    expect(answers[0]).toMatchObject({ status: 200, body: { success: true }, rows: [1, 3], sentBeforeAnswer: 0, laterTasks: 1 })
  })

  it('sends nothing to an address that is not allowed', async () => {
    await call(requestLink, { email: STRANGER })
    await runAfterResponse()
    expect(mailer.sendSignInEmail).not.toHaveBeenCalled()
  })

  it('answers the same when the mail service fails, and logs it', async () => {
    mailer.sendSignInEmail.mockRejectedValue(new Error('Resend: down'))
    expect(await (await call(requestLink, { email: ANA })).json()).toEqual({ success: true })
    await runAfterResponse()
    expect(console.error).toHaveBeenCalledWith(expect.any(String), 'Resend: down')
  })

  it('stores neither the code nor the address, only keyed hashes', async () => {
    const { code } = await requestMail(ANA)
    const [row] = db.rows('signInChallenge')
    const stored = JSON.stringify([db.rows('signInChallenge'), db.rows('signInLimit')])
    expect(stored).not.toContain(ANA)
    expect(Object.values(row)).not.toContain(code)
    for (const plain of [code, `${row.id}:${code}`]) {
      expect(stored).not.toContain(createHash('sha256').update(plain).digest('hex'))
    }
    vi.stubEnv('APP_AUTH_SECRET', 'another-secret')
    await expectRefused(await enterCode(ANA, code))
  })

  it('limits the emails per address and IP, for allowed and other addresses alike', async () => {
    const [{ max }] = LIMITS.request.emailAndIp
    for (const email of [ANA, STRANGER]) {
      for (let i = 0; i < max; i++) expect((await call(requestLink, { email })).status).toBe(200)
      expect((await call(requestLink, { email: email.toUpperCase() })).status).toBe(429)
      expect((await call(requestLink, { email }, OTHER_IP)).status).toBe(200)
    }
    vi.advanceTimersByTime(HOUR)
    expect((await call(requestLink, { email: ANA })).status).toBe(200)
  })

  it('limits the emails per address over all IPs, so that a made-up IP in a header gains nothing', async () => {
    const [{ max }] = LIMITS.request.email
    for (const email of [ANA, STRANGER]) {
      for (let i = 0; i < max; i++) expect((await call(requestLink, { email }, `198.51.100.${i}`)).status).toBe(200)
      expect((await call(requestLink, { email }, OTHER_IP)).status).toBe(429)
    }
    await runAfterResponse()
    expect(mailer.sendSignInEmail).toHaveBeenCalledTimes(max)
  })

  it.each([undefined, '', 'unknown', '127.0.0.1', '10.1.2.3'])('limits only per address when the IP is "%s"', async ip => {
    const [{ max }] = LIMITS.request.email
    const headers = ip === undefined ? undefined : { 'x-real-ip': ip }
    const send = async (email: string) => (await requestLink.POST(new NextRequest('http://localhost', {
      method: 'POST', body: JSON.stringify({ email }), headers,
    }))).status
    for (let i = 0; i < max; i++) expect(await send(ANA)).toBe(200)
    expect(await send(ANA)).toBe(429)
    expect(await send(BEN)).toBe(200)
  })

  it('limits the requests per IP, without counting refused ones against the address', async () => {
    const [{ max }] = LIMITS.request.ip
    for (let i = 0; i < max; i++) expect((await call(requestLink, { email: `${i}@example.test` })).status).toBe(200)
    for (let i = 0; i < 10; i++) expect((await call(requestLink, { email: ANA })).status).toBe(429)
    expect((await call(requestLink, { email: ANA }, '203.0.113.2')).status).toBe(200)
  })

  it('takes the IP from the proxy, not from what a client adds', async () => {
    const [{ max }] = LIMITS.request.ip
    const send = (i: number) => requestLink.POST(new NextRequest('http://localhost', {
      method: 'POST', body: JSON.stringify({ email: `${i}@example.test` }),
      headers: { 'x-forwarded-for': `10.0.0.${i}, 203.0.113.9` },
    }))
    for (let i = 0; i < max; i++) expect((await send(i)).status).toBe(200)
    expect((await send(max)).status).toBe(429)
  })

  it('fails closed, for every address, without an allowlist', async () => {
    vi.stubEnv('ALLOWED_EMAILS', '')
    for (const email of [ANA, STRANGER]) expect((await call(requestLink, { email })).status).toBe(500)
    expect(db.rows('signInChallenge')).toEqual([])
  })

  it('removes rows that are no longer needed', async () => {
    await requestMail(ANA)
    vi.advanceTimersByTime(25 * HOUR)
    await requestMail(BEN)
    expect(db.rows('signInChallenge')).toHaveLength(1)
    expect(db.rows('signInLimit')).toHaveLength(3)
  })
})

describe('the code', () => {
  it('signs in once', async () => {
    const { code } = await requestMail(ANA)
    await expectSignedIn(await enterCode(ANA, code), ANA)
    await expectRefused(await enterCode(ANA, code))
  })

  it('works with the address in other letter case', async () => {
    const { code } = await requestMail(ANA)
    await expectSignedIn(await enterCode('Ana@Example.test', code), ANA)
  })

  it('is compared in constant time', async () => {
    const { code } = await requestMail(ANA)
    await enterCode(ANA, wrong(code))
    expect(compare).toHaveBeenCalledTimes(1)
  })

  it('turns off the link when used', async () => {
    const mail = await requestMail(ANA)
    await expectSignedIn(await enterCode(ANA, mail.code), ANA)
    await expectRefused(await openLink(mail))
  })

  it('expires after 10 minutes, while the link still works', async () => {
    const mail = await requestMail(ANA)
    vi.advanceTimersByTime(10 * MINUTE)
    await expectRefused(await enterCode(ANA, mail.code))
    await expectSignedIn(await openLink(mail), ANA)
  })

  it('works until just before it expires', async () => {
    const { code } = await requestMail(ANA)
    vi.advanceTimersByTime(10 * MINUTE - 1)
    await expectSignedIn(await enterCode(ANA, code), ANA)
  })

  it('is void after too many wrong tries, while the link still works', async () => {
    const mail = await requestMail(ANA)
    for (let i = 1; i <= MAX_ATTEMPTS_PER_CODE; i++) {
      await expectRefused(await enterCode(ANA, wrong(mail.code, i), `198.51.100.${i}`))
    }
    compare.mockClear()
    await expectRefused(await enterCode(ANA, mail.code))
    expect(compare).not.toHaveBeenCalled()
    await expectSignedIn(await openLink(mail), ANA)
  })

  it('still works on the last try', async () => {
    const { code } = await requestMail(ANA)
    for (let i = 1; i < MAX_ATTEMPTS_PER_CODE; i++) await enterCode(ANA, wrong(code, i), `198.51.100.${i}`)
    await expectSignedIn(await enterCode(ANA, code), ANA)
  })

  it('still works after a newer one was sent, as someone else may have asked for that', async () => {
    const [first, second] = [await requestMail(ANA), await requestMail(ANA)]
    await expectSignedIn(await enterCode(ANA, first.code), ANA)
    await expectRefused(await enterCode(ANA, first.code))
    await expectSignedIn(await enterCode(ANA, second.code), ANA)
  })

  it('is tried against only so many of the newest ones', async () => {
    const mails = []
    for (let i = 0; i <= MAX_LIVE_CODES; i++) {
      // In two hours, because of the hourly limit of emails.
      if (i === 0) vi.setSystemTime(Date.UTC(2027, 0, 4, 0, 59))
      if (i === LIMITS.request.email[0].max) vi.setSystemTime(Date.UTC(2027, 0, 4, 1, 1))
      mails.push(await requestMail(ANA, { ip: `198.51.100.${i}` }))
    }
    compare.mockClear()
    await expectRefused(await enterCode(ANA, mails[0].code))
    expect(compare).toHaveBeenCalledTimes(MAX_LIVE_CODES)
    await expectSignedIn(await enterCode(ANA, mails[1].code), ANA)
  })

  it('works only for the address it was sent to', async () => {
    const { code } = await requestMail(ANA)
    const other = await requestMail(BEN)
    if (code !== other.code) await expectRefused(await enterCode(BEN, code))
    await expectSignedIn(await enterCode(ANA, code), ANA)
  })

  it('has an hourly and a daily limit of tries per address and IP', async () => {
    const [hour, day] = LIMITS.attempt.emailAndIp
    for (let i = 0; i < hour.max; i++) expect((await enterCode(ANA, NO_CODE)).status).toBe(401)
    const fresh = await requestMail(ANA)
    await expectRefused(await enterCode(ANA, fresh.code), 429)
    // The link is the way in while codes are blocked.
    await expectSignedIn(await openLink(fresh), ANA)

    vi.advanceTimersByTime(HOUR)
    // One of the day's tries was the refused one above.
    for (let i = hour.max + 1; i < day.max; i++) expect((await enterCode(ANA, NO_CODE)).status).toBe(401)
    vi.advanceTimersByTime(HOUR)
    await expectRefused(await enterCode(ANA, (await requestMail(ANA)).code), 429)
    vi.advanceTimersByTime(24 * HOUR)
    await expectSignedIn(await enterCode(ANA, (await requestMail(ANA)).code), ANA)
  })

  it('has a daily limit of tries per address over all IPs, so that a made-up IP in a header gains nothing', async () => {
    const [{ max }] = LIMITS.attempt.email
    for (const email of [ANA, STRANGER]) {
      for (let i = 0; i < max; i++) expect((await enterCode(email, NO_CODE, `198.51.100.${i}`)).status).toBe(401)
      expect((await enterCode(email, NO_CODE, OTHER_IP)).status).toBe(429)
    }
  })

  it('can hardly be guessed in a whole year of trying', () => {
    const triesPerYear = 366 * LIMITS.attempt.email[0].max
    expect((triesPerYear * MAX_LIVE_CODES) / 10 ** CODE_DIGITS).toBeLessThan(0.005)
  })

  it('cannot be blocked for its owner by someone on another IP', async () => {
    // Around midnight, when the hourly and the daily limits start again.
    vi.setSystemTime(Date.UTC(2027, 0, 4, 23, 56))
    const before = await requestMail(ANA, { ip: OTHER_IP })
    const attack = async () => {
      for (let i = 0; i < 40; i++) await call(requestLink, { email: ANA })
      for (let i = 0; i < 40; i++) await enterCode(ANA, NO_CODE)
      expect((await call(requestLink, { email: ANA })).status).toBe(429)
      expect((await enterCode(ANA, NO_CODE)).status).toBe(429)
    }
    await attack()
    vi.setSystemTime(Date.UTC(2027, 0, 5, 0, 5))
    await attack()
    await runAfterResponse()

    await expectSignedIn(await enterCode(ANA, before.code, OTHER_IP), ANA)
    const after = await requestMail(ANA, { ip: OTHER_IP })
    await expectSignedIn(await enterCode(ANA, after.code, OTHER_IP), ANA)
  })

  it('has a limit of tries per IP, which protects the address from being blocked', async () => {
    const [{ max }] = LIMITS.attempt.ip
    for (let i = 0; i < max; i++) expect((await enterCode(`${i}@example.test`, NO_CODE)).status).toBe(401)
    for (let i = 0; i < 100; i++) expect((await enterCode(ANA, NO_CODE)).status).toBe(429)
    await expectSignedIn(await enterCode(ANA, (await requestMail(ANA)).code, OTHER_IP), ANA)
  })

  it('refuses with the same answer whatever the reason', async () => {
    const answers: unknown[] = []
    const record = async (response: Response) =>
      answers.push([response.status, [...response.headers], await response.json()])

    await record(await enterCode('nobody@example.test', NO_CODE))
    await call(requestLink, { email: STRANGER })
    await record(await enterCode(STRANGER, NO_CODE))
    const mail = await requestMail(ANA)
    await record(await enterCode(ANA, wrong(mail.code)))
    vi.advanceTimersByTime(11 * MINUTE)
    await record(await enterCode(ANA, mail.code))
    const used = await requestMail(ANA)
    await enterCode(ANA, used.code)
    await record(await enterCode(ANA, used.code))
    const removed = await requestMail(BEN)
    vi.stubEnv('ALLOWED_EMAILS', ANA)
    await record(await enterCode(BEN, removed.code))

    expect(answers).toHaveLength(6)
    for (const answer of answers) expect(answer).toEqual(answers[0])
  })

  it.each(['1234567', '123456789', 'abcdefgh', '1234 678', ''])('refuses "%s" without counting a try', async code => {
    expect((await enterCode(ANA, code)).status).toBe(400)
    expect(db.rows('signInLimit')).toEqual([])
  })
})

describe('the link', () => {
  it('signs in once, and turns off the code', async () => {
    const mail = await requestMail(ANA)
    await expectSignedIn(await openLink(mail), ANA)
    await expectRefused(await openLink(mail))
    await expectRefused(await enterCode(ANA, mail.code))
  })

  it('expires after 30 minutes', async () => {
    const [early, late] = [await requestMail(ANA), await requestMail(BEN)]
    vi.advanceTimersByTime(29 * MINUTE)
    await expectSignedIn(await openLink(early), ANA)
    vi.advanceTimersByTime(2 * MINUTE)
    await expectRefused(await openLink(late))
  })

  it('still works when a newer email was asked for', async () => {
    const first = await requestMail(ANA)
    await requestMail(ANA)
    await expectSignedIn(await openLink(first), ANA)
  })

  it('works when it was sent before there were codes', async () => {
    const token = createMagicLinkToken({ email: ANA, from: '/', exp: Math.floor(Date.now() / 1000) + 60 })
    await expectSignedIn(await openLink({ token }), ANA)
  })

  it('is refused when changed, unknown or for an address taken off the allowlist', async () => {
    const mail = await requestMail(ANA)
    const [header, , signature] = mail.token.split('.')
    const payload = Buffer.from(JSON.stringify({ email: ANA, exp: 9_999_999_999 })).toString('base64url')
    await expectRefused(await openLink({ token: `${header}.${payload}.${signature}` }))
    const unknown = createMagicLinkToken({ email: ANA, cid: 'gone', exp: Math.floor(Date.now() / 1000) + 60 })
    await expectRefused(await openLink({ token: unknown }))
    vi.stubEnv('ALLOWED_EMAILS', BEN)
    await expectRefused(await openLink(mail), 403)
  })
})

describe('where signing in leads', () => {
  it.each([
    ['/trips/new?from=a#b', '/trips/new?from=a#b'],
    ['https://evil.test/', '/'],
    ['//evil.test', '/'],
    ['/\\evil.test', '/'],
    ['/.//evil.test', '/'],
    ['javascript:alert(1)', '/'],
    [undefined, '/'],
  ])('%s leads to %s', async (from, expected) => {
    const byLink = await openLink(await requestMail(ANA, { from }))
    expect((await byLink.json()).redirectTo).toBe(expected)
    const { code } = await requestMail(ANA)
    expect((await (await call(verifyCode, { email: ANA, code, from })).json()).redirectTo).toBe(expected)
  })
})

describe('people', () => {
  const viewer = async (session: string | undefined) => {
    cookieJar.value = session
    return (await auth())?.user
  }
  const signIn = async (email: string) => sessionOf(await openLink(await requestMail(email)))

  it('get one user record each, in the shared household', async () => {
    const ana = await viewer(await signIn(ANA))
    const ben = await viewer(await signIn(BEN))
    expect(ana).toMatchObject({ householdId: DEFAULT_HOUSEHOLD_ID, email: ANA, name: 'ana' })
    expect(ben).toMatchObject({ householdId: DEFAULT_HOUSEHOLD_ID, email: BEN, name: 'ben' })
    expect(new Set([ana?.id, ben?.id, DEFAULT_USER_ID]).size).toBe(3)

    expect((await viewer(await signIn(ANA)))?.id).toBe(ana?.id)
    expect(db.rows('user').filter(user => user.id !== DEFAULT_USER_ID)).toHaveLength(2)
  })

  it('a session from before keeps working as the default user, until its owner signs in again', async () => {
    const old = await createSessionToken(ANA)
    expect(await viewer(old)).toMatchObject({ id: DEFAULT_USER_ID, householdId: DEFAULT_HOUSEHOLD_ID, email: ANA })
    const now = await viewer(await signIn(ANA))
    expect(now?.id).not.toBe(DEFAULT_USER_ID)
    expect((await viewer(old))?.id).toBe(now?.id)
  })

  describe('whose sessions the allowlist decides on, at every request', () => {
    /** What the API, a page and the code behind them make of a session. */
    async function access(session: string) {
      const visit = (path: string) =>
        middleware(new NextRequest(`http://localhost${path}`, { headers: { cookie: `${AUTH_COOKIE_NAME}=${session}` } }))
      const [api, page] = [await visit('/api/trips'), await visit('/universal')]
      return { api: api.status, page: page.headers.get('location') ?? 'shown', user: (await viewer(session))?.email ?? null }
    }
    const OPEN = { api: 200, page: 'shown', user: ANA }
    const LOGIN = 'http://localhost/auth/login'

    it('a session ends when its address is taken off, and only that one', async () => {
      const [ana, ben] = [await signIn(ANA) ?? '', await signIn(BEN) ?? '']
      expect(await access(ana)).toEqual(OPEN)
      vi.stubEnv('ALLOWED_EMAILS', BEN)
      expect(await access(ana)).toEqual({ api: 401, page: `${LOGIN}?from=%2Funiversal`, user: null })
      expect(await access(ben)).toEqual({ ...OPEN, user: BEN })
    })

    it('a session from before this feature follows the same rule, in any letter case', async () => {
      const old = await createSessionToken('Ana@Example.test')
      expect(await access(old)).toEqual({ ...OPEN, user: 'Ana@Example.test' })
      vi.stubEnv('ALLOWED_EMAILS', BEN)
      expect(await access(old)).toMatchObject({ api: 401, user: null })
    })

    it('a session that names no address is refused', async () => {
      expect(await access(await createSessionToken())).toMatchObject({ api: 401, user: null })
    })

    it('APP_AUTH_EMAIL alone decides when it is set', async () => {
      const [ana, ben] = [await createSessionToken(ANA), await createSessionToken(BEN)]
      vi.stubEnv('APP_AUTH_EMAIL', ANA)
      expect(await access(ana)).toEqual(OPEN)
      expect(await access(ben)).toMatchObject({ api: 401, user: null })
    })

    it.each(['', ' , ,'])('without a usable allowlist ("%s") nobody gets in, and the log says why', async list => {
      const session = await createSessionToken(ANA)
      vi.stubEnv('ALLOWED_EMAILS', list)
      expect(await access(session)).toEqual({ api: 500, page: `${LOGIN}?from=%2Funiversal`, user: null })
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining('ALLOWED_EMAILS'))
      // Setting it again brings the session back.
      vi.stubEnv('ALLOWED_EMAILS', ANA)
      expect(await access(session)).toEqual(OPEN)
    })
  })

  it('a refused sign-in creates no record', async () => {
    const { code } = await requestMail(ANA)
    await enterCode(ANA, wrong(code))
    expect(db.rows('user').filter(user => user.id !== DEFAULT_USER_ID)).toEqual([])
  })
})
