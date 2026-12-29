/** Trips made through the API, and reads of the test database. */
import type { APIRequestContext } from '@playwright/test'
import type { GroceryItem, PrismaClient, ShoppingTrip } from '@prisma/client'
import { orderSections, sortItems } from '@/lib/trips/section-order'
import { ALL_SECTIONS } from '@/lib/trips/types'
import { HOUSEHOLD_ID } from '../support/seed-data'
import { expect } from './test'

/** A trip under review, made from pasted text. Returns its id. */
export async function createTrip(request: APIRequestContext, text: string): Promise<string> {
  const response = await request.post('/api/trips', { data: { text } })
  expect(response.status(), 'create trip').toBe(201)
  return (await response.json()).id
}

/** An active trip with its list; an earlier one is finished. Returns its id. */
export async function buildTrip(request: APIRequestContext, text: string): Promise<string> {
  const id = await createTrip(request, text)
  const response = await request.post(`/api/trips/${id}/build`, { data: { confirmFinishActive: true } })
  expect(response.status(), 'build trip').toBe(200)
  return id
}

export async function finishTrip(request: APIRequestContext, id: string): Promise<void> {
  const response = await request.patch(`/api/trips/${id}`, { data: { action: 'finish' } })
  expect(response.status(), 'finish trip').toBe(200)
}

export const trip = (db: PrismaClient, id: string): Promise<ShoppingTrip> =>
  db.shoppingTrip.findUniqueOrThrow({ where: { id } })

export const tripStatus = async (db: PrismaClient, id: string) => (await trip(db, id)).status

/** Every row of the active trip's list, or of the given trip's. */
export const items = (db: PrismaClient, tripId?: string): Promise<GroceryItem[]> =>
  db.groceryItem.findMany({
    where: { groceryList: { trip: tripId ? { id: tripId } : { status: 'ACTIVE' } } },
    orderBy: { createdAt: 'asc' },
  })

/** The one row whose name matches. A string matches the whole name, in any case. */
export async function item(db: PrismaClient, name: string | RegExp, tripId?: string): Promise<GroceryItem> {
  const all = await items(db, tripId)
  const found = all.filter(row =>
    typeof name === 'string' ? row.name.toLowerCase() === name.toLowerCase() : name.test(row.name))
  expect(found.map(row => row.name), `one item named ${name} among ${all.map(row => row.name)}`).toHaveLength(1)
  return found[0]
}

export const itemById = (db: PrismaClient, id: string): Promise<GroceryItem> =>
  db.groceryItem.findUniqueOrThrow({ where: { id } })

/** Whether a row belongs to the list itself, not hidden, excluded or waiting under "Check you have". */
export const isOnList = (row: GroceryItem): boolean =>
  !row.isHidden && !row.isStaple && row.stockCheck !== 'PENDING' && row.stockCheck !== 'HAVE'

/** The active list in the order the screen has to show it. */
export async function listInOrder(db: PrismaClient): Promise<GroceryItem[]> {
  const settings = await db.mealSettings.findUnique({ where: { householdId: HOUSEHOLD_ID } })
  return sortItems((await items(db)).filter(isOnList), orderSections(settings?.sectionOrder ?? [], ALL_SECTIONS))
}
