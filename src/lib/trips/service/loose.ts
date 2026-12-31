import { normalizeItemName } from '@/lib/ai/grocery-generator'
import { listName, readFood } from '../food'
import { addLooseItems, tickLooseItems, type LooseItem } from '../loose-items'
import type { Outline } from '../parse-lines'
import type { StoreSection } from '@/types'
import type { Db } from './common'

/**
 * Where the household keeps things, by name as saved and by food (`listName`):
 * names were saved before foods were recognized. The latest choice for a food wins.
 */
export async function loadSectionOverrides(
  tx: Db, householdId: string, synonyms: ReadonlyMap<string, string> = new Map()
): Promise<Map<string, StoreSection>> {
  const overrides = await tx.grocerySectionOverride.findMany({ where: { householdId }, orderBy: { updatedAt: 'asc' } })
  return new Map([
    ...overrides.map((o): [string, StoreSection] => [o.ingredientName, o.section]),
    ...overrides.map((o): [string, StoreSection] => [listName(o.ingredientName, synonyms), o.section]),
  ])
}

/**
 * Normalized name -> the name the household uses instead, for `listName`.
 * What it keeps as a thing of its own (bottled "lemon juice" among the staples or
 * regular buys) is a synonym of itself, so that it doesn't count as lemons.
 */
export async function loadSynonyms(tx: Db, householdId: string): Promise<Map<string, string>> {
  const [synonyms, staples, buys, universal] = await Promise.all([
    tx.ingredientSynonym.findMany({ where: { householdId } }),
    tx.pantryStaple.findMany({ where: { householdId, isActive: true } }),
    tx.recurringGroceryItem.findMany({ where: { householdId, isActive: true } }),
    tx.universalItem.findMany({ where: { householdId, boughtAt: null } }),
  ])
  const names = [...staples.map(s => s.ingredientName), ...buys.map(b => b.name), ...universal.map(u => u.name)]
  const ownFoods = names.map(name => readFood(name)).filter(food => food.own !== food.key)
  return new Map([
    ...ownFoods.map((food): [string, string] => [food.own, food.own]),
    ...synonyms.map((s): [string, string] => [normalizeItemName(s.fromName), s.toName]),
  ])
}

/** The trip's loose items with those of a pasted outline added. */
export async function collectLooseItems(
  tx: Db,
  householdId: string,
  existing: LooseItem[],
  outline: Outline
): Promise<LooseItem[]> {
  const recurring = await tx.recurringGroceryItem.findMany({ where: { householdId, isActive: true } })
  return addLooseItems(existing, outline, recurring, await loadSectionOverrides(tx, householdId))
}

/**
 * Save the RECURRING and UNIVERSAL items to the household's lists, reusing
 * entries of the same name. A recurring buy keeps its own section and amount;
 * those given for this trip are applied to the list by `writeDerivedItems`.
 * Returns the trip's ticked recurring buys.
 */
export async function saveLooseItems(
  tx: Db,
  householdId: string,
  recurringItemIds: string[],
  items: LooseItem[]
): Promise<string[]> {
  const saved: LooseItem[] = []
  // Includes buys that were switched off: their names are still taken.
  const buys = await tx.recurringGroceryItem.findMany({ where: { householdId } })
  const universal = await tx.universalItem.findMany({ where: { householdId, boughtAt: null } })
  for (const item of items) {
    const { name, section, quantity, unit } = item
    const key = normalizeItemName(name)
    const isSame = (other: { name: string }) => normalizeItemName(other.name) === key
    let { recurringItemId } = item
    if (item.disposition === 'RECURRING') {
      const buy = buys.find(b => b.id === recurringItemId) ?? buys.find(isSame)
      if (!buy) {
        recurringItemId = (await tx.recurringGroceryItem.create({ data: { householdId, name, section } })).id
      } else {
        recurringItemId = buy.id
        if (!buy.isActive) {
          await tx.recurringGroceryItem.update({ where: { id: buy.id }, data: { isActive: true } })
        }
      }
    } else if (item.disposition === 'UNIVERSAL') {
      const known = universal.find(isSame)
      if (!known) await tx.universalItem.create({ data: { householdId, name, section, quantity, unit } })
      else {
        const data = { ...(item.isSectionChosen && { section }), ...(quantity !== undefined && { quantity, unit }) }
        if (Object.keys(data).length > 0) await tx.universalItem.update({ where: { id: known.id }, data })
      }
    }
    saved.push({ ...item, recurringItemId })
  }
  return tickLooseItems(recurringItemIds, saved)
}

/** Put the TRIP_ONLY items on the trip's list, which must exist. */
export async function addTripOnlyItems(tx: Db, tripId: string, items: LooseItem[]): Promise<void> {
  const tripOnly = items.filter(item => item.disposition === 'TRIP_ONLY')
  if (tripOnly.length === 0) return
  const { groceryListId } = await tx.shoppingTrip.findFirstOrThrow({ where: { id: tripId } })
  if (groceryListId === null) throw new Error(`Trip ${tripId} has no grocery list`)
  await tx.groceryItem.createMany({
    data: tripOnly.map(({ name, section, quantity, unit }) => ({
      groceryListId, origin: 'MANUAL' as const, name, section, quantity, unit,
    })),
  })
}
