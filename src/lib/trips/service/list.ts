import { normalizeItemName } from '@/lib/ai/grocery-generator'
import prisma from '@/lib/db'
import { Prisma, type Recipe, type SimpleMeal, type TripRecipe } from '@prisma/client'
import { buildUniversalItems, deriveItems } from '../compose'
import { listName } from '../food'
import { contentHash, normalizeIngredients, withLines, type AiNormalize } from '../ingredients'
import type { Contribution } from '../merge'
import { reconcileDerivedItems, type CarriedState, type ExistingItem } from '../reconcile'
import { scaleIngredients, scaleRecipe } from '../scale'
import { normalizeName } from '../similarity'
import type { ListItemDraft, NormalizedIngredient } from '../types'
import {
  findTrip, isReady, lineExtras, readDraft, readIngredients, readLooseItems, readOutcomeMemory, readSources, toJson, touchTrip,
  type Db,
} from './common'
import { loadSectionOverrides, loadSynonyms } from './loose'
import { restoreMerges } from './merge-rows'

interface Normalized {
  /** Content hash of the recipe ingredients these were read from. */
  hash: string
  /** Not scaled. */
  ingredients: NormalizedIngredient[]
}

/** Normalized ingredients by recipe id. */
export type RecipeIngredients = Map<string, Normalized>

type StoredLine = Pick<TripRecipe, 'recipeId' | 'normalizedHash' | 'normalizedIngredients'>

/**
 * What the trip already uses for a recipe, or null when the recipe changed
 * since. Another normalization could name an ingredient differently, and the
 * list would lose the user's check-offs and edits on it.
 */
function findStored(lines: StoredLine[], recipeId: string, hash: string): Normalized | null {
  for (const line of lines) {
    if (line.recipeId !== recipeId || line.normalizedHash !== hash) continue
    const ingredients = readIngredients(line.normalizedIngredients)
    if (ingredients) return { hash, ingredients }
  }
  return null
}

/**
 * Normalize the ingredients of the trip's recipes and of `newRecipeIds`, unless
 * the trip or the cache already has them. Call it before opening a transaction:
 * it may wait for the AI.
 */
export async function loadRecipeIngredients(
  householdId: string,
  lines: StoredLine[],
  newRecipeIds: (string | null)[],
  aiNormalize?: AiNormalize
): Promise<RecipeIngredients> {
  const ids = [...new Set([...lines.map(line => line.recipeId), ...newRecipeIds].filter(id => id !== null))]
  if (ids.length === 0) return new Map()
  const recipes = await prisma.recipe.findMany({
    where: { id: { in: ids }, householdId },
    include: { ingredientCache: true },
  })
  const entries = await Promise.all(
    recipes.map(async ({ id, ingredients, ingredientCache }): Promise<[string, Normalized]> => {
      const hash = contentHash(ingredients)
      const stored = findStored(lines, id, hash)
      if (stored) return [id, stored]
      const cached = ingredientCache?.contentHash === hash ? readIngredients(ingredientCache.items) : null
      if (cached) return [id, { hash, ingredients: cached }]

      const result = await normalizeIngredients(ingredients, { aiNormalize })
      if (result.cacheable) {
        const data = { contentHash: hash, items: toJson(result.ingredients) }
        await prisma.recipeIngredientCache.upsert({
          where: { recipeId: id },
          create: { recipeId: id, ...data },
          update: data,
        })
      }
      return [id, { hash, ingredients: result.ingredients }]
    })
  )
  return new Map(entries)
}

/**
 * A recipe's ingredients as the trip or the cache has them, else as the parser
 * reads them. Never waits for the AI, so it can be used for display.
 */
export async function knownIngredients(
  lines: StoredLine[],
  { id, ingredients, ingredientCache }: Recipe & { ingredientCache: { contentHash: string; items: unknown } | null }
): Promise<Normalized> {
  const hash = contentHash(ingredients)
  const cached = ingredientCache?.contentHash === hash ? readIngredients(ingredientCache.items) : null
  return findStored(lines, id, hash) ??
    { hash, ingredients: cached ?? (await normalizeIngredients(ingredients)).ingredients }
}

type LineWithMeal = TripRecipe & { recipe: Recipe | null; simpleMeal: SimpleMeal | null }

/**
 * Everything a line would put on the list, scaled, before leaving out what the
 * user excluded. Null while the line isn't ready. A draft is the line's own
 * version of its meal, so it goes before a saved one.
 */
export function lineIngredients(
  line: LineWithMeal,
  recipeIngredients: NormalizedIngredient[]
): { mealName: string; ingredients: NormalizedIngredient[] } | null {
  if (!isReady(line)) return null
  const { recipe, simpleMeal, servings } = line
  if (recipe) {
    return {
      mealName: recipe.name,
      ingredients: [...scaleRecipe(recipeIngredients, servings, recipe), ...lineExtras(line)],
    }
  }
  const meal = readDraft(line.draftSimpleMeal) ?? simpleMeal
  if (!meal) return null
  const ingredients = readIngredients(meal.ingredients) ?? []
  return {
    mealName: meal.name,
    ingredients: [...scaleIngredients(ingredients, servings, meal.servings), ...lineExtras(line, ingredients)],
  }
}

export const isExcluded = (line: { excludedIngredients: string[] }, name: string): boolean =>
  line.excludedIngredients.includes(normalizeItemName(name))

/**
 * Save the trip's drafted simple meals, one per name, and link their lines to
 * them. A draft that isn't to be saved stays on its line, for this trip only.
 */
async function saveDrafts(tx: Db, householdId: string, tripId: string): Promise<void> {
  const trip = await findTrip(tx, householdId, tripId)
  const drafts = (trip?.recipes ?? []).flatMap(line => {
    const draft = isReady(line) ? readDraft(line.draftSimpleMeal) : null
    return draft ? [{ line, draft, normalizedName: normalizeName(draft.name) }] : []
  })
  const unsaved = new Set(drafts.filter(d => !d.line.saveSimpleMeal).map(d => d.normalizedName))
  const mealIds = new Map<string, string>()
  for (const { line, draft, normalizedName } of drafts) {
    if (unsaved.has(normalizedName)) continue
    let simpleMealId = mealIds.get(normalizedName)
    if (simpleMealId === undefined) {
      const data = { name: draft.name, servings: draft.servings, ingredients: toJson(draft.ingredients) }
      const meal = await tx.simpleMeal.upsert({
        where: { householdId_normalizedName: { householdId, normalizedName } },
        create: { householdId, normalizedName, ...data },
        update: data,
      })
      simpleMealId = meal.id
      mealIds.set(normalizedName, simpleMealId)
    }
    await tx.tripRecipe.update({
      where: { id: line.id },
      data: {
        simpleMealId,
        draftSimpleMeal: Prisma.DbNull,
        // Items that became the meal's ingredients are its own from now on.
        ...(lineExtras(line, draft.ingredients).length === 0 && {
          outcomeMemory: toJson({ ...readOutcomeMemory(line.outcomeMemory), ignoreExtras: true }),
        }),
      },
    })
  }
}

/**
 * The trip's matched lines as scaled contributions to the merge. Records on
 * each recipe line which normalized ingredients the trip uses.
 */
async function loadContributions(
  tx: Db,
  householdId: string,
  tripId: string,
  prepared: RecipeIngredients
): Promise<Contribution[]> {
  const lines = await tx.tripRecipe.findMany({
    where: { tripId, trip: { householdId } },
    include: { recipe: true, simpleMeal: true },
    orderBy: { position: 'asc' },
  })
  const contributions: Contribution[] = []
  for (const line of lines) {
    const { recipe } = line
    let recipeIngredients: NormalizedIngredient[] = []
    if (recipe && isReady(line)) {
      const hash = contentHash(recipe.ingredients)
      // Stored ones come first: another change may have stored them after `prepared` was made.
      // Neither exists only when the line changed after that.
      const normalized = findStored(lines, recipe.id, hash) ?? prepared.get(recipe.id) ??
        { hash, ingredients: (await normalizeIngredients(recipe.ingredients)).ingredients }
      if (line.normalizedHash !== normalized.hash) {
        await tx.tripRecipe.update({
          where: { id: line.id },
          data: { normalizedHash: normalized.hash, normalizedIngredients: toJson(normalized.ingredients) },
        })
      }
      recipeIngredients = withLines(normalized.ingredients, recipe.ingredients)
    }
    const meal = lineIngredients(line, recipeIngredients)
    if (!meal) continue
    contributions.push({
      recipeName: meal.mealName,
      origin: 'RECIPE',
      ingredients: meal.ingredients.filter(ing => !isExcluded(line, ing.name)),
    })
  }
  return contributions
}

function rowData(
  groceryListId: string,
  item: Omit<ListItemDraft, 'universalItemId'> & { universalItemId?: string | null; carried?: CarriedState }
) {
  return {
    groceryListId,
    origin: item.origin,
    sourceKey: item.sourceKey,
    name: item.name,
    quantity: item.quantity,
    unit: item.unit,
    section: item.section,
    mealNames: item.mealNames,
    isOptional: item.isOptional,
    isStaple: item.isStaple,
    stockCheck: item.stockCheck,
    ...(item.origin !== 'UNIVERSAL' && { derivedQuantity: item.quantity, derivedUnit: item.unit }),
    universalItemId: item.universalItemId ?? null,
    ...(item.sources && { sources: toJson(item.sources) }),
    ...item.carried,
  }
}

/**
 * Bring a trip's list in line with its recipes, servings and ticked recurring
 * buys, creating the list when there is none. Manual and universal items are
 * left alone, and so is everything the user changed on derived items.
 */
export async function writeDerivedItems(
  tx: Db,
  householdId: string,
  tripId: string,
  prepared: RecipeIngredients
): Promise<void> {
  await saveDrafts(tx, householdId, tripId)
  const trip = await findTrip(tx, householdId, tripId)
  if (!trip) return

  const recipes = await loadContributions(tx, householdId, tripId, prepared)
  const buys = await tx.recurringGroceryItem.findMany({
    where: { householdId, id: { in: trip.recurringItemIds } },
    orderBy: { name: 'asc' },
  })
  const pastedBuys = readLooseItems(trip.looseItems).filter(item => item.disposition === 'RECURRING')
  // An amount pasted for this trip goes before the saved one.
  const recurring = buys.map(buy => {
    const pasted = pastedBuys.find(item =>
      item.recurringItemId === buy.id || normalizeItemName(item.name) === normalizeItemName(buy.name))
    return pasted?.quantity === undefined ? buy : { ...buy, quantity: pasted.quantity, unit: pasted.unit ?? null }
  })
  const staples = await tx.pantryStaple.findMany({ where: { householdId, isActive: true } })
  const synonyms = await loadSynonyms(tx, householdId)
  const sectionOverrides = await loadSectionOverrides(tx, householdId, synonyms)
  // Sections chosen for this trip win on its list, without changing what the household saved.
  for (const item of pastedBuys) {
    if (!item.isSectionChosen) continue
    sectionOverrides.set(listName(item.name, synonyms), item.section)
  }
  const derived = deriveItems(recipes, recurring, {
    synonyms,
    sectionOverrides,
    staples,
  })

  let listId = trip.groceryListId
  if (listId === null) {
    listId = (await tx.groceryList.create({ data: {} })).id
    await tx.shoppingTrip.update({ where: { id: tripId }, data: { groceryListId: listId } })
  }
  const rows = await tx.groceryItem.findMany({
    where: { groceryListId: listId, origin: { in: ['RECIPE', 'RECURRING'] } },
    orderBy: { createdAt: 'asc' },
  })
  const existing = rows.map(row => ({ ...row, sources: readSources(row.sources) }) as ExistingItem)
  const { create, update, remove, replacedBy } = reconcileDerivedItems(existing, derived, synonyms)
  // What was merged into a row that is now part of another follows it there.
  for (const [id, keeperId] of replacedBy) {
    await tx.groceryItem.updateMany({ where: { groceryListId: listId, mergedIntoId: id }, data: { mergedIntoId: keeperId } })
  }
  if (remove.length > 0) await tx.groceryItem.deleteMany({ where: { groceryListId: listId, id: { in: remove } } })
  for (const { id, data: { sources, ...data } } of update) {
    await tx.groceryItem.update({ where: { id }, data: { ...data, ...(sources && { sources: toJson(sources) }) } })
  }
  if (create.length > 0) {
    await tx.groceryItem.createMany({ data: create.map(item => rowData(listId, item)) })
  }
  await restoreMerges(tx, householdId, tripId, listId, synonyms)
  await touchTrip(tx, tripId)
}

/**
 * Make the active trip's universal rows mirror the household's universal
 * items: add missing unbought ones, copy changes, and drop rows whose item was
 * deleted or bought on another trip. Rows already checked off stay as a record.
 */
export async function syncUniversalRows(tx: Db, householdId: string): Promise<void> {
  const trip = await tx.shoppingTrip.findFirst({ where: { householdId, status: 'ACTIVE' } })
  if (!trip?.groceryListId) return
  const { id: tripId, groceryListId } = trip

  const items = await tx.universalItem.findMany({ where: { householdId }, orderBy: { createdAt: 'asc' } })
  const byId = new Map(items.map(item => [item.id, item]))
  const rows = await tx.groceryItem.findMany({ where: { groceryListId, origin: 'UNIVERSAL' } })
  for (const row of rows) {
    const item = row.universalItemId === null ? undefined : byId.get(row.universalItemId)
    const isBought = item?.boughtAt != null
    if (!item || (isBought && item.boughtOnTripId !== tripId)) {
      if (!row.isChecked) await tx.groceryItem.delete({ where: { id: row.id } })
      continue
    }
    const { name, quantity, unit, section } = item
    if (
      row.name === name && row.quantity === quantity && row.unit === unit &&
      row.section === section && row.isChecked === isBought
    ) continue
    await tx.groceryItem.update({
      where: { id: row.id },
      data: {
        name, quantity, unit, section, isChecked: isBought, ...(isBought ? {} : { checkedByUserId: null }),
        ...(row.isChecked !== isBought && { checkChangedAt: new Date(), checkChangedOn: null }),
      },
    })
  }

  const onList = rows.flatMap(row => row.universalItemId ?? [])
  const missing = buildUniversalItems(items, onList)
  if (missing.length > 0) {
    await tx.groceryItem.createMany({ data: missing.map(item => rowData(groceryListId, item)) })
  }
  await touchTrip(tx, tripId)
}
