import type { SimpleMeal, StoreSection, UniversalItem } from '@prisma/client'
import { suggestSection } from '@/lib/ai/grocery-generator'
import prisma from '@/lib/db'
import { normalizeName } from '../similarity'
import type { NormalizedIngredient } from '../types'
import { canonicalizeUnit } from '../units'
import {
  changeHousehold, checkItemFields, invalid, notFound, ok, readIngredients, SimpleMealSchema, toJson,
  type Db, type Failure, type Result, type SimpleMealInput,
} from './common'
import { syncUniversalRows } from './list'

// ───────────────────────── Universal items ─────────────────────────

/** Unbought items, or all of them, oldest first. */
export function listUniversalItems(
  householdId: string,
  opts: { includeBought?: boolean } = {}
): Promise<UniversalItem[]> {
  return prisma.universalItem.findMany({
    where: { householdId, ...(opts.includeBought ? {} : { boughtAt: null }) },
    orderBy: { createdAt: 'asc' },
  })
}

export interface UniversalItemInput {
  name: string
  quantity?: number | null
  unit?: string | null
  /** Left out: a guess from the name. */
  section?: StoreSection
}

/** Add an item to the universal list and to the active trip. */
export async function createUniversalItem(householdId: string, input: UniversalItemInput): Promise<Result<UniversalItem>> {
  const problem = checkItemFields(input)
  if (problem) return invalid(problem)
  const name = input.name.trim()
  return changeHousehold(householdId, async tx => {
    const item = await tx.universalItem.create({
      data: {
        householdId,
        name,
        quantity: input.quantity ?? null,
        unit: canonicalizeUnit(input.unit),
        section: input.section ?? suggestSection(name),
      },
    })
    await syncUniversalRows(tx, householdId)
    return ok(item)
  })
}

/** Change an item, or mark it bought or not bought, here and on the active trip. */
export async function updateUniversalItem(
  householdId: string,
  itemId: string,
  input: Partial<UniversalItemInput> & { isBought?: boolean }
): Promise<Result<UniversalItem>> {
  const problem = checkItemFields(input)
  if (problem) return invalid(problem)
  return changeHousehold(householdId, async tx => {
    const item = await tx.universalItem.findFirst({ where: { id: itemId, householdId } })
    if (!item) return notFound('Universal item')
    let bought = {}
    if (input.isBought !== undefined && input.isBought !== (item.boughtAt !== null)) {
      const active = await tx.shoppingTrip.findFirst({ where: { householdId, status: 'ACTIVE' } })
      bought = input.isBought
        ? { boughtAt: new Date(), boughtOnTripId: active?.id ?? null }
        : { boughtAt: null, boughtOnTripId: null }
    }
    const updated = await tx.universalItem.update({
      where: { id: itemId },
      data: {
        name: input.name?.trim(),
        quantity: input.quantity,
        unit: input.unit === undefined ? undefined : canonicalizeUnit(input.unit),
        section: input.section,
        ...bought,
      },
    })
    await syncUniversalRows(tx, householdId)
    return ok(updated)
  })
}

export function deleteUniversalItem(householdId: string, itemId: string): Promise<Result<null>> {
  return changeHousehold(householdId, async tx => {
    const { count } = await tx.universalItem.deleteMany({ where: { id: itemId, householdId } })
    if (count === 0) return notFound('Universal item')
    await syncUniversalRows(tx, householdId)
    // The snapshot has to notice. Without an active trip to touch, the deleted row leaves no trace.
    await tx.mealSettings.upsert({
      where: { householdId },
      create: { householdId },
      update: { updatedAt: new Date() },
    })
    return ok(null)
  })
}

// ───────────────────────── Simple meals ─────────────────────────

export interface SimpleMealView {
  id: string
  name: string
  servings: number
  ingredients: NormalizedIngredient[]
}

const viewMeal = ({ id, name, servings, ingredients }: SimpleMeal): SimpleMealView => ({
  id, name, servings, ingredients: readIngredients(ingredients) ?? [],
})

export async function listSimpleMeals(householdId: string): Promise<SimpleMealView[]> {
  return (await prisma.simpleMeal.findMany({ where: { householdId }, orderBy: { name: 'asc' } })).map(viewMeal)
}

async function checkMealName(tx: Db, householdId: string, name: string, ownId?: string): Promise<Failure | null> {
  const normalizedName = normalizeName(name)
  if (!normalizedName) return invalid('Name is required')
  const same = await tx.simpleMeal.findFirst({ where: { householdId, normalizedName } })
  return same && same.id !== ownId ? invalid(`A simple meal named "${same.name}" already exists`) : null
}

const MEAL_INVALID = 'A simple meal needs a name, at least one ingredient, and 1 to 100 servings'

export async function createSimpleMeal(householdId: string, input: SimpleMealInput): Promise<Result<SimpleMealView>> {
  const meal = SimpleMealSchema.safeParse(input).data
  if (!meal) return invalid(MEAL_INVALID)
  const { name, servings, ingredients } = meal
  return changeHousehold(householdId, async tx => {
    const failure = await checkMealName(tx, householdId, name)
    return failure ?? ok(viewMeal(await tx.simpleMeal.create({
      data: { householdId, name, normalizedName: normalizeName(name), servings, ingredients: toJson(ingredients) },
    })))
  })
}

/** Trips already using the meal pick up the change on their next rebuild. */
export async function updateSimpleMeal(
  householdId: string,
  mealId: string,
  input: Partial<SimpleMealInput>
): Promise<Result<SimpleMealView>> {
  return changeHousehold(householdId, async (tx): Promise<Result<SimpleMealView>> => {
    const current = await tx.simpleMeal.findFirst({ where: { id: mealId, householdId } })
    if (!current) return notFound('Simple meal')
    const meal = SimpleMealSchema.safeParse({
      name: input.name ?? current.name,
      servings: input.servings ?? current.servings,
      ingredients: input.ingredients ?? current.ingredients,
    }).data
    if (!meal) return invalid(MEAL_INVALID)
    const { name, servings, ingredients } = meal
    const failure = await checkMealName(tx, householdId, name, mealId)
    return failure ?? ok(viewMeal(await tx.simpleMeal.update({
      where: { id: mealId },
      data: { name, normalizedName: normalizeName(name), servings, ingredients: toJson(ingredients) },
    })))
  })
}

/** Refused while the active trip uses the meal: its ingredients would drop off the list. */
export function deleteSimpleMeal(householdId: string, mealId: string): Promise<Result<null>> {
  return changeHousehold(householdId, async (tx): Promise<Result<null>> => {
    if (!(await tx.simpleMeal.findFirst({ where: { id: mealId, householdId } }))) return notFound('Simple meal')
    const inUse = await tx.tripRecipe.findFirst({
      where: { simpleMealId: mealId, status: 'MATCHED', trip: { householdId, status: 'ACTIVE' } },
    })
    if (inUse) return invalid('The active trip uses this simple meal')
    await tx.simpleMeal.delete({ where: { id: mealId } })
    return ok(null)
  })
}
