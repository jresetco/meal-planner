import { createHmac } from 'node:crypto'
import { getSigningSecret } from '@/lib/magic-link'

/**
 * A hash that can't be recomputed without the server's secret. A plain hash of
 * so few digits could be reversed by trying them all.
 */
export const keyedHash = (purpose: 'email' | 'code' | 'limit', value: string): string =>
  createHmac('sha256', getSigningSecret()).update(`sign-in:${purpose}:${value}`).digest('hex')
