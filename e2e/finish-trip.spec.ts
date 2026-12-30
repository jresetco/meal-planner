import type { APIRequestContext, Page } from '@playwright/test'
import type { PrismaClient } from '@prisma/client'
import { HOUSEHOLD_ID } from './support/seed-data'
import { buildTrip, createTrip, finishTrip, item, itemById, items, tripStatus } from './pages/data'
import { box, capture, expect, PHONE, test } from './pages/phone'
import { checkbox, expectNoSidewaysScroll, openList } from './pages/screens'

test.use(PHONE)

const dialog = (page: Page) => page.getByTestId('leftovers-dialog')
const choice = (page: Page, id: string) => page.getByTestId(`leftover-choice-${id}`)
const confirm = (page: Page) => page.getByTestId('confirm-finish-btn')

/** Baked Ziti with two typed items, a universal one and one that is bought. */
async function shoppingTrip(request: APIRequestContext, db: PrismaClient) {
  await db.universalItem.create({ data: { householdId: HOUSEHOLD_ID, name: 'Light bulbs', section: 'OTHER' } })
  const tripId = await buildTrip(request, 'Baked Ziti')
  for (const data of [{ name: 'Birthday candles', quantity: 2 }, { name: 'Oat milk' }]) {
    expect((await request.post(`/api/trips/${tripId}/items`, { data })).status()).toBe(201)
  }
  const ids = Object.fromEntries((await items(db)).map(({ name, id }) => [name.toLowerCase(), id]))
  await request.patch(`/api/trips/${tripId}/items/${ids.eggs}`, { data: { isChecked: true } })
  return { tripId, ids }
}
const universalNames = async (db: PrismaClient) =>
  (await db.universalItem.findMany({ where: { boughtAt: null }, orderBy: { name: 'asc' } })).map(({ name }) => name)

test('each unbought item gets a choice, saved with the finish', async ({ page, request, db }, info) => {
  const { tripId, ids } = await shoppingTrip(request, db)
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  await expect(dialog(page)).toContainText("items weren't bought")
  await expect(choice(page, ids.eggs)).toHaveCount(0)
  await expect(choice(page, ids.ricotta)).toHaveValue('LEAVE_OFF')
  await expect(choice(page, ids['birthday candles'])).toHaveValue('UNIVERSAL')
  await expect(choice(page, ids['light bulbs'])).toHaveValue('KEEP')
  await expect(choice(page, ids['light bulbs']).locator('option')).toHaveText(['Keep for next trip', 'I bought it'])
  await capture(page, info, 'finish-choices')

  await choice(page, ids.ricotta).selectOption('I bought it')
  await choice(page, ids['oat milk']).selectOption('Add to recurring buys')
  await expect(page.getByTestId('leftovers-all').locator('option:checked')).toHaveText('Different choices')
  await choice(page, ids['light bulbs']).scrollIntoViewIfNeeded()
  await expect(confirm(page)).toBeInViewport()
  await capture(page, info, 'finish-choices-scrolled')
  await confirm(page).tap()
  await expect(page.getByTestId('history-trip-0')).toBeVisible()

  expect(await tripStatus(db, tripId)).toBe('FINISHED')
  expect((await itemById(db, ids.ricotta)).isChecked).toBe(true)
  expect(await universalNames(db)).toEqual(['Birthday candles', 'Light bulbs'])
  expect(await db.recurringGroceryItem.count({ where: { name: 'Oat milk', isActive: true } })).toBe(1)

  // Reopened, the candles are back on the trip only.
  await page.getByTestId('reopen-trip-0').tap()
  await expect.poll(() => tripStatus(db, tripId)).toBe('ACTIVE')
  expect(await universalNames(db)).toEqual(['Light bulbs'])
  await openList(page, tripId)
  await expect(checkbox(page, ids.ricotta)).toBeChecked()
  await expect(checkbox(page, ids['birthday candles'])).not.toBeChecked()
})

test('a staple to check first is only taken off the check on its own row', async ({ page, request, db }) => {
  const { tripId, ids } = await shoppingTrip(request, db)
  await db.groceryItem.update({ where: { id: ids.ricotta }, data: { stockCheck: 'NEED' } })
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  await page.getByTestId('leftovers-all').selectOption('Add to pantry staples')
  await expect(choice(page, ids['oat milk'])).toHaveValue('STAPLE')
  await expect(choice(page, ids.ricotta)).toHaveValue('LEAVE_OFF')
  await choice(page, ids.ricotta).selectOption('Always have it, stop asking')
  await expect(choice(page, ids.ricotta)).toHaveValue('STAPLE')
})

test('one control sets all, where an item can have that choice', async ({ page, request, db }) => {
  const { tripId, ids } = await shoppingTrip(request, db)
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  const all = page.getByTestId('leftovers-all')
  await all.selectOption('Add to universal list')
  await expect(choice(page, ids.ricotta)).toHaveValue('UNIVERSAL')
  await expect(choice(page, ids['light bulbs'])).toHaveValue('KEEP')
  await all.selectOption('As suggested')
  await expect(choice(page, ids.ricotta)).toHaveValue('LEAVE_OFF')
  await all.selectOption('I bought it')
  await expect(choice(page, ids['light bulbs'])).toHaveValue('BOUGHT')
  await confirm(page).tap()
  await expect(page.getByTestId('history-trip-0')).toBeVisible()
  expect(await universalNames(db)).toEqual([])
  expect((await items(db, tripId)).filter(row => !row.isChecked && !row.isStaple).map(row => row.name)).toEqual([])
})

test('without unbought items it asks as before', async ({ page, request, db }) => {
  const tripId = await buildTrip(request, 'Baked Ziti')
  for (const { id } of await items(db)) {
    await request.patch(`/api/trips/${tripId}/items/${id}`, { data: { isChecked: true } })
  }
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  await expect(page.getByRole('dialog')).toContainText('Universal items carry over.')
  await expect(dialog(page)).toHaveCount(0)
  await confirm(page).tap()
  await expect.poll(() => tripStatus(db, tripId)).toBe('FINISHED')
})

test('what the other shopper changes shows at once or when finishing, and the choices stay', async ({
  page, partner, request, db, expectedErrors,
}, info) => {
  expectedErrors.push(/\/api\/trips\/active.* 500/, /\/api\/trips\/[^/]+ .*409/)
  const { tripId, ids } = await shoppingTrip(request, db)
  await Promise.all([openList(page, tripId), openList(partner, tripId)])
  await page.getByTestId('finish-trip-btn').tap()
  await choice(page, ids['oat milk']).selectOption('Add to pantry staples')
  await checkbox(partner, ids['birthday candles']).tap()
  await expect(choice(page, ids['birthday candles'])).toHaveCount(0, { timeout: 15_000 })
  await expect(choice(page, ids['oat milk'])).toHaveValue('STAPLE')

  // This phone no longer hears of changes, so the server finds out.
  await page.route('**/api/trips/active**', route => route.fulfill({ status: 500, json: { error: 'Test failure' } }))
  await checkbox(partner, ids.ricotta).tap()
  await expect.poll(async () => (await itemById(db, ids.ricotta)).isChecked).toBe(true)
  await confirm(page).tap()
  await expect(dialog(page)).toContainText('The items left on the list have changed.')
  await expect(choice(page, ids.ricotta)).toHaveCount(0)
  await expect(choice(page, ids['oat milk'])).toHaveValue('STAPLE')
  await capture(page, info, 'finish-items-changed')
  expect(await tripStatus(db, tripId)).toBe('ACTIVE')
  expect(await db.pantryStaple.count({ where: { ingredientName: 'oat milk' } })).toBe(0)

  await confirm(page).tap()
  await expect(page.getByTestId('history-trip-0')).toBeVisible()
  expect(await db.pantryStaple.count({ where: { ingredientName: 'oat milk' } })).toBe(1)
})

test('says when the other shopper finished first, and that the choices were not saved', async ({
  page, request, db, expectedErrors,
}) => {
  expectedErrors.push(/\/api\/trips\/active.* 500/, /\/api\/trips\/[^/]+ .*409/)
  const { tripId } = await shoppingTrip(request, db)
  await openList(page, tripId)
  await page.route('**/api/trips/active**', route => route.fulfill({ status: 500, json: { error: 'Test failure' } }))
  await page.getByTestId('finish-trip-btn').tap()
  await finishTrip(request, tripId)
  await confirm(page).tap()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.getByText('your choices for the items left were not saved')).toBeVisible()
  expect(await universalNames(db)).toEqual(['Light bulbs'])
})

test('after a lost connection the dialog is still there with the choices', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/ERR_FAILED/)
  const { tripId, ids } = await shoppingTrip(request, db)
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  await choice(page, ids.ricotta).selectOption('I bought it')
  await page.route(`**/api/trips/${tripId}`, route => (route.request().method() === 'PATCH' ? route.abort() : route.continue()))
  await confirm(page).tap()
  await expect(confirm(page)).toBeEnabled()
  await expect(choice(page, ids.ricotta)).toHaveValue('BOUGHT')
  await page.unroute(`**/api/trips/${tripId}`)
  await confirm(page).tap()
  await expect(page.getByTestId('history-trip-0')).toBeVisible()
  expect((await itemById(db, ids.ricotta)).isChecked).toBe(true)
})

/** From here on what is sent to this address reaches the server, and the answer gets lost. Reads fail too. Returns the way back. */
async function loseAnswers(page: Page, path: string) {
  await page.route(`**${path}`, async route => {
    if (route.request().method() !== 'GET') await route.fetch()
    await route.abort()
  })
  await page.route('**/api/trips/active**', route => route.abort())
  return async () => {
    await page.unroute(`**${path}`)
    await page.unroute('**/api/trips/active**')
  }
}
const message = (page: Page) => page.getByTestId('message')
const BEFORE = 'with the choices you made before the connection was lost'

/** The first request to this address is slow: the phone gives it up, and it arrives just before the second one. */
async function delayFirst(page: Page, path: string) {
  let first: unknown
  await page.route(`**${path}`, async route => {
    const sent = route.request()
    if (sent.method() === 'GET') return route.continue()
    if (first === undefined) {
      first = sent.postDataJSON()
      return route.abort()
    }
    const late = await page.request.fetch(sent.url(), { method: sent.method(), data: first })
    expect(late.status(), 'the slow request is saved').toBe(200)
    await route.continue()
  })
}

test('a finish whose answer got lost can be sent again', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/ERR_FAILED/)
  const { tripId, ids } = await shoppingTrip(request, db)
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  await choice(page, ids.ricotta).selectOption('I bought it')
  const findAnswers = await loseAnswers(page, `/api/trips/${tripId}`)
  await confirm(page).tap()
  await expect.poll(() => tripStatus(db, tripId)).toBe('FINISHED')
  await expect(confirm(page)).toBeEnabled()

  // Only this answer comes through, so that the screen doesn't learn it by loading the trip.
  await page.unroute(`**/api/trips/${tripId}`)
  await page.route(`**/api/trips/${tripId}`, route =>
    (route.request().method() === 'GET' ? route.abort() : route.continue()))
  await confirm(page).tap()
  await expect(message(page)).toHaveText(/^Trip finished\./)
  await expect(page.getByTestId('history-trip-0')).toBeVisible()
  expect(await universalNames(db)).toEqual(['Birthday candles', 'Light bulbs', 'Oat milk'])
  await findAnswers()
})

test('a finish whose answer got lost is not taken for one of another device', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/ERR_FAILED/)
  const { tripId } = await shoppingTrip(request, db)
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  const findAnswers = await loseAnswers(page, `/api/trips/${tripId}`)
  await confirm(page).tap()
  await expect.poll(() => tripStatus(db, tripId)).toBe('FINISHED')
  await expect(confirm(page)).toBeEnabled()
  await page.getByTestId('cancel-finish-btn').tap()
  await expect(dialog(page)).toHaveCount(0)

  // The screen hears of it by itself.
  await findAnswers()
  await expect(message(page)).toContainText(BEFORE, { timeout: 15_000 })
  await expect(page.getByTestId('history-trip-0')).toBeVisible()
})

test('after a reload a finish whose answer got lost reads as finished', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/ERR_FAILED/)
  const { tripId } = await shoppingTrip(request, db)
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  const findAnswers = await loseAnswers(page, `/api/trips/${tripId}`)
  await confirm(page).tap()
  await expect.poll(() => tripStatus(db, tripId)).toBe('FINISHED')
  await expect(confirm(page)).toBeEnabled()
  // The connection is still bad, so the list shows as this phone kept it.
  await page.reload()
  await expect(page.getByTestId('finish-trip-btn')).toBeVisible()
  await findAnswers()
  await expect(message(page)).toHaveText(/^Trip finished\./, { timeout: 15_000 })
  await expect(page.getByTestId('history-trip-0')).toBeVisible()

  // Opened again, it reads like any finished trip.
  await openList(page, tripId)
  await expect(page.getByTestId('finished-note')).toBeVisible()
})

test('other choices sent while the first request is still on its way: says that the first ones count', async ({
  page, request, db, expectedErrors,
}) => {
  expectedErrors.push(/ERR_FAILED/, /\/api\/trips\/[^/]+ .*409/)
  const { tripId, ids } = await shoppingTrip(request, db)
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  await delayFirst(page, `/api/trips/${tripId}`)
  await confirm(page).tap()
  await expect(confirm(page)).toBeEnabled()
  await choice(page, ids['oat milk']).selectOption('Add to recurring buys')
  await confirm(page).tap()
  await expect(message(page)).toContainText(BEFORE)
  await expect(page.getByTestId('history-trip-0')).toBeVisible()
  expect(await db.recurringGroceryItem.count({ where: { name: 'Oat milk' } })).toBe(0)
  expect(await universalNames(db)).toContain('Oat milk')
})

test('the same when a new trip finishes the active one', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/ERR_FAILED/, /\/build .*409/)
  const { ids } = await shoppingTrip(request, db)
  const next = await createTrip(request, 'White Chicken Chili')
  await page.goto(`/trips/${next}/review`)
  await page.getByTestId('build-btn').tap()
  await expect(dialog(page)).toBeVisible()
  await delayFirst(page, `/api/trips/${next}/build`)
  await confirm(page).tap()
  await expect(confirm(page)).toBeEnabled()
  await choice(page, ids['oat milk']).selectOption('Add to recurring buys')
  await confirm(page).tap()
  await expect(message(page)).toContainText(BEFORE)
  await expect(page).toHaveURL(new RegExp(`/trips/${next}$`))
  expect(await item(db, 'Oat milk')).toMatchObject({ origin: 'UNIVERSAL' })
})

test('says that the first choices count when the trip turns out to be finished while others are made', async ({
  page, request, db, expectedErrors,
}) => {
  expectedErrors.push(/ERR_FAILED/)
  const { tripId, ids } = await shoppingTrip(request, db)
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  const findAnswers = await loseAnswers(page, `/api/trips/${tripId}`)
  await confirm(page).tap()
  await expect.poll(() => tripStatus(db, tripId)).toBe('FINISHED')
  await expect(confirm(page)).toBeEnabled()
  await choice(page, ids['oat milk']).selectOption('Add to recurring buys')
  await findAnswers()
  await expect(message(page)).toContainText(BEFORE, { timeout: 15_000 })
  await expect(page.getByTestId('history-trip-0')).toBeVisible()
})

test('says which amount is saved when an item shows two', async ({ page, request, db }) => {
  const { tripId, ids } = await shoppingTrip(request, db)
  await db.groceryItem.update({ where: { id: ids['oat milk'] }, data: { quantity: 1, unit: 'carton' } })
  await db.groceryItem.update({
    where: { id: ids['birthday candles'] }, data: { quantity: 2, unit: 'bottle', mergedIntoId: ids['oat milk'] },
  })
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  const milk = page.getByTestId(`leftover-${ids['oat milk']}`)
  await expect(milk).toContainText('1 carton + 2 bottles')
  await expect(milk).toContainText('Saved as 1 carton.')
  await choice(page, ids['oat milk']).selectOption('Leave off')
  await expect(milk).not.toContainText('Saved')
  await choice(page, ids['oat milk']).selectOption('Add to universal list')
  await confirm(page).tap()
  await expect(page.getByTestId('history-trip-0')).toBeVisible()
  expect(await db.universalItem.findFirst({ where: { name: 'Oat milk' } })).toMatchObject({ quantity: 1, unit: 'carton' })
})

test('other choices after a lost answer: says that the first ones count', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/ERR_FAILED/, /\/api\/trips\/[^/]+ .*409/)
  const { tripId, ids } = await shoppingTrip(request, db)
  await openList(page, tripId)
  await page.getByTestId('finish-trip-btn').tap()
  const findAnswers = await loseAnswers(page, `/api/trips/${tripId}`)
  await confirm(page).tap()
  await expect.poll(() => tripStatus(db, tripId)).toBe('FINISHED')
  await expect(confirm(page)).toBeEnabled()
  await choice(page, ids['oat milk']).selectOption('Add to recurring buys')
  // Still unreachable: nothing is claimed, and the dialog stays.
  await confirm(page).tap()
  await expect(confirm(page)).toBeEnabled()
  await expect(choice(page, ids['oat milk'])).toHaveValue('RECURRING')
  await page.unroute(`**/api/trips/${tripId}`)
  await confirm(page).tap()
  await expect(message(page)).toContainText(BEFORE)
  await expect(page.getByTestId('history-trip-0')).toBeVisible()
  expect(await db.recurringGroceryItem.count({ where: { name: 'Oat milk' } })).toBe(0)
  await findAnswers()
})

test('a new trip whose answer got lost opens its list', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/ERR_FAILED/, /\/build .*409/)
  const { tripId } = await shoppingTrip(request, db)
  const next = await createTrip(request, 'White Chicken Chili')
  await page.goto(`/trips/${next}/review`)
  await page.getByTestId('build-btn').tap()
  await expect(dialog(page)).toBeVisible()
  await loseAnswers(page, `/api/trips/${next}/build`)
  await page.route(`**/api/trips/${next}`, route => route.abort())
  await confirm(page).tap()
  await expect.poll(() => tripStatus(db, next)).toBe('ACTIVE')
  await expect(confirm(page)).toBeEnabled()

  // The retry gets an answer.
  await page.unroute(`**/api/trips/${next}/build`)
  await confirm(page).tap()
  await expect(message(page)).toHaveText(/^List built\./)
  await page.unroute(`**/api/trips/${next}`)
  await expect(page).toHaveURL(new RegExp(`/trips/${next}$`))
  await expect(page.getByTestId('trip-title')).toBeVisible()
  expect(await tripStatus(db, tripId)).toBe('FINISHED')
})

test('starting a new trip asks for the items of the one it finishes', async ({ page, request, db, expectedErrors }, info) => {
  expectedErrors.push(/\/build .*409/)
  const { tripId, ids } = await shoppingTrip(request, db)
  const next = await createTrip(request, 'White Chicken Chili')
  await page.goto(`/trips/${next}/review`)
  await page.getByTestId('build-btn').tap()
  await expect(dialog(page)).toContainText('start this trip?')
  await expect(dialog(page)).toContainText('A new pantry staple is left off it too.')
  await capture(page, info, 'start-trip-choices')
  await choice(page, ids['oat milk']).selectOption('Add to recurring buys')

  // The other shopper bought one meanwhile.
  await request.patch(`/api/trips/${tripId}/items/${ids.ricotta}`, { data: { isChecked: true } })
  await confirm(page).tap()
  await expect(dialog(page)).toContainText('The items left on the list have changed.')
  await expect(choice(page, ids.ricotta)).toHaveCount(0)
  await expect(choice(page, ids['oat milk'])).toHaveValue('RECURRING')
  expect(await tripStatus(db, next)).toBe('REVIEW')

  await confirm(page).tap()
  await expect(page).toHaveURL(new RegExp(`/trips/${next}$`))
  expect(await tripStatus(db, tripId)).toBe('FINISHED')
  expect(await item(db, 'Birthday candles')).toMatchObject({ origin: 'UNIVERSAL', quantity: 2 })
  expect(await item(db, 'Oat milk')).toMatchObject({ origin: 'RECURRING' })
})

for (const { name, viewport } of [
  { name: '320', viewport: { width: 320, height: 568 } },
  { name: 'landscape', viewport: { width: 844, height: 390 } },
]) {
  test.describe(name, () => {
    test.use({ viewport })

    test(`the choices fit at ${name}`, async ({ page, request, db }, info) => {
      const { tripId, ids } = await shoppingTrip(request, db)
      await openList(page, tripId)
      await page.getByTestId('finish-trip-btn').tap()
      await expectNoSidewaysScroll(page)
      expect(await dialog(page).evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
      for (const control of [confirm(page), page.getByTestId('cancel-finish-btn'), choice(page, ids.ricotta)]) {
        expect((await box(control)).height).toBeGreaterThanOrEqual(44)
      }
      await expect(confirm(page)).toBeInViewport({ ratio: 1 })
      await capture(page, info, `finish-choices-${name}`)
      // Every row can be brought above the buttons.
      const last = dialog(page).locator('[data-testid^="leftover-choice-"]').last()
      await dialog(page).evaluate(element => element.scrollTo(0, element.scrollHeight))
      const [row, button] = [await box(last), await box(confirm(page))]
      expect(row.y + row.height).toBeLessThanOrEqual(button.y)
    })
  })
}
