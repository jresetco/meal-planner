import type { Page } from '@playwright/test'
import { buildTrip, isOnList, item, itemById, items } from './pages/data'
import { checkbox, expectListOrder, expectNoSidewaysScroll, itemMenu, openList, row } from './pages/screens'
import { expect, test } from './pages/test'

async function addMeal(page: Page, text: string) {
  await page.getByTestId('add-meal-input').fill(text)
  await page.getByTestId('add-meal-btn').click()
  await expect(page.getByTestId('add-meal-input')).toHaveValue('')
}

test('a meal added on the list brings its items and keeps check-offs and edits', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, 'White Chicken Chili'))
  const eggs = await item(db, 'eggs')
  const sourCream = await item(db, /sour cream/i)
  await checkbox(page, eggs.id).click()
  await itemMenu(page, sourCream.id, 'edit')
  await page.getByTestId('item-edit-qty').fill('3 cups')
  await page.getByTestId('item-edit-save').click()

  await addMeal(page, 'Turkey Taco Skillet')
  await expect(page.getByTestId('recipe-chip-1')).toContainText('Turkey Taco Skillet')
  await expect(row(page, (await item(db, 'ground turkey')).id)).toBeVisible()
  await expect(checkbox(page, eggs.id)).toBeChecked()
  expect(await itemById(db, eggs.id)).toMatchObject({ isChecked: true })
  expect(await itemById(db, sourCream.id)).toMatchObject({ quantity: 3, unit: 'cup' })

  // Items of no meal go straight to the list.
  await addMeal(page, 'Misc: 2 gallons milk, 4 candles')
  await expect(row(page, (await item(db, 'candles')).id)).toContainText('4')
  await expect(row(page, (await item(db, 'milk')).id)).toContainText('2 gallons')
  await expect(checkbox(page, eggs.id)).toBeChecked()
  await expectListOrder(page, db)
})

test('an added meal with several matches is picked in a dialog', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, 'White Chicken Chili'))
  const eggs = await item(db, 'eggs')
  await checkbox(page, eggs.id).click()

  await addMeal(page, 'Soba Noodles')
  await expect(page.getByTestId('chip-status-1')).toHaveText('Pick one')
  expect((await items(db)).filter(entry => /soba/i.test(entry.name))).toEqual([])

  await page.getByTestId('chip-resolve-1').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByTestId('outcome-paprika-1')).toHaveAttribute('aria-pressed', 'true')
  await dialog.locator('[data-testid^="recipe-result-1-"]').filter({ hasText: 'Cold Sesame Soba Noodles' }).click()
  await expect(dialog.getByTestId('row-status-1')).toHaveText('Matched')
  await dialog.getByTestId('resolve-done-btn').click()

  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('chip-remove-1')).toBeFocused()
  await expect(page.getByTestId('recipe-chip-1')).toContainText('Cold Sesame Soba Noodles')
  await expect(row(page, (await item(db, /soba noodles/i)).id)).toBeVisible()
  await expect(checkbox(page, eggs.id)).toBeChecked()
  await expectListOrder(page, db)
})

test('an unmatched meal is searched for, made a simple meal, or removed', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, 'White Chicken Chili'))
  await addMeal(page, 'Mystery Dish')
  await expect(page.getByTestId('chip-status-1')).toHaveText('Unmatched')

  await page.getByTestId('chip-resolve-1').click()
  await page.getByTestId('outcome-paprika-1').click()
  await page.getByTestId('recipe-search-1').fill('Turkey')
  await page.locator('[data-testid^="recipe-result-1-"]').filter({ hasText: 'Turkey Taco Skillet' }).click()
  await expect(page.getByTestId('row-status-1')).toHaveText('Matched')
  await expect.poll(async () => (await items(db)).map(entry => entry.name)).toContain('ground turkey')

  await page.getByTestId('outcome-simple-1').click()
  await page.getByTestId('ing-add-1').fill('dragon fruit')
  await page.getByTestId('ing-add-btn-1').click()
  await expect(page.getByTestId('row-status-1')).toHaveText('Simple meal')
  await page.getByTestId('resolve-done-btn').click()
  await expect(row(page, (await item(db, 'dragon fruit')).id)).toBeVisible()
  expect((await items(db)).filter(isOnList).map(entry => entry.name)).not.toContain('ground turkey')

  await addMeal(page, 'Another Mystery')
  await page.getByTestId('chip-remove-2').click()
  await page.getByTestId('confirm-remove-btn').click()
  await expect(page.getByTestId('recipe-chip-2')).toHaveCount(0)
  await expect.poll(() => db.tripRecipe.count({ where: { sourceLine: 'Another Mystery' } })).toBe(0)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('a meal that needs a pick shows among many, and the dialog fits', async ({ page, request }) => {
    await openList(page, await buildTrip(request, 'White Chicken Chili\nBaked Ziti\nTurkey Taco Skillet\nMiso Glazed Cod'))
    await addMeal(page, 'Soba Noodles')
    await expect(page.getByTestId('recipe-chip-3')).toBeHidden()
    await expect(page.getByTestId('chip-resolve-4')).toBeVisible()
    await expectNoSidewaysScroll(page)
    await page.getByTestId('chip-resolve-4').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByTestId('recipe-search-4')).toBeVisible()
    expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })
})
