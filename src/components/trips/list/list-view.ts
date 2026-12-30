/** How the trip list is laid out. Pure functions. */
import { OTHER_STORE_SECTIONS, sortItems } from '@/lib/trips/section-order'
import type { Staple, StoreSection, Trip, TripItem } from '../data/types'
import { listItems } from '../trip-view'

export { householdName } from '@/lib/trips/source-key'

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
 * removes their items. `gone` is set while checked items are being hidden: the
 * keys of those that have left. A checked row that is still to leave waits where
 * it was, so that the rows move only once.
 */
export function listSections(
  trip: Trip, rowId: (itemId: string) => string, held: Row[] = [], gone: ReadonlySet<string> | null = null
): SectionRows[] {
  const items = listItems(trip).filter(item =>
    !held.some(row => row.key === rowId(item.id)) && !(item.isChecked && gone?.has(rowId(item.id))))
  const shown = held.length > 0 ? [...items, ...held.map(row => row.item)] : items
  const sorted = gone ? sortInPlace(shown, trip.sectionOrder)
    : held.length > 0 ? sortItems(shown, trip.sectionOrder) : shown
  return trip.sectionOrder.flatMap(section => {
    const rows = sorted.filter(item => item.section === section).map(item => ({ key: rowId(item.id), item }))
    if (rows.length === 0) return []
    const left = rows.filter(row => !row.item.isChecked).length
    return [{ section, rows, left, isOtherStore: OTHER_STORE_SECTIONS.includes(section) }]
  })
}

/** The order of the list as if nothing were checked. */
const sortInPlace = (items: TripItem[], sectionOrder: StoreSection[]): TripItem[] =>
  sortItems(items.map(item => ({ item, name: item.name, section: item.section, isChecked: false })), sectionOrder)
    .map(({ item }) => item)

const ORIGINS = { MANUAL: 'Manual', RECURRING: 'Recurring', UNIVERSAL: 'Universal' }

/** Why an item is on the list: its recipes, or where else it came from. */
export const itemSources = (item: TripItem): { name: string; isRecurring: boolean }[] =>
  (item.origin === 'RECIPE' ? item.mealNames : [ORIGINS[item.origin]])
    // The server lists a recurring buy among the recipes that need the same item.
    .map(name => ({ name, isRecurring: name === ORIGINS.RECURRING }))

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
