// Several ingredients at once, in a manual entry, on a recipe and in the saved meals.
import type { Page } from '@playwright/test'
import { item } from './pages/data'
import { box, capture, expect, PHONE, test } from './pages/phone'
import { buildFromReview, expectNoSidewaysScroll, pasteAndResolve } from './pages/screens'

const PICNIC = 'Picnic\n\tpita\n\tlimes'
const LIST = ['Ingredients', '- 2 lb chicken thighs', '• 1 cucumber, diced', '', 'Sauce:', '3) ½ cup yogurt', '\t7 Up'].join('\n')

/** Paste for real, through the clipboard. */
async function paste(page: Page, testId: string, text: string): Promise<void> {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate(value => navigator.clipboard.writeText(value), text)
  await page.getByTestId(testId).focus()
  await page.keyboard.press('ControlOrMeta+V')
}

const meal = async (db: Parameters<typeof item>[0], tripId: string) => {
  const line = await db.tripRecipe.findFirstOrThrow({ where: { tripId, position: 0 } })
  return (line.draftSimpleMeal as { ingredients: { name: string; quantity: number | null; unit: string | null }[] })
    .ingredients.map(({ name, quantity, unit }) => [name, quantity, unit])
}

/** Counts the requests that change something, from now on. */
function countChanges(page: Page): () => number {
  let changes = 0
  page.on('request', request => {
    if (request.method() === 'PATCH') changes++
  })
  return () => changes
}

for (const { device, options } of [
  { device: 'on a computer', options: { viewport: { width: 1280, height: 900 } } },
  { device: 'on a phone', options: PHONE },
]) {
  test.describe(device, () => {
    test.use(options)

    test('a pasted list becomes ingredients with amounts, in one request', async ({ page, db }, info) => {
      const tripId = await pasteAndResolve(page, PICNIC)
      const changes = countChanges(page)
      const field = page.getByTestId('ing-add-0')
      const button = page.getByTestId('ing-add-btn-0')
      await expect(button).toHaveText('Add ingredient')
      const single = (await box(field)).height
      expect(single).toBeLessThan(50)

      await paste(page, 'ing-add-0', LIST)
      await expect(button).toHaveText('Add 4 ingredients')
      expect((await box(field)).height).toBeGreaterThan(single * 2)
      await expectNoSidewaysScroll(page)
      // The button is not below the bar at the bottom.
      await expect(async () => {
        const bounds = await box(button)
        expect(bounds.y + bounds.height).toBeLessThanOrEqual((await box(page.locator('[data-bottom-bar]'))).y)
      }).toPass({ timeout: 2_000 })
      await capture(page, info, 'pasted')

      // In a list, Enter starts the next line.
      await page.keyboard.press('Enter')
      await page.keyboard.type('dill')
      await expect(button).toHaveText('Add 5 ingredients')
      await button.click()
      await expect(field).toHaveValue('')
      await expect(field).toBeFocused()
      expect((await box(field)).height).toBe(single)
      const row = page.getByTestId('review-row-0')
      await expect(row.getByRole('checkbox', { name: /chicken thighs/ })).toBeChecked()
      await expect(row).toContainText('2 lb')
      await expect(row).not.toContainText('Sauce')
      expect(changes()).toBe(1)
      expect(await meal(db, tripId)).toEqual([
        ['pita', null, null], ['limes', null, null], ['chicken thighs', 2, 'lb'], ['cucumber (diced)', 1, null],
        ['yogurt', 0.5, 'cup'], ['7 Up', null, null], ['dill', null, null],
      ])
      await capture(page, info, 'added')

      await buildFromReview(page, tripId)
      expect(await item(db, 'chicken thighs')).toMatchObject({ quantity: 2, unit: 'lb', mealNames: ['Picnic'] })
    })

    test('the three choices have icons and fit', async ({ page }, info) => {
      await pasteAndResolve(page, PICNIC)
      const heights: number[] = []
      for (const choice of ['paprika', 'simple', 'link']) {
        const button = page.getByTestId(`outcome-${choice}-0`)
        await expect(button.locator('svg')).toHaveCount(1)
        heights.push((await box(button)).height)
        // One line of text.
        expect(await button.evaluate(element => {
          const range = document.createRange()
          range.selectNodeContents(element.lastChild!)
          return range.getClientRects().length
        })).toBe(1)
      }
      expect(new Set(heights).size).toBe(1)
      if (options === PHONE) expect(heights[0]).toBeGreaterThanOrEqual(44)
      await expect(page.getByTestId('outcome-simple-0')).toHaveText('Manual entry')
      await expect(page.getByTestId('outcome-simple-0')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId('review-summary')).toContainText('1 manual entry')
      await page.getByTestId('ing-check-0-0').click()
      await expect(page.getByTestId('ing-ticked-0')).toHaveText('1 of 2 checked')
      await expect(page.getByRole('checkbox', { name: 'Check all' })).toBeChecked({ indeterminate: true })
      await capture(page, info, 'choices')
    })
  })
}

test('one ingredient is still added with Enter, and Shift+Enter starts a list', async ({ page, db }) => {
  const tripId = await pasteAndResolve(page, PICNIC)
  const field = page.getByTestId('ing-add-0')
  await field.fill('2 cans black beans')
  await field.press('Enter')
  await expect(field).toHaveValue('')
  await expect.poll(() => meal(db, tripId)).toContainEqual(['black beans', 2, 'can'])

  await field.pressSequentially('rice')
  await field.press('Shift+Enter')
  await field.pressSequentially('3 eggs')
  await expect(page.getByTestId('ing-add-btn-0')).toHaveText('Add 2 ingredients')
  await field.press('ControlOrMeta+Enter')
  await expect(field).toHaveValue('')
  await expect.poll(() => meal(db, tripId)).toContainEqual(['eggs', 3, null])

  // One line copied with its line break stays one line.
  await paste(page, 'ing-add-0', 'capers\n')
  await expect(field).toHaveValue('capers')
  await field.press('Enter')
  await expect.poll(() => meal(db, tripId)).toContainEqual(['capers', null, null])
})

test('ingredients that are there already are left out and named', async ({ page, db }) => {
  const tripId = await pasteAndResolve(page, PICNIC)
  const field = page.getByTestId('ing-add-0')
  await page.getByTestId('ing-check-0-0').click()
  await field.fill('3 Limes\npita\nhummus')
  await page.getByTestId('ing-add-btn-0').click()
  await expect(page.getByTestId('message')).toContainText('1 ingredient added.')
  await expect(page.getByTestId('message')).toContainText('already in this meal: Limes.')
  await expect(page.getByTestId('message')).toContainText('unticked: pita.')
  expect((await meal(db, tripId)).map(([name]) => name)).toEqual(['pita', 'limes', 'hummus'])

  // With nothing to add, the text stays to be changed.
  await field.fill('hummus')
  await field.press('Enter')
  await expect(page.getByTestId('message')).toContainText('already in this meal: hummus.')
  await expect(field).toHaveValue('hummus')
  await field.fill('Sauce:')
  await field.press('Enter')
  await expect(page.getByTestId('message')).toContainText('No ingredient found')
  await field.fill(Array.from({ length: 101 }, (_, n) => `spice blend ${n}`).join('\n'))
  await page.getByTestId('ing-add-btn-0').click()
  await expect(page.getByTestId('message')).toContainText('Add up to 100 at a time')
})

test('a failure saves nothing and keeps the text', async ({ page, db, expectedErrors }) => {
  expectedErrors.push(/recipes\/.* 500/)
  const tripId = await pasteAndResolve(page, PICNIC)
  const url = /\/api\/trips\/[^/]+\/recipes\/[^/]+$/
  await page.route(url, route => route.fulfill({ status: 500, json: { error: 'Test failure' } }))
  const field = page.getByTestId('ing-add-0')
  await field.fill('hummus\n2 cucumbers')
  await page.getByTestId('ing-add-btn-0').click()
  await expect(page.getByTestId('message')).toContainText('Test failure')
  await expect(field).toHaveValue('hummus\n2 cucumbers')
  await expect(page.getByTestId('review-row-0').getByRole('checkbox', { name: /hummus/ })).toHaveCount(0)
  await page.unroute(url)
  await page.getByTestId('ing-add-btn-0').click()
  await expect(field).toHaveValue('')
  expect((await meal(db, tripId)).map(([name]) => name)).toEqual(['pita', 'limes', 'hummus', 'cucumbers'])
})

test('a typed amount is for the chosen servings', async ({ page, db }) => {
  const tripId = await pasteAndResolve(page, PICNIC)
  await expect(page.getByTestId('servings-val-0')).toHaveText('2')
  for (const next of ['3', '4']) {
    await page.getByTestId('servings-inc-0').click()
    await expect(page.getByTestId('servings-val-0')).toHaveText(next)
  }
  await page.getByTestId('ing-add-0').fill('2 lb beef')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('review-row-0')).toContainText('2 lb')
  await expect.poll(() => meal(db, tripId)).toContainEqual(['beef', 1, 'lb'])
  await buildFromReview(page, tripId)
  expect(await item(db, 'beef')).toMatchObject({ quantity: 2, unit: 'lb' })
})

test('a recipe takes a pasted list for this trip', async ({ page, db }) => {
  const tripId = await pasteAndResolve(page, 'White Chicken Chili')
  const changes = countChanges(page)
  await page.getByTestId('ing-toggle-0').click()
  await paste(page, 'ing-add-0', '- 2 cups rice\n- 3 limes\n- corn chips')
  await page.getByTestId('ing-add-btn-0').click()
  await expect(page.getByTestId('extras-0').getByRole('checkbox')).toHaveCount(3)
  expect(changes()).toBe(1)
  await page.getByTestId('ing-add-0').fill('limes\nsalsa')
  await page.getByTestId('ing-add-btn-0').click()
  await expect(page.getByTestId('message')).toContainText('already in this meal: limes')
  await expect(page.getByTestId('extras-0').getByRole('checkbox')).toHaveCount(4)
  await buildFromReview(page, tripId)
  expect(await item(db, 'rice')).toMatchObject({ quantity: 2, unit: 'cup' })
})

test('a list pasted in the saved meals editor fills a row for each ingredient', async ({ page, db }, info) => {
  await page.goto('/simple-meals')
  await expect(page.getByRole('heading', { name: 'Saved meals', exact: true })).toBeVisible()
  await page.getByTestId('add-meal-btn').click()
  await page.getByTestId('meal-name').fill('Taco Bowl')
  await paste(page, 'meal-ing-name-0', 'Filling:\n- 1½ lb beef\n- 2 cans corn\n- salsa')
  await expect(page.getByTestId('meal-ing-name-2')).toHaveValue('salsa')
  await expect(page.getByTestId('meal-ing-amount-0')).toHaveValue('1½ lb')
  await expect(page.getByTestId('meal-ing-name-3')).toHaveCount(0)
  await page.getByTestId('meal-ing-add').click()
  await paste(page, 'meal-ing-name-3', 'Salsa\n2 limes')
  await expect(page.getByTestId('message')).toContainText('already in this meal: Salsa')
  await expect(page.getByTestId('meal-ing-name-3')).toHaveValue('limes')
  await capture(page, info, 'editor')
  await page.getByTestId('meal-save').click()
  await expect(page.getByTestId('saved-meal-taco-bowl')).toContainText('4 ingredients')
  const saved = await db.simpleMeal.findFirstOrThrow()
  expect(saved.ingredients).toMatchObject([
    { name: 'beef', quantity: 1.5, unit: 'lb' }, { name: 'corn', quantity: 2, unit: 'can' },
    { name: 'salsa', quantity: null }, { name: 'limes', quantity: 2 },
  ])
})
