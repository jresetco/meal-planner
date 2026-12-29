import type { Prisma, PrismaClient } from '@prisma/client'
import { parseYield } from '@/lib/trips/yield'
import { HOUSEHOLD_ID, MEAL_PLAN, RECIPES, RECURRING, STAPLES, USER_ID } from './seed-data'

type Db = Prisma.TransactionClient

const DAY_MS = 24 * 60 * 60 * 1000

/** The id of a seeded row in a household; the default household uses the plain ids. */
export const seedId = (id: string, householdId = HOUSEHOLD_ID): string =>
  householdId === HOUSEHOLD_ID ? id : `${householdId}:${id}`

/** Add a household with all the seed data. */
export async function seedHousehold(db: Db, householdId = HOUSEHOLD_ID): Promise<void> {
  const id = (seeded: string) => seedId(seeded, householdId)
  await db.household.create({
    data: { id: householdId, name: 'Test Household', mealSettings: { create: { defaultServings: 2 } } },
  })
  await db.recipe.createMany({
    data: RECIPES.map(recipe => ({
      id: id(recipe.id),
      householdId,
      source: 'PAPRIKA' as const,
      paprikaId: id(`paprika-${recipe.id}`),
      name: recipe.name,
      // The same shape as the Paprika sync writes (src/lib/paprika/sync.ts).
      ingredients: recipe.ingredients.map(name => ({ name })),
      servings: parseYield(recipe.yieldText) ?? (parseInt(recipe.yieldText ?? '') || 2),
      yieldText: recipe.yieldText,
      instructions: 'Cook everything until done.',
      categories: recipe.categories,
      rating: 4,
    })),
  })
  await db.recurringGroceryItem.createMany({
    data: RECURRING.map(buy => ({ ...buy, id: id(buy.id), householdId })),
  })
  await db.pantryStaple.createMany({ data: STAPLES.map(staple => ({ ...staple, householdId })) })
  await db.mealPlan.create({
    data: {
      id: id(MEAL_PLAN.id),
      householdId,
      name: MEAL_PLAN.name,
      startDate: MEAL_PLAN.startDate,
      endDate: MEAL_PLAN.endDate,
      status: 'ACTIVE',
      plannedMeals: {
        create: MEAL_PLAN.dinners.map((dinner, day) => ({
          date: new Date(MEAL_PLAN.startDate.getTime() + day * DAY_MS),
          mealType: 'DINNER' as const,
          recipeId: id(dinner),
        })),
      },
      groceryList: { create: { items: { create: MEAL_PLAN.groceries } } },
    },
  })
}

/** Only the default user, whom a session belongs to until its owner signs in with a link or code. */
async function seedUser(db: Db): Promise<void> {
  await db.user.deleteMany({ where: { id: { not: USER_ID } } })
  await db.user.upsert({
    where: { id: USER_ID },
    create: { id: USER_ID, email: 'user@mealplanner.local', name: 'Default User', householdId: HOUSEHOLD_ID },
    update: { householdId: HOUSEHOLD_ID },
  })
}

/**
 * Put the default household back to the seed data, in one step: the running
 * app sees either the old state or the new one.
 */
export async function resetHousehold(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction(async tx => {
    // Waits for a change the app is still making (see `changeHousehold`).
    await tx.$executeRaw`SELECT 1 FROM "Household" WHERE id = ${HOUSEHOLD_ID} FOR UPDATE`
    // Trip lists don't name a household; everything else is deleted along with it.
    await tx.$executeRaw`
      DELETE FROM "GroceryList" WHERE id IN (
        SELECT "groceryListId" FROM "ShoppingTrip" WHERE "householdId" = ${HOUSEHOLD_ID}
      )`
    await tx.$executeRaw`DELETE FROM "Household" WHERE id = ${HOUSEHOLD_ID}`
    await seedHousehold(tx)
    await seedUser(tx)
    await tx.signInChallenge.deleteMany()
    await tx.signInLimit.deleteMany()
  },{ timeout: 15_000 })
}
