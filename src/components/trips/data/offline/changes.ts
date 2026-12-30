/** Changes to list items that the server hasn't answered yet, as plain data. Pure functions. */
import type { SeenItem } from '@/lib/trips/service'
import { formatAmount } from '../../amounts'
import { sectionLabel } from '../../trip-view'
import type { ApiFailure } from '../request'
import { changeItem, draftItem, withItems } from '../trip-changes'
import type { ItemChange, NewItem, Trip, TripItem } from '../types'

export interface QueuedChange {
  /** Sent along, so that the server recognizes a change it already has. */
  id: string
  tripId: string
  /** An added item gets the id of its change, here and on the server. */
  itemId: string
  /** For messages. */
  itemName: string
  /** By this device's clock, and later than every earlier change's: it is also the order. */
  madeAt: number
  action:
    | { kind: 'add'; input: NewItem }
    /** `seen`: what the changed fields showed. Left out for an item the server hasn't stored. */
    | { kind: 'change'; input: ItemChange; seen?: SeenItem }
  /** Why it was not saved. It then stays until the user has read that. */
  refused?: { reason: ApiFailure['reason']; text: string }
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** Looks like the ids of the server. Unlike `crypto.randomUUID`, this also works on a page without https. */
export const newId = (): string =>
  `c${[...crypto.getRandomValues(new Uint8Array(24))].map(byte => LETTERS[byte % LETTERS.length]).join('')}`

const SEEN_FIELDS = ['name', 'quantity', 'unit', 'section', 'stockCheck'] as const

/** What the item shows in the fields a change is about to replace. */
export function seenBefore(item: TripItem, input: ItemChange): SeenItem | undefined {
  const fields = SEEN_FIELDS.filter(field => input[field] !== undefined)
  return fields.length > 0 ? Object.fromEntries(fields.map(field => [field, item[field]])) : undefined
}

/** The trip as it looks with the unsent changes, in the order they were made. */
export const withQueued = (trip: Trip, changes: QueuedChange[]): Trip =>
  changes.filter(change => change.tripId === trip.id && !change.refused).reduce((current, { itemId, action }) =>
    withItems(current, items => {
      if (action.kind === 'change') return items.map(item => (item.id === itemId ? changeItem(item, action.input) : item))
      // It is there already when the server has saved it, but its answer got lost.
      return items.some(item => item.id === itemId) ? items : [...items, draftItem(itemId, action.input)]
    }), trip)

/** The trip with an item as the server stored it. */
export const withStored = (trip: Trip, stored: TripItem): Trip =>
  withItems(trip, items => (items.some(item => item.id === stored.id)
    ? items.map(item => (item.id === stored.id ? stored : item))
    : [...items, stored]))

const REFUSALS: Partial<Record<ApiFailure['reason'], string>> = {
  not_found: 'It is no longer on the list.',
  wrong_status: 'The trip was finished on another device.',
  changed_elsewhere: 'It was changed on another device meanwhile. That change was kept.',
  server: 'The server could not save it.',
}

/** Why a change was not saved, as a sentence. */
export const explainRefusal = ({ reason, message }: ApiFailure): string =>
  REFUSALS[reason] ?? `${message.replace(/\.$/, '')}.`

/** What was done, for the list of changes that were not saved. */
export function describeChange({ action }: QueuedChange): string {
  const { input } = action
  const amount = formatAmount(input.quantity ?? null, input.unit ?? null)
  if (action.kind === 'add') return amount ? `added (${amount})` : 'added'
  const { name, quantity, isChecked, stockCheck, isHidden, section, keepUntilBought } = action.input
  const parts = [
    name !== undefined && `renamed to "${name}"`,
    quantity !== undefined && (amount ? `amount changed to ${amount}` : 'amount removed'),
    isChecked !== undefined && (isChecked ? 'checked off' : 'unchecked'),
    stockCheck !== undefined && (stockCheck === 'HAVE' ? 'marked as at home' : 'marked as needed'),
    isHidden !== undefined && (isHidden ? 'hidden' : 'shown again'),
    section !== undefined && `moved to ${sectionLabel(section)}`,
    keepUntilBought && 'kept until bought',
  ].filter(part => typeof part === 'string')
  return parts.join(', ') || 'changed'
}
