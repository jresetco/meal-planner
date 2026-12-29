import { NextResponse } from 'next/server'
import { AUTH_COOKIE_NAME, createSessionToken, SESSION_COOKIE_MAX_AGE } from '@/lib/session-token'
import { normalizeEmail, signInUser } from '@/lib/users'

/** The page to go to after signing in: a path of this app, never another site. */
export function safePath(from: string | undefined): string {
  const base = 'http://app.invalid'
  if (!from?.startsWith('/') || !URL.canParse(from, base)) return '/'
  const url = new URL(from, base)
  // "/.//other.site" stays on this origin, but its path would lead away from it.
  if (url.origin !== base || url.pathname.startsWith('//')) return '/'
  return url.pathname + url.search + url.hash
}

/** Sign this person in: make sure they have a user record, and set the session cookie. */
export async function signedInResponse(email: string, from: string | undefined): Promise<NextResponse> {
  await signInUser(email)
  const response = NextResponse.json({ success: true, redirectTo: safePath(from) })
  response.cookies.set(AUTH_COOKIE_NAME, await createSessionToken(normalizeEmail(email)), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_COOKIE_MAX_AGE,
  })
  return response
}
