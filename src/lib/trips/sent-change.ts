/** What the item routes accept about a change that may be sent more than once, or late. */
import { StockCheckState, StoreSection } from '@prisma/client'
import { z } from 'zod'
import type { SentChange } from './service/items'

export const SentChangeSchema = z.object({
  id: z.string().regex(/^[\w-]{8,64}$/),
  ageMs: z.number().int().nonnegative().max(365 * 24 * 60 * 60 * 1000).optional(),
  device: z.string().regex(/^[\w-]{8,64}$/).optional(),
  isLate: z.boolean().optional(),
  seen: z.object({
    name: z.string(),
    quantity: z.number().nullable(),
    unit: z.string().nullable(),
    section: z.nativeEnum(StoreSection),
    stockCheck: z.nativeEnum(StockCheckState),
  }).partial().optional(),
  /** Who made it, as `accountId` gives it. */
  account: z.string().max(100).optional(),
})

/**
 * The change for the service, or null when someone else is signed in now: a
 * change that waited on a phone must not be saved in another person's name.
 */
export function readSentChange(
  sent: z.infer<typeof SentChangeSchema> | undefined,
  account: string
): SentChange | undefined | null {
  if (!sent) return undefined
  const { account: madeBy, ...change } = sent
  return madeBy !== undefined && madeBy !== account ? null : change
}
