import type { GroceryItem } from '@prisma/client'
import { rootOf } from '../leftovers'
import { rowFood } from '../source-key'
import { readSources, type Db } from './common'

/** How the recipes, or the user, wrote an item. */
export function wordingsOf(row: GroceryItem): string[] {
  const sources = readSources(row.sources) ?? []
  return sources.length > 0 ? [...new Set(sources.map(source => source.line ?? source.name))] : [row.name]
}

/** Check a row off, or take that back, on the universal list too. */
export async function setChecked(
  tx: Db, householdId: string, tripId: string, row: GroceryItem, isChecked: boolean, userId: string | null
): Promise<void> {
  if (row.isChecked === isChecked) return
  await tx.groceryItem.update({ where: { id: row.id }, data: { isChecked, checkedByUserId: isChecked ? userId : null } })
  if (row.universalItemId) {
    await tx.universalItem.updateMany({
      where: { id: row.universalItemId, householdId },
      data: isChecked ? { boughtAt: new Date(), boughtOnTripId: tripId } : { boughtAt: null, boughtOnTripId: null },
    })
  }
}

/** The rows merged into a row are bought with it. */
export async function checkMerged(
  tx: Db, householdId: string, tripId: string, item: GroceryItem, isChecked: boolean, userId: string | null
): Promise<void> {
  const rows = await tx.groceryItem.findMany({ where: { groceryListId: item.groceryListId } })
  for (const row of rows) {
    if (row.id !== item.id && rootOf(rows, row).id === item.id) {
      await setChecked(tx, householdId, tripId, row, isChecked, userId)
    }
  }
}

/** Merge again what was merged for this trip only, when a recipe left and came back and its row is new. */
export async function restoreMerges(
  tx: Db, householdId: string, tripId: string, groceryListId: string, synonyms: ReadonlyMap<string, string>
): Promise<void> {
  const choices = await tx.itemMergeChoice.findMany({
    where: { householdId, tripId, decision: 'MERGE', isAlways: false, undoneAt: null },
  })
  if (choices.length === 0) return
  const rows = await tx.groceryItem.findMany({ where: { groceryListId } })
  for (const choice of choices) {
    if (choice.fromKey === choice.toKey) continue
    const child = rows.find(row => row.id === choice.itemId) ?? rows.find(row => rowFood(row, synonyms) === choice.fromKey)
    const parent = rows.find(row => row.id === choice.intoItemId) ?? rows.find(row => rowFood(row, synonyms) === choice.toKey)
    if (!child || !parent || child.mergedIntoId !== null || rootOf(rows, parent).id === child.id) continue
    child.mergedIntoId = parent.id
    await tx.groceryItem.update({ where: { id: child.id }, data: { mergedIntoId: parent.id } })
    await tx.itemMergeChoice.update({ where: { id: choice.id }, data: { itemId: child.id, intoItemId: parent.id } })
  }
}
