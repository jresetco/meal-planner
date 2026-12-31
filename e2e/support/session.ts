import type { BrowserContextOptions } from '@playwright/test'
import { AUTH_COOKIE_NAME, createSessionToken, SESSION_COOKIE_MAX_AGE } from '@/lib/session-token'

export type StorageState = Exclude<BrowserContextOptions['storageState'], string | undefined>

export const SIGNED_OUT: StorageState = { cookies: [], origins: [] }

/** Browser state with a valid session cookie, signed with the APP_AUTH_SECRET of this test run. */
export async function signedIn(email = 'shopper@example.test'): Promise<StorageState> {
  return {
    cookies: [{
      name: AUTH_COOKIE_NAME,
      value: await createSessionToken(email),
      domain: 'localhost',
      path: '/',
      expires: Math.floor(Date.now() / 1000) + SESSION_COOKIE_MAX_AGE,
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    }],
    origins: [],
  }
}
