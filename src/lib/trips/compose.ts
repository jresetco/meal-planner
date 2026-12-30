import type { RecurringItem } from '@/lib/ai/grocery-generator'
import type { StoreSection } from '@/types'
import { listName } from './food'
import { carryOverUniversalItems } from './lifecycle'
import {
  mergeContributions, recurringContribution, RECURRING_LABEL,
  type Contribution, type MergeOptions,
} from './merge'
import { sourceKeyName } from './source-key'
import type { DerivedItem, ListItemDraft, StapledItem, StapleMode } from './types'

export interface Staple {
  ingredientName: string
  mode: StapleMode
}

export interface UniversalItemInput {
  id: string
  name: string
  quantity: number | null
  unit: string | null
  section: StoreSection
  boughtAt: Date | null
}

/**
 * Mark derived items that are pantry staples: ALWAYS_HAVE leaves them out of
 * shopping, CHECK_FIRST asks the shopper to check. ALWAYS_HAVE wins when two
 * spellings of one food disagree. An item that includes a ticked recurring buy
 * is never held back, because the user asked for it on this trip.
 */
export function applyStaples(
  items: DerivedItem[], staples: Staple[], synonyms: ReadonlyMap<string, string> = new Map()
): StapledItem[] {
  const modes = new Map<string, StapleMode>()
  for (const { ingredientName, mode } of staples) {
    const name = listName(ingredientName, synonyms)
    if (modes.get(name) !== 'ALWAYS_HAVE') modes.set(name, mode)
  }
  return items.map(item => {
    const mode = item.mealNames.includes(RECURRING_LABEL) ? undefined : modes.get(sourceKeyName(item.sourceKey))
    return {
      ...item,
      isStaple: mode === 'ALWAYS_HAVE',
      stockCheck: mode === 'CHECK_FIRST' ? 'PENDING' : 'NONE',
    }
  })
}

/**
 * All items derived from the trip's recipes and ticked recurring buys. Used
 * for the first build and, through reconcile, for every rebuild.
 */
export function deriveItems(
  recipes: Contribution[],
  recurring: RecurringItem[],
  opts: MergeOptions & { staples: Staple[] }
): StapledItem[] {
  return applyStaples(mergeContributions([...recipes, recurringContribution(recurring)], opts), opts.staples, opts.synonyms)
}

/**
 * List rows for unbought universal items, one per universal item, skipping any
 * already on the list.
 */
export function buildUniversalItems(
  universalItems: UniversalItemInput[],
  idsOnList: Iterable<string> = []
): ListItemDraft[] {
  const seen = new Set(idsOnList)
  const result: ListItemDraft[] = []
  for (const item of carryOverUniversalItems(universalItems)) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    result.push({
      sourceKey: null,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      section: item.section,
      mealNames: [],
      isOptional: false,
      isStaple: false,
      stockCheck: 'NONE',
      origin: 'UNIVERSAL',
      universalItemId: item.id,
    })
  }
  return result
}
