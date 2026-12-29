import type { DerivedItem, StapledItem, StockCheckState } from './types'
import { isMore } from './units'

/** A RECIPE- or RECURRING-origin item currently on the trip's list. */
export interface ExistingItem extends Omit<DerivedItem, 'sourceKey'> {
  id: string
  sourceKey: string | null
  isStaple: boolean
  stockCheck: StockCheckState
  isChecked: boolean
  userEditedName: boolean
  userEditedQuantity: boolean
  userMovedSection: boolean
  /** The amount required at the last rebuild, whatever the visible amount is. */
  derivedQuantity: number | null
  derivedUnit: string | null
  needsMore: boolean
  noLongerNeeded: boolean
}

type NextItem = DerivedItem & Partial<Pick<StapledItem, 'isStaple' | 'stockCheck'>>
type ItemChanges = Partial<
  StapledItem & Pick<ExistingItem, 'derivedQuantity' | 'derivedUnit' | 'needsMore' | 'noLongerNeeded'>
>

export interface ReconcileResult<T> {
  create: T[]
  /** Only items with at least one changed field, and only those fields. */
  update: { id: string; data: ItemChanges }[]
  /** Ids of unchecked items no recipe or recurring buy needs any more. */
  remove: string[]
}

function sameNames(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((name, i) => name === b[i])
}

function changesFor(item: ExistingItem, next: NextItem): ItemChanges {
  const data: ItemChanges = {}
  if (item.sourceKey !== next.sourceKey) data.sourceKey = next.sourceKey
  if (item.origin !== next.origin) data.origin = next.origin
  if (!sameNames(item.mealNames, next.mealNames)) data.mealNames = next.mealNames
  if (item.isOptional !== next.isOptional) data.isOptional = next.isOptional
  if (!item.userEditedName && item.name !== next.name) data.name = next.name
  if (!item.userMovedSection && item.section !== next.section) data.section = next.section

  if (item.noLongerNeeded) data.noLongerNeeded = false
  if (item.derivedQuantity !== next.quantity) data.derivedQuantity = next.quantity
  if (item.derivedUnit !== next.unit) data.derivedUnit = next.unit
  const isHandled = item.isChecked || item.userEditedQuantity || item.stockCheck === 'HAVE'
  const needsMore = item.needsMore ||
    (isHandled && isMore(next, { quantity: item.derivedQuantity, unit: item.derivedUnit }))
  if (needsMore && !item.needsMore) data.needsMore = true
  // While more is needed, the visible amount is the one the user dealt with.
  if (!item.userEditedQuantity && !needsMore) {
    if (item.quantity !== next.quantity) data.quantity = next.quantity
    if (item.unit !== next.unit) data.unit = next.unit
  }
  if (next.isStaple !== undefined && item.isStaple !== next.isStaple) data.isStaple = next.isStaple
  // HAVE and NEED are the shopper's answers and stay as they are.
  const isDecided = item.stockCheck === 'HAVE' || item.stockCheck === 'NEED'
  if (next.stockCheck !== undefined && !isDecided && item.stockCheck !== next.stockCheck) {
    data.stockCheck = next.stockCheck
  }
  return data
}

const NO_UNIT_SUFFIX = '|count:none'
const nameOf = (sourceKey: string) => sourceKey.slice(0, sourceKey.lastIndexOf('|'))

/**
 * An item without an amount moves to another key when a recipe with an amount
 * joins or leaves ("olive oil" / "2 tbsp olive oil"). It is still the same row,
 * so the user's check-off and edits have to follow it.
 */
function findRekeyed<T extends NextItem>(item: ExistingItem, key: string, pending: Map<string, T>): T | undefined {
  const wasAmountless = key.endsWith(NO_UNIT_SUFFIX) && (item.quantity === null || item.userEditedQuantity)
  return [...pending.values()].find(
    next =>
      nameOf(next.sourceKey) === nameOf(key) &&
      (wasAmountless || (next.sourceKey.endsWith(NO_UNIT_SUFFIX) && next.quantity === null))
  )
}

/**
 * Work out how to bring a list's derived items in line with freshly
 * derived ones while keeping what the user changed. Check-offs, hides and
 * checked-by never appear in the updates. An item the user already dealt with
 * is marked `needsMore` when its need rises, and a checked item nothing needs
 * any more stays, marked `noLongerNeeded`. Pass the RECIPE and RECURRING items
 * together, never MANUAL or UNIVERSAL ones; an item without a source key can't
 * be identified and is left alone.
 */
export function reconcileDerivedItems<T extends NextItem>(
  existing: ExistingItem[],
  derived: T[]
): ReconcileResult<T> {
  const pending = new Map(derived.map(item => [item.sourceKey, item]))
  const update: ReconcileResult<T>['update'] = []
  const remove: string[] = []

  const apply = (item: ExistingItem, next: T) => {
    pending.delete(next.sourceKey)
    const data = changesFor(item, next)
    if (Object.keys(data).length > 0) update.push({ id: item.id, data })
  }

  // Exact keys first, so a re-keyed item can't take another item's match.
  const unmatched: { item: ExistingItem; key: string }[] = []
  for (const item of existing) {
    if (item.sourceKey === null) continue
    const next = pending.get(item.sourceKey)
    if (next) apply(item, next)
    else unmatched.push({ item, key: item.sourceKey })
  }
  for (const { item, key } of unmatched) {
    const next = findRekeyed(item, key, pending)
    if (next) apply(item, next)
    else if (!item.isChecked) remove.push(item.id)
    // Its last derived amount is kept, to compare with if the need returns.
    else if (!item.noLongerNeeded) update.push({ id: item.id, data: { noLongerNeeded: true, mealNames: [] } })
  }
  return { create: [...pending.values()], update, remove }
}
