import type { GroceryItem, Prisma, StoreSection } from '@prisma/client'
import { normalizeItemName, suggestSection } from '@/lib/ai/grocery-generator'
import { canonicalizeUnit } from '../units'
import {
  changeHousehold, checkItemFields, findTrip, invalid, notFound, ok, rememberedName, touchTrip, wrongStatus,
  type Db, type Result,
} from './common'

/** Run a change on the list of an active trip. */
function changeList<T>(
  householdId: string,
  tripId: string,
  change: (tx: Db, groceryListId: string) => Promise<Result<T>>
): Promise<Result<T>> {
  return changeHousehold(householdId, async tx => {
    const trip = await findTrip(tx, householdId, tripId)
    if (!trip) return notFound('Trip')
    if (trip.status !== 'ACTIVE' || !trip.groceryListId) {
      return wrongStatus('Only the active trip\'s list can be changed')
    }
    const result = await change(tx, trip.groceryListId)
    if (result.ok) await touchTrip(tx, tripId)
    return result
  })
}

export interface NewItemInput {
  name: string
  quantity?: number | null
  unit?: string | null
  /** Left out: the household's remembered section, else a guess from the name. */
  section?: StoreSection
}

export async function addItem(householdId: string, tripId: string, input: NewItemInput): Promise<Result<GroceryItem>> {
  const problem = checkItemFields(input)
  if (problem) return invalid(problem)
  const name = input.name.trim()
  return changeList(householdId, tripId, async (tx, groceryListId) => {
    const override = input.section
      ? null
      : await tx.grocerySectionOverride.findFirst({ where: { householdId, ingredientName: normalizeItemName(name) } })
    return ok(await tx.groceryItem.create({
      data: {
        groceryListId,
        origin: 'MANUAL',
        name,
        quantity: input.quantity ?? null,
        unit: canonicalizeUnit(input.unit),
        section: input.section ?? override?.section ?? suggestSection(name),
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

/**
 * Change one item on the active trip's list. A universal item's name, amount,
 * section and check-off are changed on the universal list too.
 */
export async function updateItem(
  householdId: string,
  tripId: string,
  itemId: string,
  input: ItemInput,
  userId: string
): Promise<Result<GroceryItem>> {
  const problem = checkItemFields(input)
  if (problem) return invalid(problem)
  if (input.alwaysHide && !input.isHidden) return invalid('Only an item being hidden can be hidden always')

  return changeList(householdId, tripId, async (tx, groceryListId) => {
    const item = await tx.groceryItem.findFirst({ where: { id: itemId, groceryListId } })
    if (!item) return notFound('Item')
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
      ? { boughtAt: new Date(), boughtOnTripId: tripId }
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
    return ok(await tx.groceryItem.update({ where: { id: itemId }, data }))
  })
}

/**
 * Take an item off the active trip's list. A manual item is deleted; any other
 * is hidden, because the next rebuild or sync would add it again.
 */
export function removeItem(householdId: string, tripId: string, itemId: string): Promise<Result<{ deleted: boolean }>> {
  return changeList(householdId, tripId, async (tx, groceryListId) => {
    const item = await tx.groceryItem.findFirst({ where: { id: itemId, groceryListId } })
    if (!item) return notFound('Item')
    const deleted = item.origin === 'MANUAL'
    if (deleted) await tx.groceryItem.delete({ where: { id: itemId } })
    else await tx.groceryItem.update({ where: { id: itemId }, data: { isHidden: true } })
    return ok({ deleted })
  })
}
