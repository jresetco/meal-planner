import { createHash } from 'node:crypto'
import type { Session } from '@/lib/auth'

/**
 * Stands for the signed-in person and household in the browser, which keeps
 * unsent changes per account. Doesn't give the email address away.
 */
export const accountId = ({ user }: Pick<Session, 'user'>): string =>
  createHash('sha256').update(JSON.stringify([user.householdId, user.id, user.email?.trim().toLowerCase()]))
    .digest('hex').slice(0, 32)
