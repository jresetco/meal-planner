import type { GroceryItem, Prisma, StoreSection } from '@prisma/client'
import { normalizeItemName, suggestSection } from '@/lib/ai/grocery-generator'
import { listName } from '../food'
import { canonicalizeUnit } from '../units'
import {
  changeHousehold, checkItemFields, findTrip, invalid, notFound, ok, rememberedName, touchTrip, wrongStatus,
  type Db, type Result,
} from './common'
import { loadSectionOverrides, loadSynonyms } from './loose'
import { checkMerged } from './merge-rows'

/** What the browser says about a change it sends. */
export interface SentChange {
  /**
   * Unique for the change and the same each time it is sent, so that sending it
   * twice does no harm. An added item is stored under it, so that the browser
   * can change the item before it knows that it was stored.
   */
  id: string
  /** How long ago it was made. An age, because the clocks of phones differ. */
  ageMs?: number
  /** The browser it was made in, which sends its changes in order. */
  device?: string
  /** It waited for a connection, so it must not undo what was done meanwhile. */
  isLate?: boolean
  /** What the user saw in the fields they changed. */
  seen?: SeenItem
}

export type SeenItem = Partial<Pick<GroceryItem, 'name' | 'quantity' | 'unit' | 'section' | 'stockCheck'>>

/** Run a change on the list of an active trip. */
function changeList<T>(
  householdId: string,
  tripId: string,
  change: (tx: Db, groceryListId: string) => Promise<Result<T>>
): Promise<Result<T>> {
  return changeHousehold(householdId, tx => changeListIn(tx, householdId, tripId, change))
}

/**
 * The same for one item, at most once per change id. Sent again, a saved change
 * answers with the item as it is now, also when the trip was finished since.
 * The household's lock keeps two copies from being handled at the same time.
 */
function changeItemOnce(
  householdId: string,
  tripId: string,
  sent: SentChange | undefined,
  change: (tx: Db, groceryListId: string) => Promise<Result<GroceryItem>>
): Promise<Result<GroceryItem>> {
  if (!sent) return changeList(householdId, tripId, change)
  return changeHousehold(householdId, async tx => {
    const key = { householdId, changeId: sent.id }
    const saved = await tx.savedItemChange.findUnique({ where: { householdId_changeId: key } })
    if (saved) {
      const item = await tx.groceryItem.findFirst({
        where: { id: saved.itemId, groceryList: { trip: { householdId } } },
      })
      return item ? ok(item) : notFound('Item')
    }
    const result = await changeListIn(tx, householdId, tripId, change)
    if (result.ok) await tx.savedItemChange.create({ data: { ...key, itemId: result.data.id } })
    return result
  })
}

async function changeListIn<T>(
  tx: Db,
  householdId: string,
  tripId: string,
  change: (tx: Db, groceryListId: string) => Promise<Result<T>>
): Promise<Result<T>> {
  const trip = await findTrip(tx, householdId, tripId)
  if (!trip) return notFound('Trip')
  if (trip.status !== 'ACTIVE' || !trip.groceryListId) {
    return wrongStatus('Only the active trip\'s list can be changed')
  }
  const result = await change(tx, trip.groceryListId)
  if (result.ok) await touchTrip(tx, tripId)
  return result
}

export interface NewItemInput {
  name: string
  quantity?: number | null
  unit?: string | null
  /** Left out: the household's remembered section, else a guess from the name. */
  section?: StoreSection
}

export async function addItem(
  householdId: string,
  tripId: string,
  input: NewItemInput,
  sent?: SentChange
): Promise<Result<GroceryItem>> {
  const problem = checkItemFields(input)
  if (problem) return invalid(problem)
  const name = input.name.trim()
  return changeItemOnce(householdId, tripId, sent, async (tx, groceryListId) => {
    const synonyms = await loadSynonyms(tx, householdId)
    const remembered = input.section ? null : await loadSectionOverrides(tx, householdId, synonyms)
    return ok(await tx.groceryItem.create({
      data: {
        id: sent?.id,
        groceryListId,
        origin: 'MANUAL',
        name,
        quantity: input.quantity ?? null,
        unit: canonicalizeUnit(input.unit),
        section: input.section ?? remembered?.get(normalizeItemName(name)) ?? remembered?.get(listName(name, synonyms)) ??
          suggestSection(name),
      },
    }))
  })
}

export interface ItemInput {
  name?: string
  quantity?: number | null
  unit?: string | null
  /** Moving an item is remembered for the household's future lists. */
  section?: StoreSection
  isChecked?: boolean
  /** Answer for a "check first" item. */
  stockCheck?: 'HAVE' | 'NEED'
  /** Hidden rows stay on the list so that a rebuild doesn't bring them back. */
  isHidden?: boolean
  /** With `isHidden: true`: also leave this ingredient out of future lists, as a pantry staple. */
  alwaysHide?: boolean
  /** Turn a manual item into a universal one. */
  keepUntilBought?: true
}

/** Whether someone changed one of these fields to something else since the user saw it. */
function isChangedElsewhere(item: GroceryItem, seen: SeenItem, input: ItemInput): boolean {
  // The screen may still show a unit as it was typed.
  const withUnit = (fields: SeenItem): SeenItem =>
    (fields.unit === undefined ? fields : { ...fields, unit: canonicalizeUnit(fields.unit) })
  const now = withUnit(item)
  const before = withUnit(seen)
  const wanted = withUnit({ ...input, name: input.name?.trim() })
  const differs = (field: keyof SeenItem) =>
    before[field] !== undefined && now[field] !== before[field] && now[field] !== wanted[field]
  return (['name', 'quantity', 'unit', 'section', 'stockCheck'] as const).some(differs)
}

/**
 * Change one item on the active trip's list. A universal item's name, amount,
 * section and check-off are changed on the universal list too.
 *
 * The last check or uncheck wins by when it was made, so one that is older than
 * the item's last one from another device is left out. A change that waited for
 * a connection must not undo what was done meanwhile either: one to a hidden
 * item is refused like one to a deleted item, and so are a change to an item
 * that was merged into another one, and a new value for a field that has got
 * another one.
 */
export async function updateItem(
  householdId: string,
  tripId: string,
  itemId: string,
  change: ItemInput,
  userId: string,
  sent?: SentChange
): Promise<Result<GroceryItem>> {
  const problem = checkItemFields(change)
  if (problem) return invalid(problem)
  if (change.alwaysHide && !change.isHidden) return invalid('Only an item being hidden can be hidden always')

  return changeItemOnce(householdId, tripId, sent, async (tx, groceryListId) => {
    const item = await tx.groceryItem.findFirst({ where: { id: itemId, groceryListId } })
    if (!item) return notFound('Item')
    if (sent?.isLate && item.isHidden && change.isHidden === undefined) return notFound('Item')
    // Merged into another item meanwhile, it is no longer shown, so the change would be lost without a word.
    const isMergedAway = item.mergedIntoId !== null
    if (sent?.isLate && (isMergedAway || (sent.seen && isChangedElsewhere(item, sent.seen, change)))) {
      return { ok: false, reason: 'changed_elsewhere', message: 'Changed on another device meanwhile' }
    }
    const madeAt = new Date(Date.now() - (sent?.ageMs ?? 0))
    // Not among those of one device: the time a change is on its way counts as well, and differs.
    const isOvertaken = sent !== undefined && item.checkChangedAt !== null && item.checkChangedAt > madeAt &&
      (item.checkChangedOn === null || item.checkChangedOn !== sent.device)
    const input = isOvertaken ? { ...change, isChecked: undefined } : change
    return changeItemIn(tx, householdId, tripId, item, input, userId, { madeAt, device: sent?.device })
  })
}

/** What `updateItem` does once it is clear that the change counts. Also used while a trip is being finished. */
export async function changeItemIn(
  tx: Db,
  householdId: string,
  tripId: string,
  item: GroceryItem,
  input: ItemInput,
  userId: string | null,
  { madeAt, device = null }: { madeAt: Date; device?: string | null }
): Promise<Result<GroceryItem>> {
  if (input.stockCheck && item.stockCheck === 'NONE') return invalid('This item has no stock check')
  if (input.keepUntilBought && item.origin !== 'MANUAL') {
    return invalid('Only an item added by hand can be kept until bought')
  }

  const isAmountEdit = input.quantity !== undefined || input.unit !== undefined
  const isAnswer = isAmountEdit || input.isChecked !== undefined || input.stockCheck !== undefined
  const settlesNeed = item.needsMore && isAnswer
  // Once the raised need is dealt with, an amount the user didn't choose follows it again.
  const shown = settlesNeed && !item.userEditedQuantity && !isAmountEdit
    ? { quantity: item.derivedQuantity, unit: item.derivedUnit }
    : { quantity: item.quantity, unit: item.unit }
  const next = {
    name: input.name?.trim() ?? item.name,
    quantity: input.quantity === undefined ? shown.quantity : input.quantity,
    unit: input.unit === undefined ? shown.unit : canonicalizeUnit(input.unit),
    section: input.section ?? item.section,
  }
  const data: Prisma.GroceryItemUncheckedUpdateInput = {
    ...next,
    stockCheck: input.stockCheck,
    isHidden: input.isHidden,
  }
  if (next.name !== item.name) data.userEditedName = true
  if (settlesNeed) data.needsMore = false
  if (next.quantity !== shown.quantity || next.unit !== shown.unit) data.userEditedQuantity = true
  if (input.section) {
    data.userMovedSection = true
    const ingredientName = rememberedName(item)
    await tx.grocerySectionOverride.upsert({
      where: { householdId_ingredientName: { householdId, ingredientName } },
      create: { householdId, ingredientName, section: input.section },
      update: { section: input.section },
    })
  }
  // A repeated check-off keeps the first shopper and time.
  const isCheckChange = input.isChecked !== undefined && input.isChecked !== item.isChecked
  if (input.isChecked !== undefined) {
    data.checkChangedAt = madeAt
    data.checkChangedOn = device
  }
  if (isCheckChange) {
    data.isChecked = input.isChecked
    data.checkedByUserId = input.isChecked ? userId : null
  }
  if (input.alwaysHide) {
    const ingredientName = rememberedName(item)
    await tx.pantryStaple.upsert({
      where: { householdId_ingredientName: { householdId, ingredientName } },
      create: { householdId, ingredientName, mode: 'ALWAYS_HAVE' },
      update: { mode: 'ALWAYS_HAVE', isActive: true },
    })
  }

  const isChecked = input.isChecked ?? item.isChecked
  const bought = isChecked
    ? { boughtAt: madeAt, boughtOnTripId: tripId }
    : { boughtAt: null, boughtOnTripId: null }
  if (input.keepUntilBought) {
    const universal = await tx.universalItem.create({ data: { householdId, ...next, ...bought } })
    data.origin = 'UNIVERSAL'
    data.universalItemId = universal.id
  } else if (item.universalItemId) {
    await tx.universalItem.updateMany({
      where: { id: item.universalItemId, householdId },
      data: { ...next, ...(isCheckChange && bought) },
    })
  }
  const updated = await tx.groceryItem.update({ where: { id: item.id }, data })
  if (isCheckChange) await checkMerged(tx, householdId, tripId, updated, isChecked, userId)
  return ok(updated)
}

/**
 * Take an item off the active trip's list. A manual item is deleted; any other
 * is hidden, because the next rebuild or sync would add it again.
 */
export function removeItem(householdId: string, tripId: string, itemId: string): Promise<Result<{ deleted: boolean }>> {
  return changeList(householdId, tripId, async (tx, groceryListId) => {
    const item = await tx.groceryItem.findFirst({ where: { id: itemId, groceryListId } })
    if (!item) return notFound('Item')
    // With other items merged into it, the row has to stay for them to stay away.
    const isShared = (await tx.groceryItem.findFirst({ where: { groceryListId, mergedIntoId: itemId } })) !== null
    const deleted = item.origin === 'MANUAL' && !isShared
    if (deleted) await tx.groceryItem.delete({ where: { id: itemId } })
    else await tx.groceryItem.update({ where: { id: itemId }, data: { isHidden: true } })
    return ok({ deleted })
  })
}
