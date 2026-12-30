/** What a row of the list is made of: the recipes' amounts, and the items merged into it. Pure functions. */
import { foodKey } from '@/lib/trips/food'
import { formatAmount } from '@/lib/trips/format-amount'
import { rowFood, sourceKeyName } from '@/lib/trips/source-key'
import { itemAmounts } from '@/lib/trips/store-amount'
import type { ItemSource } from '@/lib/trips/types'
import type { Trip, TripItem } from './data/types'

export type { ItemSource }
export type MergeChoice = Trip['mergeChoices'][number]

export const RECURRING = 'Recurring'
const BY_HAND = 'Added by hand'

/** The amounts stored with a row. Null on rows added by hand, and on a list from before they were kept. */
export function sourcesOf(item: Pick<TripItem, 'sources'>): ItemSource[] | null {
  const { sources } = item
  return Array.isArray(sources) && sources.length > 0 ? sources as unknown as ItemSource[] : null
}

const allSources = (item: TripItem): ItemSource[] =>
  sourcesOf(item) ?? [{ recipe: item.sourceKey === null ? BY_HAND : item.mealNames.join(', '), name: item.name, quantity: item.quantity, unit: item.unit }]

/** One row for each group of merged rows. The kept row speaks for all; when it is hidden, all are. */
export function foldMerged(items: TripItem[]): TripItem[] {
  if (items.every(item => item.mergedIntoId === null)) return items
  const byId = new Map(items.map(item => [item.id, item]))
  const rootOf = (item: TripItem): TripItem => {
    const seen = new Set<string>()
    let root = item
    while (root.mergedIntoId !== null && !seen.has(root.id)) {
      seen.add(root.id)
      const next = byId.get(root.mergedIntoId)
      if (!next) break
      root = next
    }
    return root
  }
  const members = new Map<string, TripItem[]>()
  for (const item of items) {
    const root = rootOf(item)
    members.set(root.id, [...(members.get(root.id) ?? []), item])
  }
  return items.flatMap(item => {
    const group = members.get(item.id)
    if (!group || rootOf(item) !== item) return []
    if (group.length === 1) return item
    const ordered = [item, ...group.filter(member => member !== item)]
    return {
      ...item,
      sources: ordered.flatMap(allSources) as unknown as TripItem['sources'],
      mealNames: [...new Set(ordered.flatMap(member => member.mealNames))],
      isOptional: ordered.every(member => member.isOptional),
    }
  })
}

/** The food a row is for, as the merge rules name it. */
export const itemFood = (item: Pick<TripItem, 'name' | 'sourceKey' | 'unit'>): string =>
  item.sourceKey === null ? foodKey(item.name, item.unit)
    : item.sourceKey.endsWith('|food') ? sourceKeyName(item.sourceKey) : rowFood(item, new Map())

export interface ShownAmounts {
  /** The large one: what to pick up, or what the user typed. */
  amount: string
  /** `amount` was worked out from another one in the recipes. */
  isConverted: boolean
  /** What the recipes ask for, where that says more. */
  recipes: string
}

/** The amounts to show for a row. What the user typed always wins. */
export function shownAmounts(item: TripItem): ShownAmounts {
  const exact = formatAmount(item.quantity, item.unit)
  const sources = sourcesOf(item)
  // Added by hand, bought regularly, or both: every amount was chosen by the user.
  const isOwn = sources ? sources.every(({ recipe }) => recipe === RECURRING || recipe === BY_HAND) : item.sourceKey === null
  if (isOwn) {
    const isOneAmount = !sources || sources.length === 1 || item.userEditedQuantity
    return { amount: isOneAmount ? exact : itemAmounts(itemFood(item), sources).recipes, isConverted: false, recipes: '' }
  }
  const key = itemFood(item)
  const stored = [{ name: item.name, quantity: item.quantity, unit: item.unit }]
  const { buy, recipes, isConverted } = itemAmounts(key, sources ?? stored)
  if (item.userEditedQuantity) return { amount: exact, isConverted: false, recipes: sources && recipes !== exact ? recipes : '' }
  // More is needed than what was bought: the row keeps the bought amount and says so separately.
  const shown = item.needsMore ? itemAmounts(key, stored) : { buy, recipes, isConverted }
  return {
    amount: shown.buy || exact,
    isConverted: shown.isConverted && shown.buy !== '',
    recipes: shown.isConverted ? shown.recipes : '',
  }
}

/** What to buy for all recipes now, when a row "needs more". */
export const neededAmount = (item: TripItem): string =>
  itemAmounts(itemFood(item), sourcesOf(item) ?? [{ name: item.name, quantity: item.derivedQuantity, unit: item.derivedUnit }]).buy
  || formatAmount(item.derivedQuantity, item.derivedUnit)

/** The merges that made a row what it is, and that can be taken back. */
export function mergesOf(trip: Trip, item: TripItem): MergeChoice[] {
  const rows = trip.items ?? []
  const names = new Set((sourcesOf(item) ?? []).map(({ name, unit }) => foodKey(name, unit)))
  const isBehind = (id: string | null) => {
    const seen = new Set<string>()
    for (let row = rows.find(r => r.id === id); row?.mergedIntoId && !seen.has(row.id);) {
      seen.add(row.id)
      if (row.mergedIntoId === item.id) return true
      row = rows.find(r => r.id === row?.mergedIntoId)
    }
    return false
  }
  return trip.mergeChoices.filter(choice =>
    choice.decision === 'MERGE' && choice.intoItemId !== null &&
    // Two rows behind one, or one row since the list was built again.
    (isBehind(choice.itemId) || (choice.isAlways && choice.fromKey !== choice.toKey && names.size > 1 && names.has(choice.fromKey))))
}
