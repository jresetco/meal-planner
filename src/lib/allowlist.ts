// Who may use the app. Only reads the environment, so that the middleware can use
// it at the edge as well as the API and pages.

// Distinct codes so logs and responses can disambiguate misconfiguration from
// "email not on the list". Misconfiguration must be loud in the server logs; an
// individual user being rejected is a normal event.
export const AUTH_ERROR_CODES = {
  NO_ALLOWLIST: 'AUTH_NO_ALLOWLIST',
  EMAIL_NOT_ALLOWED: 'AUTH_EMAIL_NOT_ALLOWED',
  SECRET_NOT_CONFIGURED: 'AUTH_SECRET_NOT_CONFIGURED',
} as const
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES]

const NO_ALLOWLIST_USER_MSG =
  'Sign-in is not configured for this deployment. The administrator must configure an email allowlist before anyone can sign in.'
const EMAIL_NOT_ALLOWED_USER_MSG =
  "This email isn't authorized for this app. If you believe this is an error, contact the administrator."

export type AllowlistCheck =
  | { allowed: true }
  | {
      allowed: false
      code: typeof AUTH_ERROR_CODES.NO_ALLOWLIST
      userMessage: string
      logMessage: string
    }
  | {
      allowed: false
      code: typeof AUTH_ERROR_CODES.EMAIL_NOT_ALLOWED
      userMessage: string
      logMessage: string
    }

/**
 * Check whether an email is allowed to sign in, and to stay signed in.
 *
 * Fail-CLOSED: when neither APP_AUTH_EMAIL nor ALLOWED_EMAILS is set, nobody is
 * allowed. Allowing everyone instead would open the app to anyone whenever the
 * setting is forgotten.
 *
 * APP_AUTH_EMAIL takes precedence over ALLOWED_EMAILS when both are set, to
 * match the convention used in other apps the user runs.
 */
export function checkEmailAllowed(email: string): AllowlistCheck {
  const normalized = email.trim().toLowerCase()
  const single = process.env.APP_AUTH_EMAIL?.trim()
  const multiRaw = process.env.ALLOWED_EMAILS?.trim()

  if (!single && !multiRaw) {
    return {
      allowed: false,
      code: AUTH_ERROR_CODES.NO_ALLOWLIST,
      userMessage: NO_ALLOWLIST_USER_MSG,
      logMessage:
        'auth: SIGN-IN BLOCKED — no allowlist configured. Set APP_AUTH_EMAIL (single email) or ALLOWED_EMAILS (comma-separated) on this deployment to enable sign-in.',
    }
  }

  if (single) {
    if (normalized === single.toLowerCase()) {
      return { allowed: true }
    }
    return {
      allowed: false,
      code: AUTH_ERROR_CODES.EMAIL_NOT_ALLOWED,
      userMessage: EMAIL_NOT_ALLOWED_USER_MSG,
      logMessage: `auth: sign-in rejected — ${normalized} does not match APP_AUTH_EMAIL allowlist`,
    }
  }

  const list = (multiRaw ?? '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)

  if (list.length === 0) {
    return {
      allowed: false,
      code: AUTH_ERROR_CODES.NO_ALLOWLIST,
      userMessage: NO_ALLOWLIST_USER_MSG,
      logMessage:
        'auth: SIGN-IN BLOCKED — ALLOWED_EMAILS is set but empty after trimming. Configure it with at least one comma-separated email.',
    }
  }

  if (list.includes(normalized)) {
    return { allowed: true }
  }

  return {
    allowed: false,
    code: AUTH_ERROR_CODES.EMAIL_NOT_ALLOWED,
    userMessage: EMAIL_NOT_ALLOWED_USER_MSG,
    logMessage: `auth: sign-in rejected — ${normalized} not in ALLOWED_EMAILS (${list.length} entries)`,
  }
}
