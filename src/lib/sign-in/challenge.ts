/**
 * The link and the code of a sign-in email. Both stand for one row in the
 * database, and using either one marks it as used. Every step that may happen
 * only once is a single conditional UPDATE, so it holds with several server
 * processes and with requests that arrive at the same moment.
 */
import { randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import prisma from '@/lib/db'
import { normalizeEmail } from '@/lib/users'
import { keyedHash } from './keyed-hash'
import { MAX_ATTEMPTS_PER_CODE, MAX_LIVE_CODES } from './limits'
import { CODE_DIGITS, CODE_MINUTES } from './rules'

const KEEP_MS = 24 * 60 * 60 * 1000

const emailKeyFor = (email: string) => keyedHash('email', normalizeEmail(email))
// With the id, so that a hash fits only its own row.
const codeHashFor = (id: string, code: string) => keyedHash('code', `${id}:${code}`)

/** Start a sign-in. The code exists only in the return value. */
export async function createChallenge(email: string): Promise<{ id: string; code: string }> {
  const id = randomUUID()
  const code = String(randomInt(10 ** CODE_DIGITS)).padStart(CODE_DIGITS, '0')
  await prisma.signInChallenge.create({
    data: {
      id,
      emailKey: emailKeyFor(email),
      codeHash: codeHashFor(id, code),
      codeExpiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
    },
  })
  return { id, code }
}

/** Use up a link and its code. False when either was used before. The link's expiry is in its signed token. */
export async function claimChallenge(id: string): Promise<boolean> {
  const { count } = await prisma.signInChallenge.updateMany({
    where: { id, usedAt: null },
    data: { usedAt: new Date() },
  })
  return count === 1
}

/** Count a try against a code. False when the code is used, expired or void. */
async function countTry(id: string): Promise<boolean> {
  const { count } = await prisma.signInChallenge.updateMany({
    where: { id, usedAt: null, codeExpiresAt: { gt: new Date() }, codeAttempts: { lt: MAX_ATTEMPTS_PER_CODE } },
    data: { codeAttempts: { increment: 1 } },
  })
  return count === 1
}

function isSameHash(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a, 'hex'), Buffer.from(b, 'hex')]
  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * Check a code against those that were made for this address and still work,
 * and use up the one it fits. Not only the newest: anyone can have a new one
 * sent, and that must not turn off the code its owner is typing. A refusal comes
 * without its reason, which could tell a stranger something about the address.
 */
export async function redeemCode(email: string, code: string): Promise<boolean> {
  const live = await prisma.signInChallenge.findMany({
    where: { emailKey: emailKeyFor(email), usedAt: null, codeExpiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    take: MAX_LIVE_CODES,
  })
  let match: string | null = null
  for (const { id, codeHash } of live) {
    // Counted before the code is compared, so that tries sent all at once can't exceed the limit.
    if (await countTry(id) && isSameHash(codeHash, codeHashFor(id, code))) match = id
  }
  return match !== null && claimChallenge(match)
}

/** Remove rows that no link, code or limit needs any more. */
export async function removeOldSignInRows(): Promise<void> {
  await prisma.signInChallenge.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_MS) } } })
  await prisma.signInLimit.deleteMany({ where: { expiresAt: { lt: new Date() } } })
}
