// Auth: a session cookie, set by the emailed link or code, gates access. Everyone
// shares the one default household, and each person has a user record of their own.
// The middleware enforces the gate at the edge; this module is the defense-in-depth
// check inside API/RSC code.
//
// Fail-CLOSED: missing APP_AUTH_SECRET or missing allowlist = no sign-in allowed,
// and nobody stays signed in.

import { cache } from 'react'
import { cookies } from 'next/headers'
import { AUTH_ERROR_CODES, checkEmailAllowed } from '@/lib/allowlist'
import { verifySessionToken, AUTH_COOKIE_NAME } from '@/lib/session-token'
import {
  DEFAULT_HOUSEHOLD_ID, DEFAULT_USER_ID, ensureDefaultUserAndHousehold, findUserByEmail, userName,
} from '@/lib/users'

export { AUTH_ERROR_CODES, checkEmailAllowed, DEFAULT_HOUSEHOLD_ID, DEFAULT_USER_ID }
export type { AllowlistCheck, AuthErrorCode } from '@/lib/allowlist'

const SECRET_NOT_CONFIGURED_USER_MSG =
  'Sign-in is not fully configured for this deployment. The administrator must set APP_AUTH_SECRET.'

/**
 * Check whether the magic-link signing infrastructure is fully configured.
 * Returns ok when ready, or a structured error when not.
 */
export function checkAuthSecretConfigured():
  | { ok: true }
  | {
      ok: false
      code: typeof AUTH_ERROR_CODES.SECRET_NOT_CONFIGURED
      userMessage: string
      logMessage: string
    } {
  const linkSecret = process.env.APP_AUTH_LINK_SECRET
  const authSecret = process.env.APP_AUTH_SECRET
  if (linkSecret || authSecret) return { ok: true }
  return {
    ok: false,
    code: AUTH_ERROR_CODES.SECRET_NOT_CONFIGURED,
    userMessage: SECRET_NOT_CONFIGURED_USER_MSG,
    logMessage:
      'auth: SIGN-IN BLOCKED — APP_AUTH_SECRET is not set. Generate one with `openssl rand -hex 32` and set it in the deployment environment.',
  }
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

export interface Session {
  user: {
    id: string
    householdId: string
    email: string
    name: string
  }
}

async function getSessionUncached(): Promise<Session | null> {
  // Fail-CLOSED: no signing secret means no session can ever be valid.
  if (!process.env.APP_AUTH_SECRET) return null

  const store = await cookies()
  const token = store.get(AUTH_COOKIE_NAME)?.value
  const payload = await verifySessionToken(token)
  if (!payload) return null
  // Checked at every request, so that taking an address off the allowlist ends its sessions.
  if (!checkEmailAllowed(payload.sub).allowed) return null

  await ensureDefaultUserAndHousehold()

  // A session from before people had records of their own belongs to the default
  // user, as it always did, until that person signs in again.
  const user = await findUserByEmail(payload.sub)

  return {
    user: {
      id: user?.id ?? DEFAULT_USER_ID,
      householdId: DEFAULT_HOUSEHOLD_ID,
      email: payload.sub,
      name: (user && userName(user)) ?? 'Default User',
    },
  }
}

export const getSession = cache(getSessionUncached)
export const auth = getSession
