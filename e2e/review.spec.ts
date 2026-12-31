import { RECIPES } from './support/seed-data'
import { buildTrip, createTrip, item, items, trip, tripStatus } from './pages/data'
import { buildFromReview, pasteAndResolve } from './pages/screens'
import { expect, test } from './pages/test'
import { IS_AI_OFF } from './support/env'

const CHILI = 'White Chicken Chili'

const lines = (db: Parameters<typeof trip>[0], tripId: string) =>
  db.tripRecipe.findMany({ where: { tripId }, orderBy: { position: 'asc' } })

test('switching to a searched recipe and back keeps both', async ({ page, db }) => {
  test.skip(IS_AI_OFF, 'needs the AI to draft a simple meal')
  const tripId = await pasteAndResolve(page, 'Salads')
  const card = page.getByTestId('review-row-0')

  await page.getByTestId('ing-add-0').fill('croutons')
  await page.getByTestId('ing-add-btn-0').click()
  await expect(card.getByRole('checkbox', { name: /croutons/i })).toBeChecked()

  await page.getByTestId('outcome-paprika-0').click()
  await page.getByTestId('recipe-search-0').fill('Turkey')
  await page.locator('[data-testid^="recipe-result-0-"]').filter({ hasText: 'Turkey Taco Skillet' }).click()
  await expect(page.getByTestId('row-status-0')).toHaveText('Matched')

  await page.getByTestId('outcome-simple-0').click()
  await expect(page.getByTestId('row-status-0')).toHaveText('Manual entry')
  await expect(card.getByRole('checkbox', { name: /croutons/i })).toBeChecked()
  await expect(card.getByRole('checkbox', { name: /salad mix/i })).toBeChecked()

  await page.getByTestId('outcome-paprika-0').click()
  await expect(card).toContainText('Turkey Taco Skillet')
  await expect(page.getByTestId('row-status-0')).toHaveText('Matched')
  await expect.poll(async () => (await lines(db, tripId))[0].recipeId).toBe('turkey-taco-skillet')
})

test('an unticked ingredient stays off the list but in the recipe', async ({ page, db }) => {
  const tripId = await pasteAndResolve(page, CHILI)
  await page.getByTestId('ing-toggle-0').click()
  const sourCream = page.getByTestId('review-row-0').getByRole('checkbox', { name: /sour cream/i })
  await sourCream.click()
  await expect(sourCream).not.toBeChecked()
  await buildFromReview(page, tripId)

  const names = (await items(db)).map(row => row.name.toLowerCase())
  expect(names.some(name => name.includes('sour cream'))).toBe(false)
  expect(names.some(name => name.includes('chicken breasts'))).toBe(true)
  const recipe = await db.recipe.findUniqueOrThrow({ where: { id: 'white-chicken-chili' } })
  expect(recipe.ingredients).toEqual(RECIPES[0].ingredients.map(name => ({ name })))
})

test('an ingredient listed twice can be unticked and ticked again', async ({ page, db }) => {
  await db.recipe.update({
    where: { id: 'baked-ziti' },
    data: { ingredients: ['1 lb ziti pasta', '2 tbsp butter', '1 cup ricotta', '1 tbsp butter'].map(name => ({ name })) },
  })
  const tripId = await pasteAndResolve(page, 'Baked Ziti')
  await page.getByTestId('ing-toggle-0').click()
  const butter = page.getByTestId('review-row-0').getByRole('checkbox', { name: /butter/i })
  await expect(butter).toHaveCount(2)
  const excluded = async () => (await lines(db, tripId))[0].excludedIngredients

  await butter.first().click()
  await expect.poll(excluded).toEqual(['butter'])
  for (const n of [0, 1]) await expect(butter.nth(n)).not.toBeChecked()
  await butter.last().click()
  await expect.poll(excluded).toEqual([])
  for (const n of [0, 1]) await expect(butter.nth(n)).toBeChecked()
  await buildFromReview(page, tripId)
  await item(db, 'butter')
})

test('a meal not saved for future trips is not added to the simple meals', async ({ page, db }) => {
  test.skip(IS_AI_OFF, 'needs the AI to draft a simple meal')
  const tripId = await pasteAndResolve(page, 'Salads')
  await page.getByTestId('save-meal-0').click()
  await expect(page.getByTestId('save-meal-0')).not.toBeChecked()
  await expect(page.getByTestId('trip-only-0')).toBeVisible()
  await buildFromReview(page, tripId)

  await item(db, /salad mix/i)
  expect(await db.simpleMeal.count()).toBe(0)
  await page.goto('/simple-meals')
  await expect(page.getByTestId('empty')).toBeVisible()
})

test('changing the servings scales the amounts', async ({ page, db }) => {
  const tripId = await pasteAndResolve(page, CHILI)
  const servings = page.getByTestId('servings-val-0')
  await expect(servings).toHaveText('6')
  for (let next = 7; next <= 12; next++) {
    await page.getByTestId('servings-inc-0').click()
    await expect(servings).toHaveText(String(next))
  }
  await page.getByTestId('ing-toggle-0').click()
  await expect(page.getByTestId('review-row-0')).toContainText(/4 lb/)
  await buildFromReview(page, tripId)

  expect(await item(db, /chicken breasts/i)).toMatchObject({ quantity: 4, unit: 'lb' })
})

test('a reload keeps everything chosen on the review', async ({ page, db }) => {
  test.skip(IS_AI_OFF, 'needs the AI to draft a simple meal')
  const tripId = await pasteAndResolve(page, `${CHILI}\nSalads\nMisc Items\n\tQuinoa`)
  await page.getByTestId('servings-inc-0').click()
  await page.getByTestId('ing-toggle-0').click()
  await page.getByTestId('review-row-0').getByRole('checkbox', { name: /sour cream/i }).click()
  await page.getByTestId('save-meal-1').click()
  await page.getByTestId('loose-until-quinoa').click()
  await page.getByTestId('recurring-paper-towels').click()

  await expect.poll(async () => {
    const [chili, salads] = await lines(db, tripId)
    const { recurringItemIds, looseItems } = await trip(db, tripId)
    return {
      servings: chili.servings,
      excluded: chili.excludedIngredients.length,
      save: salads.saveSimpleMeal,
      paperTowels: recurringItemIds.includes('buy-paper-towels'),
      loose: (looseItems as { disposition: string }[]).map(entry => entry.disposition),
    }
  }).toEqual({ servings: 7, excluded: 1, save: false, paperTowels: true, loose: ['UNIVERSAL'] })

  await page.reload()
  await expect(page.getByTestId('servings-val-0')).toHaveText('7')
  const sourCream = page.getByTestId('review-row-0').getByRole('checkbox', { name: /sour cream/i })
  if (!(await sourCream.isVisible())) await page.getByTestId('ing-toggle-0').click()
  await expect(sourCream).not.toBeChecked()
  await expect(page.getByTestId('save-meal-1')).not.toBeChecked()
  await expect(page.getByTestId('loose-until-quinoa')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('recurring-paper-towels')).toBeChecked()
})

test('loose items become a recurring buy, a universal item or a trip-only item', async ({ page, db }) => {
  const tripId = await pasteAndResolve(page, 'Misc Items\n\tBread\n\tQuinoa\n\tCuties')
  await page.getByTestId('loose-until-quinoa').click()
  await expect(page.getByTestId('loose-until-quinoa')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('loose-once-cuties').click()
  await expect(page.getByTestId('loose-once-cuties')).toHaveAttribute('aria-pressed', 'true')
  await buildFromReview(page, tripId)

  const recurring = (await db.recurringGroceryItem.findMany()).map(row => row.name.toLowerCase())
  const universal = (await db.universalItem.findMany()).map(row => row.name.toLowerCase())
  expect(recurring).toContain('bread')
  expect(recurring).not.toContain('quinoa')
  expect(recurring).not.toContain('cuties')
  expect(universal).toEqual(['quinoa'])
  expect((await item(db, 'bread')).origin).toBe('RECURRING')
  expect((await item(db, 'quinoa')).origin).toBe('UNIVERSAL')
  expect((await item(db, 'cuties')).origin).toBe('MANUAL')
})

test('amounts pasted with loose items are kept beside the name', async ({ page, db }) => {
  const tripId = await pasteAndResolve(page, 'Misc Items\n\t2 gallons milk\n\tEggs (2 dozen)\n\t3 lb apples')
  await expect(page.getByTestId('loose-row-milk')).toContainText('2 gallons')
  await expect(page.getByTestId('loose-row-milk')).toContainText(/already a recurring buy/i)
  await expect(page.getByTestId('loose-row-eggs')).toContainText('24')
  await page.getByTestId('loose-once-apples').click()
  await expect(page.getByTestId('loose-once-apples')).toHaveAttribute('aria-pressed', 'true')
  await buildFromReview(page, tripId)

  expect(await item(db, 'milk')).toMatchObject({ quantity: 2, unit: 'gallon', origin: 'RECURRING' })
  expect(await item(db, 'eggs')).toMatchObject({ quantity: 24, origin: 'RECURRING' })
  expect(await item(db, 'apples')).toMatchObject({ quantity: 3, unit: 'lb', origin: 'MANUAL' })
  // The saved amount is for the next trips.
  expect(await db.recurringGroceryItem.findUniqueOrThrow({ where: { id: 'buy-milk' } })).toMatchObject({ quantity: 1 })
})

test('a trip with nothing pasted holds the recurring buys', async ({ page, db }) => {
  const tripId = await pasteAndResolve(page, '')
  await expect(page.getByTestId('review-summary')).toContainText(/no meals/i)
  await buildFromReview(page, tripId)

  const names = (await items(db)).map(row => row.name.toLowerCase()).sort()
  expect(names).toEqual(['coffee', 'eggs', 'milk'])
})

test('building while a trip is active asks first', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/\/build .*409/)
  const first = await buildTrip(request, 'Baked Ziti')
  const second = await createTrip(request, CHILI)
  await page.goto(`/trips/${second}/review`)

  await page.getByTestId('build-btn').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByTestId('cancel-finish-btn').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  expect(await tripStatus(db, first)).toBe('ACTIVE')
  expect(await tripStatus(db, second)).toBe('REVIEW')

  await page.getByTestId('build-btn').click()
  await page.getByTestId('confirm-finish-btn').click()
  await expect(page).toHaveURL(new RegExp(`/trips/${second}$`))
  expect(await tripStatus(db, first)).toBe('FINISHED')
  expect(await tripStatus(db, second)).toBe('ACTIVE')
})
