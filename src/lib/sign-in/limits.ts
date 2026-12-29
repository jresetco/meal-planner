/**
 * Limits on asking for sign-in emails and on trying codes, counted in the
 * database for all server processes together. Every address counts alike,
 * allowed or not, so reaching a limit says nothing about the address.
 */
import type { NextRequest } from 'next/server'
import prisma from '@/lib/db'
import { normalizeEmail } from '@/lib/users'
import { clientIp } from './client-ip'
import { keyedHash } from './keyed-hash'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

interface Limit { max: number; windowMs: number }

/**
 * `email` is the total for an address over all IPs. It is what keeps codes safe,
 * because an IP can be changed or, behind some proxies, made up. The limits per
 * IP are lower, so that one IP can't use up the total and lock the owner out.
 *
 * The chance of guessing a code: 60 tries a day, each against at most
 * `MAX_LIVE_CODES` = 20 codes out of 10^8, are 366 * 60 * 20 / 10^8 = 0.44% for
 * one address in a whole year of trying, from any number of IPs.
 */
export const LIMITS = {
  request: {
    ip: [{ max: 20, windowMs: HOUR_MS }],
    emailAndIp: [{ max: 5, windowMs: HOUR_MS }],
    email: [{ max: 20, windowMs: HOUR_MS }],
  },
  attempt: {
    ip: [{ max: 20, windowMs: HOUR_MS }],
    emailAndIp: [{ max: 10, windowMs: HOUR_MS }, { max: 20, windowMs: DAY_MS }],
    email: [{ max: 60, windowMs: DAY_MS }],
  },
} satisfies Record<string, Record<'ip' | 'emailAndIp' | 'email', Limit[]>>

/**
 * How many of an address's newest codes a try is compared with. While a code
 * works, one IP can have at most 10 newer ones sent (5 in each of two hours), so
 * it can't push the owner's code out.
 */
export const MAX_LIVE_CODES = 20

/** A code is void after this many wrong tries. While it works, one IP has at most 20 (10 in each of two hours). */
export const MAX_ATTEMPTS_PER_CODE = 25

/** Count one more use of `value` and tell whether it is still within every limit. */
async function countUse(name: string, value: string, limits: Limit[]): Promise<boolean> {
  const results = await Promise.all(limits.map(async ({ max, windowMs }) => {
    // Windows start at fixed times: around a boundary, up to twice `max` can pass.
    const window = Math.floor(Date.now() / windowMs)
    const key = keyedHash('limit', [name, windowMs, window, value].join(':'))
    const { count } = await prisma.signInLimit.upsert({
      where: { key },
      create: { key, count: 1, expiresAt: new Date((window + 1) * windowMs) },
      update: { count: { increment: 1 } },
    })
    return count <= max
  }))
  return results.every(Boolean)
}

/**
 * Whether this request may go on. One refused for its IP doesn't count against
 * the address. Without a known IP, only the total for the address applies.
 */
export async function isWithinLimits(kind: keyof typeof LIMITS, request: NextRequest, email: string): Promise<boolean> {
  const limits = LIMITS[kind]
  const address = normalizeEmail(email)
  const ip = clientIp(request.headers)
  if (ip !== null) {
    if (!(await countUse(`${kind}:ip`, ip, limits.ip))) return false
    if (!(await countUse(`${kind}:emailAndIp`, `${ip} ${address}`, limits.emailAndIp))) return false
  }
  return countUse(`${kind}:email`, address, limits.email)
}
