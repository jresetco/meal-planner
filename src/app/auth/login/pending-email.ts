import { CODE_MINUTES } from '@/lib/sign-in/rules'

/**
 * Remembers on this device where a code was sent, for as long as the code works,
 * so that the code field is still there when a phone reloads the app.
 */
const KEY = 'sign-in-email'
const KEEP_MS = CODE_MINUTES * 60 * 1000

export function savePendingEmail(email: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ email, until: Date.now() + KEEP_MS }))
  } catch {
    // Storage is off or full: only a reload loses the address.
  }
}

export function clearPendingEmail(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Nothing was stored.
  }
}

/** The address, or '' when no code is on its way. */
export function readPendingEmail(): string {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { email?: unknown; until?: unknown } | null
    return typeof saved?.email === 'string' && Number(saved.until) > Date.now() ? saved.email : ''
  } catch {
    return ''
  }
}
