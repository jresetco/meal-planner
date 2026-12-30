// Signing in on a real Postgres: what must hold when requests arrive at the same
// moment, on several database connections, as from several server processes.
import { randomBytes } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { connect } from '../../../e2e/support/database'
import { claimChallenge, createChallenge, redeemCode, removeOldSignInRows } from './challenge'
import { isWithinLimits, LIMITS, MAX_ATTEMPTS_PER_CODE, MAX_LIVE_CODES } from './limits'
import { CODE_DIGITS } from './rules'
import { DEFAULT_HOUSEHOLD_ID, DEFAULT_USER_ID, ensureDefaultUserAndHousehold, signInUser } from '../users'

const db = connect(process.env.DATABASE_URL)

beforeAll(async () => {
  vi.stubEnv('APP_AUTH_SECRET', randomBytes(32).toString('hex'))
  await ensureDefaultUserAndHousehold()
})
afterAll(() => db.$disconnect())

let count = 0
const newEmail = () => `person-${++count}@example.test`
const newIp = () => `203.0.${Math.floor(++count / 256)}.${count % 256}`
const requestFrom = (ip: string) => new NextRequest('http://localhost', { headers: { 'x-real-ip': ip } })
const times = <T>(n: number, run: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => run(i)))
const successes = (results: boolean[]) => results.filter(Boolean).length
const wrong = (code: string) => String((Number(code) + 1) % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, '0')

it('a code sent many times at once signs in once', async () => {
  const email = newEmail()
  const { code } = await createChallenge(email)
  expect(successes(await times(MAX_ATTEMPTS_PER_CODE, () => redeemCode(email, code)))).toBe(1)
})

it('a link and its code used at once sign in once', async () => {
  for (let round = 0; round < 10; round++) {
    const email = newEmail()
    const { id, code } = await createChallenge(email)
    expect(successes(await Promise.all([claimChallenge(id), redeemCode(email, code), claimChallenge(id)]))).toBe(1)
  }
})

it('wrong codes sent at once count one by one, up to the limit', async () => {
  const email = newEmail()
  const { id, code } = await createChallenge(email)
  expect(successes(await times(2 * MAX_ATTEMPTS_PER_CODE, () => redeemCode(email, wrong(code))))).toBe(0)
  expect(await db.signInChallenge.findUnique({ where: { id } }))
    .toMatchObject({ codeAttempts: MAX_ATTEMPTS_PER_CODE, usedAt: null })
  expect(await redeemCode(email, code)).toBe(false)
  expect(await claimChallenge(id)).toBe(true)
})

it('an expired code is refused', async () => {
  const email = newEmail()
  const { id, code } = await createChallenge(email)
  await db.signInChallenge.update({ where: { id }, data: { codeExpiresAt: new Date(Date.now() - 1) } })
  expect(await redeemCode(email, code)).toBe(false)
})

it('each of the newest codes of an address works once, and no older one', async () => {
  const email = newEmail()
  const challenges = await times(MAX_LIVE_CODES + 1, () => createChallenge(email))
  const [oldest, second] = challenges
  // Set apart, because they were all made at once.
  for (const [i, { id }] of challenges.entries()) {
    await db.signInChallenge.update({ where: { id }, data: { createdAt: new Date(Date.now() - 60_000 + i * 1_000) } })
  }
  expect(await redeemCode(email, oldest.code)).toBe(false)
  expect(successes(await times(5, () => redeemCode(email, second.code)))).toBe(1)
})

it('limits hold for requests that arrive at once', async () => {
  const { ip: [byIp], emailAndIp: [byBoth], email: [byEmail] } = LIMITS.request
  const request = async (n: number, ip: () => string, email: () => string) =>
    successes(await times(n, () => isWithinLimits('request', requestFrom(ip()), email())))
  const [ip, email] = [newIp(), newEmail()]
  expect(await request(30, () => ip, newEmail)).toBe(byIp.max)

  const attacker = newIp()
  expect(await request(15, () => attacker, () => email)).toBe(byBoth.max)
  // What one IP was refused doesn't use up what is left for the others.
  expect(await request(40, newIp, () => email)).toBe(byEmail.max - byBoth.max)
})

it('several first sign-ins at once make one user record, and leave the default user alone', async () => {
  const before = await db.user.findUnique({ where: { id: DEFAULT_USER_ID } })
  const email = newEmail()
  const users = await times(10, i => signInUser(i % 2 ? email : email.toUpperCase()))
  expect(new Set(users.map(user => user.id)).size).toBe(1)
  expect(await db.user.findMany({ where: { email } })).toMatchObject([{ householdId: DEFAULT_HOUSEHOLD_ID }])
  expect(await db.user.findUnique({ where: { id: DEFAULT_USER_ID } })).toEqual(before)
})

it('cleaning up keeps what is still in use', async () => {
  const email = newEmail()
  const [old, current] = [await createChallenge(email), await createChallenge(email)]
  await db.signInChallenge.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } })
  await db.signInLimit.create({ data: { key: 'ended', expiresAt: new Date(Date.now() - 1) } })
  await isWithinLimits('attempt', requestFrom(newIp()), email)
  const running = await db.signInLimit.count({ where: { expiresAt: { gt: new Date() } } })

  await removeOldSignInRows()
  expect(await db.signInChallenge.findUnique({ where: { id: old.id } })).toBeNull()
  expect(await db.signInChallenge.findUnique({ where: { id: current.id } })).not.toBeNull()
  expect(await db.signInLimit.count()).toBe(running)
})
