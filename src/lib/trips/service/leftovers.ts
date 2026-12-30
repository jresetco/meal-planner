/** Saving what becomes of the unbought items when a trip is finished. */
import type { GroceryItem } from '@prisma/client'
import { listName } from '../food'
import { findLeftovers, matchAnswers, type LeftoverAnswer } from '../leftovers'
import { householdName, rowFood } from '../source-key'
import { canonicalizeUnit } from '../units'
import { checkItemFields, invalid, ok, type Db, type Result } from './common'
import { saveBuy, saveStaple } from './household-items'
import { changeItemIn } from './items'
import { loadSynonyms } from './loose'
import type { SavedRow } from './review-state'

export interface Settlement {
  /** Every leftover of the trip, each with its choice. */
  leftovers: LeftoverAnswer[]
  /** Who bought what turns out to be bought. */
  userId: string
  /** The same when the same request is sent again, because it got no answer. */
  finishId?: string
}

export interface Settled {
  /** Universal items that are new. */
  added: SavedRow[]
  /** Recurring buys that are new or on again. */
  buyIds: string[]
}

/**
 * Save the choices for the leftovers of the active trip, which is finished right
 * after in the same transaction. Refused when the leftovers aren't those the user
 * saw: the other shopper may have bought or added something meanwhile. The list
 * itself isn't built again.
 */
export async function settleLeftovers(
  tx: Db,
  householdId: string,
  trip: { id: string; groceryListId: string | null },
  { leftovers: answers, userId }: Settlement
): Promise<Result<Settled>> {
  for (const { shown } of answers) {
    const problem = shown && checkItemFields(shown)
    if (problem) return invalid(problem)
  }
  const rows = trip.groceryListId === null ? [] : await tx.groceryItem.findMany({ where: { groceryListId: trip.groceryListId } })
  const matched = matchAnswers(findLeftovers(rows), answers)
  if (!matched) {
    return {
      ok: false, reason: 'leftovers_changed',
      message: 'The items left on the list have changed. Check the choices and finish again.',
    }
  }

  const now = new Date()
  // First, so that what was bought is off the universal list when others are added to it.
  for (const { leftover: { item }, answer: { choice } } of matched) {
    if (choice !== 'BOUGHT') continue
    const stockCheck = item.stockCheck === 'NONE' ? undefined : 'NEED' as const
    const result = await changeItemIn(tx, householdId, trip.id, item, { isChecked: true, stockCheck }, userId, { madeAt: now })
    // Can't happen, and what is saved so far has to go with it.
    if (!result.ok) throw new Error(result.message)
  }

  const synonyms = await loadSynonyms(tx, householdId)
  const universal = await tx.universalItem.findMany({ where: { householdId, boughtAt: null } })
  const settled: Settled = { added: [], buyIds: [] }
  for (const { leftover: { item }, answer: { choice, shown } } of matched) {
    if (choice === 'UNIVERSAL') {
      // Hidden for this trip only, it is on the universal list already.
      const food = rowFood(item, synonyms)
      if (universal.some(other => listName(other.name, synonyms, other.unit) === food)) continue
      const created = await tx.universalItem.create({ data: { householdId, name: item.name, section: item.section, ...amountOf(item, shown) } })
      universal.push(created)
      settled.added.push({ id: created.id, updatedAt: created.updatedAt.toISOString() })
    } else if (choice === 'STAPLE') {
      await saveStaple(tx, householdId, householdName(item), synonyms)
    } else if (choice === 'RECURRING') {
      // Recipes say themselves how much they need; what was typed is what the household buys.
      const amount = item.sourceKey === null ? amountOf(item, shown) : undefined
      const id = await saveBuy(tx, householdId, householdName(item), synonyms, { section: item.section, amount })
      if (id) settled.buyIds.push(id)
    }
  }
  return ok(settled)
}

const amountOf = (item: GroceryItem, shown?: LeftoverAnswer['shown']) =>
  shown ? { quantity: shown.quantity, unit: canonicalizeUnit(shown.unit) } : { quantity: item.quantity, unit: item.unit }
