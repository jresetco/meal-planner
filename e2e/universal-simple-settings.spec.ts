import { buildTrip, item, listInOrder } from './pages/data'
import { expectListOrder, openList, pasteAndResolve } from './pages/screens'
import { expect, test } from './pages/test'
import { IS_AI_OFF } from './support/env'

const CHILI = 'White Chicken Chili'

test('universal items can be added, edited and bought', async ({ page, db }) => {
  await page.goto('/universal')
  await page.getByTestId('universal-add-name').fill('AA batteries')
  await page.getByTestId('universal-add-qty').fill('4')
  await page.getByTestId('universal-add-btn').click()
  await expect.poll(async () => (await db.universalItem.findMany()).map(entry => entry.name)).toEqual(['AA batteries'])
  const { id } = await db.universalItem.findFirstOrThrow()
  const stored = () => db.universalItem.findUniqueOrThrow({ where: { id } })

  await page.getByTestId(`universal-edit-${id}`).click()
  await page.getByTestId('universal-edit-name').fill('AAA batteries')
  await page.getByTestId('universal-edit-qty').fill('8')
  await page.getByTestId('universal-edit-save').click()
  await expect(page.getByTestId(`universal-item-${id}`)).toContainText('AAA batteries')
  await expect.poll(stored).toMatchObject({ name: 'AAA batteries', quantity: 8 })

  await page.getByTestId(`universal-check-${id}`).click()
  await expect.poll(async () => (await stored()).boughtAt).not.toBeNull()
  await page.getByTestId('universal-bought-toggle').click()
  await expect(page.getByTestId(`universal-check-${id}`)).toBeChecked()
})

test('simple meals can be added, edited and deleted', async ({ page, db }) => {
  const meals = async () => (await db.simpleMeal.findMany()).map(meal => meal.name)
  await page.goto('/simple-meals')
  await page.getByTestId('add-meal-btn').click()
  await page.getByTestId('meal-name').fill('Toast')
  await page.getByTestId('meal-ing-name-0').fill('bread')
  await page.getByTestId('meal-ing-amount-0').fill('1 loaf')
  await page.getByTestId('meal-save').click()
  await expect(page.getByTestId('saved-meal-toast')).toContainText('bread')
  expect(await meals()).toEqual(['Toast'])

  await page.getByTestId('edit-meal-toast').click()
  await page.getByTestId('meal-name').fill('French Toast')
  await page.getByTestId('meal-ing-add').click()
  await page.getByTestId('meal-ing-name-1').fill('eggs')
  await page.getByTestId('meal-save').click()
  await expect(page.getByTestId('saved-meal-french-toast')).toContainText('eggs')
  expect(await meals()).toEqual(['French Toast'])

  await page.getByTestId('delete-meal-french-toast').click()
  await page.getByTestId('confirm-delete-meal').click()
  await expect(page.getByTestId('saved-meal-french-toast')).toHaveCount(0)
  await expect.poll(meals).toEqual([])
})

test('a simple meal on the active trip cannot be deleted', async ({ page, request, db, expectedErrors }) => {
  test.skip(IS_AI_OFF, 'needs the AI to draft a simple meal')
  expectedErrors.push(/\/api\/simple-meals\/.* 4\d\d/)
  await buildTrip(request, 'Salads')
  await page.goto('/simple-meals')
  await page.getByTestId('delete-meal-salads').click()
  await page.getByTestId('confirm-delete-meal').click()
  await expect(page.getByTestId('message')).toContainText(/was not deleted/)
  await expect(page.getByTestId('saved-meal-salads')).toBeVisible()
  expect(await db.simpleMeal.count()).toBe(1)
})

test('the section order changes the order of the list', async ({ page, request, db }) => {
  const tripId = await buildTrip(request, CHILI)
  await page.goto('/settings/section-order')
  for (let presses = 0; presses < 3; presses++) {
    await page.getByTestId('section-up-MEAT_POULTRY').click()
    await expect(page.getByTestId('section-order-status')).toHaveText('Saved')
  }
  await expect.poll(async () => (await db.mealSettings.findFirstOrThrow()).sectionOrder[0]).toBe('MEAT_POULTRY')

  await openList(page, tripId)
  expect((await listInOrder(db))[0].section).toBe('MEAT_POULTRY')
  await expectListOrder(page, db)
})

test('the recurring default applies to the next trip', async ({ page, db }) => {
  await page.goto('/settings/recurring-grocery')
  await page.getByTestId('recurring-default-eggs').click()
  await expect
    .poll(async () => (await db.recurringGroceryItem.findUniqueOrThrow({ where: { id: 'buy-eggs' } })).defaultTicked)
    .toBe(false)

  await pasteAndResolve(page, 'Baked Ziti')
  await expect(page.getByTestId('recurring-eggs')).not.toBeChecked()
  await expect(page.getByTestId('recurring-milk')).toBeChecked()
})

test('the staple mode applies to the next trip', async ({ page, request, db }) => {
  await page.goto('/settings')
  await page.getByTestId('staple-mode-salt').selectOption('CHECK_FIRST')
  await expect
    .poll(async () => (await db.pantryStaple.findFirstOrThrow({ where: { ingredientName: 'salt' } })).mode)
    .toBe('CHECK_FIRST')

  await openList(page, await buildTrip(request, CHILI))
  const salt = await item(db, 'salt')
  expect(salt).toMatchObject({ isStaple: false, stockCheck: 'PENDING' })
  await page.getByTestId('stock-section-toggle').click()
  await expect(page.getByTestId(`stock-need-${salt.id}`)).toBeVisible()
})
