/** How the trip list is laid out. Pure functions. */
import { OTHER_STORE_SECTIONS, sortItems } from '@/lib/trips/section-order'
import type { Staple, StoreSection, Trip, TripItem } from '../data/types'
import { listItems } from '../trip-view'

/** `key` stays the same when an added item gets its stored id. */
export interface Row {
  key: string
  item: TripItem
}

export interface SectionRows {
  section: StoreSection
  rows: Row[]
  /** Not checked off yet. */
  left: number
  isOtherStore: boolean
}

/**
 * The rows to buy, by section. The held rows, whose editor or menu is open,
 * stay as they were when it was opened, even if a refresh changes, moves or
 * removes their items.
 */
export function listSections(trip: Trip, rowId: (itemId: string) => string, held: Row[] = []): SectionRows[] {
  const items = listItems(trip).filter(item => !held.some(row => row.key === rowId(item.id)))
  const sorted = held.length > 0 ? sortItems([...items, ...held.map(row => row.item)], trip.sectionOrder) : items
  return trip.sectionOrder.flatMap(section => {
    const rows = sorted.filter(item => item.section === section).map(item => ({ key: rowId(item.id), item }))
    if (rows.length === 0) return []
    const left = rows.filter(row => !row.item.isChecked).length
    return [{ section, rows, left, isOtherStore: OTHER_STORE_SECTIONS.includes(section) }]
  })
}

const ORIGINS = { MANUAL: 'Manual', RECURRING: 'Recurring', UNIVERSAL: 'Universal' }

/** Why an item is on the list: its recipes, or where else it came from. */
export const itemSource = (item: TripItem): string =>
  item.origin === 'RECIPE' ? item.mealNames.join(', ') : ORIGINS[item.origin]

/** Who checked an item off, when it was someone other than the person looking. */
export function checkedByOther(trip: Pick<Trip, 'shoppers'>, item: TripItem, viewerId: string): string | null {
  if (!item.isChecked || item.checkedByUserId === viewerId) return null
  return trip.shoppers.find(shopper => shopper.id === item.checkedByUserId)?.name ?? null
}

/** The key to go to when a row leaves the list: the one after it, else the one before. */
export function neighborKey(keys: string[], key: string): string | null {
  const index = keys.indexOf(key)
  return keys[index + 1] ?? keys[index - 1] ?? null
}

/** Which staple "Always hide" added or switched, with its earlier mode (null = it wasn't a staple). */
export function findNewStaple(before: Staple[], after: Staple[]): { name: string; earlier: Staple['mode'] | null } | null {
  const modes = new Map(before.filter(s => s.isActive).map(s => [s.ingredientName, s.mode]))
  const added = after.find(s => s.isActive && s.mode === 'ALWAYS_HAVE' && modes.get(s.ingredientName) !== 'ALWAYS_HAVE')
  return added ? { name: added.ingredientName, earlier: modes.get(added.ingredientName) ?? null } : null
}
