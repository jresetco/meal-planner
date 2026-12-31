import { rowFoods, sourceKeyName } from './source-key'
import { needsMoreThan, type AmountPart } from './store-amount'
import type { DerivedItem, ItemSource, StapledItem, StockCheckState } from './types'
import { sumAmounts, unitFamily, type Amount } from './units'

/** A RECIPE- or RECURRING-origin item currently on the trip's list. */
export interface ExistingItem extends Omit<DerivedItem, 'sourceKey' | 'sources'> {
  id: string
  sourceKey: string | null
  isStaple: boolean
  stockCheck: StockCheckState
  isChecked: boolean
  checkedByUserId?: string | null
  isHidden?: boolean
  userEditedName: boolean
  userEditedQuantity: boolean
  userMovedSection: boolean
  /** The amount required at the last rebuild, whatever the visible amount is. */
  derivedQuantity: number | null
  derivedUnit: string | null
  /** The amounts it was made of; null on rows from before they were kept. */
  sources?: ItemSource[] | null
  needsMore: boolean
  noLongerNeeded: boolean
  /** Merged by hand into this row, for this trip. */
  mergedIntoId?: string | null
}

type NextItem = Omit<DerivedItem, 'sources'> & { sources?: ItemSource[] } & Partial<Pick<StapledItem, 'isStaple' | 'stockCheck'>>

/** What a new row takes over from the row its food was part of. */
export type CarriedState = Pick<ExistingItem, 'isChecked' | 'checkedByUserId' | 'isHidden'>

type ItemChanges = Partial<
  Omit<StapledItem, 'stockCheck'> &
  Pick<ExistingItem,
    'derivedQuantity' | 'derivedUnit' | 'needsMore' | 'noLongerNeeded' | 'stockCheck' | 'isChecked' | 'checkedByUserId' |
    'isHidden' | 'userEditedName' | 'userEditedQuantity' | 'userMovedSection' | 'mergedIntoId'>
>

export interface ReconcileResult<T> {
  create: (T & { carried?: CarriedState })[]
  /** Only items with at least one changed field, and only those fields. */
  update: { id: string; data: ItemChanges }[]
  /** Ids of unchecked items no recipe or recurring buy needs any more, and of rows that became part of another. */
  remove: string[]
  /** The rows of `remove` that became part of another one: removed id -> the row that stays. */
  replacedBy: Map<string, string>
}

const sameNames = (a: string[], b: string[]): boolean => a.length === b.length && a.every((name, i) => name === b[i])

// The database doesn't keep the order of keys.
const asTuple = ({ recipe, name, quantity, unit, line, packageOz }: ItemSource) =>
  [recipe, name, quantity, unit, line ?? null, packageOz ?? null]
const sameSources = (a: ItemSource[] | null | undefined, b: ItemSource[]): boolean =>
  JSON.stringify(a?.map(asTuple)) === JSON.stringify(b.map(asTuple))

/** The amounts a row stood for at the last rebuild. */
const needOf = (row: ExistingItem): AmountPart[] =>
  row.sources ?? [{ name: row.name, quantity: row.derivedQuantity, unit: row.derivedUnit }]

const partsOf = (next: NextItem): AmountPart[] =>
  next.sources ?? [{ name: next.name, quantity: next.quantity, unit: next.unit }]

/** `previous`: what was needed when the user dealt with the row, if that isn't what the row itself says. */
function changesFor(item: ExistingItem, next: NextItem, previous: AmountPart[] = needOf(item)): ItemChanges {
  const data: ItemChanges = {}
  if (item.sourceKey !== next.sourceKey) data.sourceKey = next.sourceKey
  if (item.origin !== next.origin) data.origin = next.origin
  if (!sameNames(item.mealNames, next.mealNames)) data.mealNames = next.mealNames
  if (item.isOptional !== next.isOptional) data.isOptional = next.isOptional
  if (!item.userEditedName && item.name !== next.name) data.name = next.name
  if (!item.userMovedSection && item.section !== next.section) data.section = next.section
  if (next.sources && !sameSources(item.sources, next.sources)) data.sources = next.sources

  if (item.noLongerNeeded) data.noLongerNeeded = false
  if (item.derivedQuantity !== next.quantity) data.derivedQuantity = next.quantity
  if (item.derivedUnit !== next.unit) data.derivedUnit = next.unit
  const isHandled = item.isChecked || item.userEditedQuantity || item.stockCheck === 'HAVE'
  const needsMore = item.needsMore || (isHandled && hasRisen(item, next, previous))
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

/** Whether more has to be bought than when the user dealt with the row, and than the amount they chose. */
function hasRisen(item: ExistingItem, next: NextItem, previous: AmountPart[]): boolean {
  const key = sourceKeyName(next.sourceKey)
  // A row from before the recipes' amounts were kept can't tell of recipes that gave none.
  const parts = item.sources ? partsOf(next) : partsOf(next).filter(({ quantity }) => quantity !== null)
  if (!needsMoreThan(key, parts, previous)) return false
  if (!item.userEditedQuantity || item.quantity === null) return true
  return needsMoreThan(key, parts, [{ name: item.name, quantity: item.quantity, unit: item.unit }])
}

const all = <T>(items: T[], is: (item: T) => boolean) => items.every(is)

/** The stock answer for rows that become one: a "need it" wins, and "have it" counts only for all of them. */
function foldedStock(rows: ExistingItem[]): StockCheckState {
  if (rows.some(row => row.stockCheck === 'NEED')) return 'NEED'
  if (all(rows, row => row.stockCheck === 'HAVE')) return 'HAVE'
  return rows.some(row => row.stockCheck === 'HAVE' || row.stockCheck === 'PENDING') ? 'PENDING' : 'NONE'
}

/** An amount for all the amounts the user typed on rows that become one, or the first when they can't be added. */
function foldedAmount(edited: ExistingItem[]): Amount {
  const canAdd = all(edited, row => row.quantity !== null && unitFamily(row.unit) === unitFamily(edited[0].unit))
  return canAdd ? sumAmounts(edited) : { quantity: edited[0].quantity, unit: edited[0].unit }
}

/**
 * Several rows that turn out to be one food become one row. It counts as bought
 * only when all of them were: buying the item again is a smaller mistake
 * than coming home without it. Names, amounts and sections the user chose stay.
 */
function fold(rows: ExistingItem[], next: NextItem): { keeper: ExistingItem; data: ItemChanges } {
  // A row put away or no longer needed says nothing about the others.
  const shown = rows.filter(row => !row.isHidden && !row.noLongerNeeded)
  const counted = shown.length > 0 ? shown : rows
  const renamed = rows.find(row => row.userEditedName)
  const moved = rows.find(row => row.userMovedSection)
  const edited = counted.filter(row => row.userEditedQuantity)
  const isChecked = all(counted, row => row.isChecked)
  const keeper = counted.find(row => !row.mergedIntoId) ?? counted[0]
  const folded: ExistingItem = {
    ...keeper,
    isChecked,
    checkedByUserId: isChecked ? counted.find(row => row.checkedByUserId)?.checkedByUserId ?? null : null,
    isHidden: shown.length === 0 && all(rows, row => row.isHidden === true),
    name: renamed?.name ?? keeper.name,
    userEditedName: renamed !== undefined,
    section: moved?.section ?? keeper.section,
    userMovedSection: moved !== undefined,
    stockCheck: foldedStock(counted),
    ...(edited.length > 0 && { ...foldedAmount(edited), userEditedQuantity: true }),
    needsMore: counted.some(row => row.needsMore),
    noLongerNeeded: all(rows, row => row.noLongerNeeded),
  }
  // A typed amount covers what its own rows needed; the rest comes on top.
  const previous = (edited.length > 0 && !isChecked ? edited : counted).flatMap(needOf)
  const changes = { ...pick(folded, FOLDED_FIELDS), ...changesFor(folded, next, previous) }
  const before = keeper as unknown as Record<string, unknown>
  const data = Object.fromEntries(
    Object.entries(changes).filter(([field, value]) => field === 'sources' || field === 'mealNames' || value !== before[field])
  )
  return { keeper, data }
}

const FOLDED_FIELDS = [
  'isChecked', 'checkedByUserId', 'isHidden', 'name', 'userEditedName', 'section', 'userMovedSection', 'stockCheck',
  'quantity', 'unit', 'userEditedQuantity', 'needsMore', 'noLongerNeeded',
] as const

const pick = <T, K extends keyof T>(from: T, keys: readonly K[]): Pick<T, K> =>
  Object.fromEntries(keys.flatMap(key => (from[key] === undefined ? [] : [[key, from[key]]]))) as Pick<T, K>

/**
 * Work out how to bring a list's derived items in line with freshly
 * derived ones while keeping what the user changed. Check-offs, hides and
 * checked-by change only where several rows become one. An item the user already dealt with
 * is marked `needsMore` when its need rises, and a checked item nothing needs
 * any more stays, marked `noLongerNeeded`. Pass the RECIPE and RECURRING items
 * together, never MANUAL or UNIVERSAL ones; an item without a source key can't
 * be identified and is left alone. Rows are matched by food, so rows from
 * before foods were recognized, or before the household made two names one, find
 * their item too.
 */
export function reconcileDerivedItems<T extends NextItem>(
  existing: ExistingItem[],
  derived: T[],
  synonyms: ReadonlyMap<string, string> = new Map()
): ReconcileResult<T> {
  const update: ReconcileResult<T>['update'] = []
  const remove: string[] = []
  const replacedBy = new Map<string, string>()
  const pending = new Map(derived.map(item => [sourceKeyName(item.sourceKey), item]))

  const rowsByFood = new Map<string, ExistingItem[]>()
  /** Rows that were for two foods, by the food that gets a row of its own. */
  const splitOff = new Map<string, ExistingItem>()
  for (const item of existing) {
    if (item.sourceKey === null) continue
    const foods = rowFoods(item, synonyms)
    // The row stays with the first of its foods that is still needed.
    const food = foods.find(f => pending.has(f)) ?? foods[0]
    rowsByFood.set(food, [...(rowsByFood.get(food) ?? []), item])
    for (const other of foods) if (other !== food) splitOff.set(other, item)
  }

  for (const [food, rows] of rowsByFood) {
    const next = pending.get(food)
    if (!next) {
      for (const row of rows) {
        if (!row.isChecked) remove.push(row.id)
        // Its last derived amount is kept, to compare with if the need returns.
        else if (!row.noLongerNeeded) update.push({ id: row.id, data: { noLongerNeeded: true, mealNames: [] } })
      }
      continue
    }
    pending.delete(food)
    const { keeper, data } = rows.length === 1
      ? { keeper: rows[0], data: changesFor(rows[0], next) }
      : fold(rows, next)
    if (Object.keys(data).length > 0) update.push({ id: keeper.id, data })
    for (const row of rows) {
      if (row === keeper) continue
      remove.push(row.id)
      replacedBy.set(row.id, keeper.id)
    }
  }

  const create = [...pending].map(([food, next]) => {
    const row = splitOff.get(food)
    if (!row || (!row.isChecked && !row.isHidden)) return next
    const { isChecked, checkedByUserId, isHidden } = row
    return { ...next, carried: { isChecked, checkedByUserId, isHidden } }
  })
  return { create, update, remove, replacedBy }
}
