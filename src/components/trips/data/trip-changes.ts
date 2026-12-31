/** What a change to a trip looks like before the server answers. Pure functions. */
import { listName } from '@/lib/trips/food'
import { normalizeItemName } from '@/lib/trips/item-name'
import { sortItems } from '@/lib/trips/section-order'
import type { HouseholdItemChange, ItemChange,Line, LineChange, NewItem, Trip, TripChange, TripItem } from './types'

const without = <T extends object>(change: T): Partial<T> =>
  Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)) as Partial<T>

export function withItems(trip: Trip, change: (items: TripItem[]) => TripItem[]): Trip {
  return trip.items ? { ...trip, items: sortItems(change(trip.items), trip.sectionOrder) } : trip
}

export function changeItem(item: TripItem, change: ItemChange): TripItem {
  const { keepUntilBought, ...fields } = change
  delete fields.alwaysHide
  const isAmountEdit = fields.quantity !== undefined || fields.unit !== undefined
  const isAnswer = isAmountEdit || fields.isChecked !== undefined || fields.stockCheck !== undefined
  return {
    ...item,
    // An answer settles a raised need; unless the user chose the amount, it then follows the recipes.
    ...(item.needsMore && isAnswer && {
      needsMore: false,
      ...(!item.userEditedQuantity && !isAmountEdit && { quantity: item.derivedQuantity, unit: item.derivedUnit }),
    }),
    ...(isAmountEdit && { userEditedQuantity: true }),
    ...without(fields),
    ...(keepUntilBought && { origin: 'UNIVERSAL' as const }),
  }
}

/** A row for an item the server hasn't stored yet. Without a section it waits under Other. */
export function draftItem(id: string, input: NewItem): TripItem {
  const now = new Date().toISOString()
  return {
    id, groceryListId: '', name: input.name.trim(), quantity: input.quantity ?? null, unit: input.unit || null,
    section: input.section ?? 'OTHER', mealNames: [], isChecked: false, isStaple: false, isOptional: false,
    origin: 'MANUAL', sourceKey: null, universalItemId: null, stockCheck: 'NONE', isHidden: false,
    userEditedName: false, userEditedQuantity: false, userMovedSection: false, checkedByUserId: null,
    checkChangedAt: null, checkChangedOn: null,
    derivedQuantity: null, derivedUnit: null, needsMore: false, noLongerNeeded: false,
    sources: null, mergedIntoId: null, createdAt: now, updatedAt: now,
  }
}

/** Deleted when added by hand, else hidden: the same as the server does. */
export const dropItem = (items: TripItem[], isIt: (item: TripItem) => boolean): TripItem[] =>
  items.flatMap(item => (!isIt(item) ? item : item.origin === 'MANUAL' ? [] : { ...item, isHidden: true }))

/** Only what doesn't depend on the server: a new match and scaled amounts arrive with its answer. */
function changeLine(line: Line, change: LineChange): Line {
  const { outcome, servings, sourceUrl, saveSimpleMeal, excludedIngredients, removeExtra } = change
  // The server leaves off every ingredient of an excluded name.
  const excluded = excludedIngredients && new Set(excludedIngredients.map(normalizeItemName))
  const changed = {
    ...line,
    ...without({ servings, sourceUrl, saveSimpleMeal }),
    ...(outcome && { chosenOutcome: outcome }),
    ...(excluded && {
      ingredients: line.ingredients.map(ing => ({ ...ing, included: !excluded.has(normalizeItemName(ing.name)) })),
    }),
  }
  return removeExtra === undefined ? changed : withoutExtra(changed, removeExtra)
}

/** The extra items are the last of a line's ingredients. */
function withoutExtra(line: Line, name: string): Line {
  const isKept = (item: { name: string }) => normalizeItemName(item.name) !== normalizeItemName(name)
  const firstExtra = line.ingredients.length - line.extraItems.length
  return {
    ...line,
    extraItems: line.extraItems.filter(isKept),
    ingredients: line.ingredients.filter((ing, k) => k < firstExtra || isKept(ing)),
  }
}

export const withLine = (trip: Trip, lineId: string, change: LineChange): Trip => ({
  ...trip,
  lines: trip.lines.map(line => (line.id === lineId ? changeLine(line, change) : line)),
})

export const withoutLine = (trip: Trip, lineId: string): Trip => ({
  ...trip,
  lines: trip.lines.filter(line => line.id !== lineId),
})

/** The household's synonyms, for `listName`. */
export const synonymsOf = (trip: Pick<Trip, 'synonyms'>): Map<string, string> =>
  new Map(trip.synonyms.map(({ from, to }) => [from, to]))

/** The trip after saving a name as a pantry staple or recurring buy (`id` stands in for a new one's), or taking that back. */
export function withHouseholdItem(trip: Trip, { name, inPantry, isRecurring, section }: HouseholdItemChange, id: string): Trip {
  const synonyms = synonymsOf(trip)
  const key = listName(name, synonyms)
  const staples = trip.staples.filter(staple => staple.name !== key)
  const buys = trip.recurringItems.filter(buy => listName(buy.name, synonyms) !== key)
  return {
    ...trip,
    ...(inPantry !== undefined && {
      staples: inPantry ? [...staples, { name: key, mode: 'ALWAYS_HAVE' as const, canUndo: true }] : staples,
    }),
    ...(isRecurring !== undefined && {
      recurringItems: isRecurring
        ? [...buys, { id, name, quantity: null, unit: null, section: section ?? 'OTHER', ticked: true, canUndo: true }]
          .sort((a, b) => a.name.localeCompare(b.name))
        : buys,
    }),
  }
}

export function withDetails(trip: Trip, change: TripChange): Trip {
  const { recurringItemIds, looseItems, ...details } = change
  return {
    ...trip,
    ...without(details),
    ...(recurringItemIds && {
      recurringItems: trip.recurringItems.map(item => ({ ...item, ticked: recurringItemIds.includes(item.id) })),
    }),
    ...(looseItems && {
      looseItems: trip.looseItems.flatMap(item => {
        const found = looseItems.find(c => c.id === item.id)
        if (!found) return item
        const { remove, ...fields } = found
        return remove ? [] : { ...item, ...without(fields) }
      }),
    }),
  }
}
