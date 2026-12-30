/** Settings shared by the test runner and the test app. All values are for tests only. */
import { randomBytes } from 'node:crypto'

export const APP_PORT = Number(process.env.E2E_PORT ?? 3100)
export const AI_STUB_PORT = Number(process.env.E2E_AI_PORT ?? 3190)
export const BASE_URL = `http://localhost:${APP_PORT}`
export const AI_STUB_URL = `http://127.0.0.1:${AI_STUB_PORT}`

/** `E2E_SERVER=dev` runs `next dev`; the default runs the production build. */
export const IS_DEV_SERVER = process.env.E2E_SERVER === 'dev'
/** `E2E_AI=off` runs the app without a usable AI key. */
export const IS_AI_OFF = process.env.E2E_AI === 'off'

/** The addresses that may sign in. */
export const SHOPPER = 'shopper@example.test'
export const SECOND_SHOPPER = 'second-shopper@example.test'

/** Reported by `/api/health`, to show that the running commit is passed through. */
export const TEST_COMMIT = 'e2e-test-commit'

/** Only what a process needs to run, so that no real setting of this machine reaches the app. */
function systemEnv(): Record<string, string> {
  const names = ['PATH', 'HOME', 'TMPDIR', 'USER', 'SHELL', 'LANG', 'LC_ALL']
  return Object.fromEntries(names.flatMap(name => {
    const value = process.env[name]
    return value === undefined ? [] : [[name, value]]
  }))
}

/**
 * The complete environment of the test app. Next.js fills in unset variables
 * from env files, so everything the app reads is set here, if only to ''.
 */
export function appEnv(databaseUrl: string, authSecret: string, mailUrl: string): NodeJS.ProcessEnv {
  return {
    ...systemEnv(),
    NODE_ENV: IS_DEV_SERVER ? 'development' : 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    DATABASE_URL: databaseUrl,
    APP_AUTH_SECRET: authSecret,
    APP_AUTH_LINK_SECRET: randomBytes(32).toString('hex'),
    ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    APP_AUTH_EMAIL: '',
    ALLOWED_EMAILS: `${SHOPPER},${SECOND_SHOPPER}`,
    APP_AUTH_FROM_EMAIL: '',
    APP_BASE_URL: BASE_URL,
    NEXTAUTH_URL: BASE_URL,
    // Emails go to the mail stub, which only keeps them.
    RESEND_API_KEY: 'test-key',
    RESEND_BASE_URL: mailUrl,
    AI_PROVIDER: 'openai',
    // Empty instead of unset, so that no env file can supply a real key. The stub refuses it.
    OPENAI_API_KEY: IS_AI_OFF ? '' : 'test-key',
    OPENAI_BASE_URL: `${AI_STUB_URL}/v1`,
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_BASE_URL: `${AI_STUB_URL}/anthropic`,
    LOG_LEVEL: '',
    RAILWAY_GIT_COMMIT_SHA: TEST_COMMIT,
  }
}
