/** One line per food: what the app merges, what it asks about, merging by hand, and the amounts. */
import type { Page } from '@playwright/test'
import type { PrismaClient } from '@prisma/client'
import { HOUSEHOLD_ID } from './support/seed-data'
import { buildTrip, createTrip, item, items } from './pages/data'
import { PHONE, box, capture } from './pages/phone'
import { actionsButton, checkbox, expectNoSidewaysScroll, itemMenu, openList, row } from './pages/screens'
import { expect, test } from './pages/test'

const addRecipes = (db: PrismaClient, recipes: Record<string, string[]>) =>
  db.recipe.createMany({
    data: Object.entries(recipes).map(([name, lines]) => ({
      householdId: HOUSEHOLD_ID, source: 'PAPRIKA' as const, paprikaId: name, name, ingredients: lines.map(line => ({ name: line })),
    })),
  })
/** The names of the rows from recipes. */
const names = async (db: PrismaClient) =>
  (await items(db)).filter(({ origin }) => origin === 'RECIPE').map(({ name }) => name).sort()
const amount = (page: Page, id: string) => page.getByTestId(`item-amount-${id}`)
const startMerge = (page: Page, id: string) => itemMenu(page, id, 'merge')

const TWO_MEALS = {
  'Lentil Bowl': [
    '3 cloves garlic, minced', '1 large avocado - diced', 'Juice of 1 lime', '~2 cups diced cucumbers',
    '1 cup finely chopped cilantro', '1 lb ground beef',
  ],
  'Corn Tostadas': ['2 cloves garlic', 'Sliced avocado', 'Fresh lime wedges', 'Cucumbers', 'chopped fresh cilantro', '1/2 lb ground beef'],
}

test('one line per food, with the amount to buy and the recipes\' amounts', async ({ page, request, db }, info) => {
  await addRecipes(db, TWO_MEALS)
  const tripId = await buildTrip(request, 'Lentil Bowl\nCorn Tostadas')
  await openList(page, tripId)
  expect(await names(db)).toHaveLength(6)

  const garlic = await item(db, /garlic/)
  await expect(amount(page, garlic.id)).toHaveText('1 head')
  await expect(amount(page, garlic.id).getByTitle('Converted to a store amount')).toBeVisible()
  await expect(row(page, garlic.id)).toContainText('Recipes: 5 cloves')
  await expect(amount(page, (await item(db, /cucumber/)).id)).toHaveText('2 medium')
  await expect(amount(page, (await item(db, /cilantro/)).id)).toHaveText('1 bunch')
  // One recipe gives no number of avocados, so it gets one of its own.
  await expect(amount(page, (await item(db, /avocado/)).id)).toHaveText('2')
  // Meat stays in weight, and nothing was converted.
  const beef = await item(db, 'ground beef')
  await expect(amount(page, beef.id)).toHaveText('1½ lb')
  await expect(amount(page, beef.id).getByRole('img')).toHaveCount(0)

  // The amounts per recipe open without checking the item off.
  await page.getByTestId(`item-recipes-${garlic.id}`).click()
  const details = page.getByTestId(`item-recipes-list-${garlic.id}`)
  await expect(details).toContainText('3 cloves garlic, minced (Lentil Bowl)')
  await expect(details).toContainText('2 cloves garlic (Corn Tostadas)')
  await expect(checkbox(page, garlic.id)).not.toBeChecked()
  await capture(page, info, 'amounts')
  await page.getByTestId(`item-recipes-${garlic.id}`).click()
  await expect(details).toHaveCount(0)

  // What the user types wins.
  await itemMenu(page, garlic.id, 'edit')
  await expect(page.getByTestId('item-edit-qty')).toHaveValue('1 head')
  await page.getByTestId('item-edit-qty').fill('3 heads')
  await page.getByTestId('item-edit-save').click()
  await expect(amount(page, garlic.id)).toHaveText('3 heads')
  await expect(row(page, garlic.id)).toContainText('Recipes: 5 cloves')

  // A tap anywhere else on the row checks it off.
  await amount(page, beef.id).click()
  await expect(checkbox(page, beef.id)).toBeChecked()
})

test('scaled amounts on the review read as a cook would write them', async ({ page, request }, info) => {
  await page.goto(`/trips/${await createTrip(request, 'White Chicken Chili')}/review`)
  await page.getByTestId('servings-inc-0').click()
  await expect(page.getByTestId('servings-val-0')).toHaveText('7')
  await page.getByTestId('ing-toggle-0').click()
  const list = page.locator('li li', { has: page.locator('[data-testid^="ing-check-0-"]') })
  await expect(list.filter({ hasText: 'chicken breasts' })).toContainText('2¼ lb')
  await expect(list.filter({ hasText: 'paprika' })).toContainText('1¼ tsp')
  for (const text of await list.allInnerTexts()) expect(text).not.toMatch(/\d\.\d\d/)
  await capture(page, info, 'review')
})

test('merging by hand, undoing it, and the next trip', async ({ page, request, db }, info) => {
  await addRecipes(db, { 'Bean Pot': ['2 cups crema', '1 lb ground beef'], 'Rice Bake': ['1 cup table cream'] })
  const tripId = await buildTrip(request, 'Bean Pot\nRice Bake')
  await openList(page, tripId)
  const [crema, table] = [await item(db, 'crema'), await item(db, 'table cream')]

  await startMerge(page, table.id)
  await expect(page.getByTestId('merge-bar')).toContainText('table cream with which item?')
  await expect(page.getByTestId('merge-cancel')).toBeFocused()
  await capture(page, info, 'choose')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('merge-bar')).toHaveCount(0)
  await expect(actionsButton(page, table.id)).toBeFocused()

  await startMerge(page, table.id)
  await expect(page.getByTestId(`merge-here-${table.id}`)).toHaveCount(0)
  await page.getByRole('button', { name: 'Merge table cream with crema' }).click()
  await expect(page.getByTestId('merge-dialog')).toContainText('Merge table cream and crema')
  await expect(page.getByTestId('merge-name')).toHaveValue('crema')
  await expect(page.getByTestId('merge-always')).toBeChecked()
  await page.getByTestId('merge-name').fill('Cooking cream')
  await capture(page, info, 'dialog')
  await page.getByTestId('merge-confirm').click()

  await expect(row(page, table.id)).toHaveCount(0)
  await expect(row(page, crema.id)).toContainText('Cooking cream')
  await expect(amount(page, crema.id)).toHaveText('3 cups')
  await expect(row(page, crema.id)).toContainText('Bean Pot, Rice Bake')
  await page.getByTestId('message-undo').click()
  await expect(row(page, table.id)).toBeVisible()
  await expect(row(page, crema.id)).toContainText('Crema', { ignoreCase: true })

  // Merged again, and still one item after a reload, in the count and on the next trip.
  await startMerge(page, table.id)
  await page.getByTestId(`merge-here-${crema.id}`).click()
  await page.getByTestId('merge-confirm').click()
  await expect(row(page, table.id)).toHaveCount(0)
  await page.reload()
  await expect(row(page, crema.id)).toBeVisible()
  await expect(row(page, table.id)).toHaveCount(0)
  await page.getByTestId(`item-recipes-${crema.id}`).click()
  await expect(page.getByTestId(`item-recipes-list-${crema.id}`)).toContainText('Merged with table cream.')
  await capture(page, info, 'merged')

  await buildTrip(request, 'Bean Pot\nRice Bake')
  expect(await names(db)).toEqual(['crema', 'ground beef'])

  // Separated there, both are back.
  await openList(page, (await db.shoppingTrip.findFirstOrThrow({ where: { status: 'ACTIVE' } })).id)
  const again = await item(db, 'crema')
  await page.getByTestId(`item-recipes-${again.id}`).click()
  await page.getByRole('button', { name: 'Separate table cream' }).click()
  await expect.poll(() => names(db)).toEqual(['crema', 'ground beef', 'table cream'])
})

test('a merge for this trip only is not used later, but is remembered', async ({ page, request, db }) => {
  await addRecipes(db, { 'Bean Pot': ['2 cups crema'], 'Rice Bake': ['1 cup table cream'] })
  await openList(page, await buildTrip(request, 'Bean Pot\nRice Bake'))
  const [crema, table] = [await item(db, 'crema'), await item(db, 'table cream')]
  await startMerge(page, table.id)
  await page.getByTestId(`merge-here-${crema.id}`).click()
  await page.getByTestId('merge-always').uncheck()
  await page.getByTestId('merge-confirm').click()
  await expect(amount(page, crema.id)).toHaveText('3 cups')

  await buildTrip(request, 'Bean Pot\nRice Bake')
  expect(await names(db)).toHaveLength(2)
  expect(await db.itemMergeChoice.findMany({ select: { isAlways: true, fromWordings: true, toWordings: true } }))
    .toEqual([{ isAlways: false, fromWordings: ['1 cup table cream'], toWordings: ['2 cups crema'] }])
})

test('asks once about items that may be the same', async ({ page, request, db }, info) => {
  await addRecipes(db, { 'Bean Pot': ['2 onions'], 'Rice Bake': ['1 yellow onion'], 'Pea Soup': ['1 red onion'] })
  const tripId = await buildTrip(request, 'Bean Pot\nRice Bake\nPea Soup')
  await openList(page, tripId)
  const question = page.getByTestId('merge-question')
  await expect(question).toContainText(/Are .*onion.* and .*onion.* the same thing\?/)
  await expect(question).not.toContainText('red onion')
  await capture(page, info, 'question')
  await page.getByTestId('merge-no').click()
  await expect(question).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('trip-title')).toBeVisible()
  await expect(question).toHaveCount(0)
  expect(await names(db)).toHaveLength(3)

  // The answer holds on the next trip, until it is taken back.
  await openList(page, await buildTrip(request, 'Bean Pot\nRice Bake'))
  await expect(question).toHaveCount(0)
  await db.itemMergeChoice.updateMany({ data: { undoneAt: new Date() } })
  await page.reload()
  await page.getByTestId('merge-yes').click()
  await expect(question).toHaveCount(0)
  await expect(amount(page, (await item(db, 'onions')).id)).toHaveText('3')
})

test.describe('on a phone', () => {
  test.use(PHONE)

  test('amounts, merging and the question fit', async ({ page, request, db }, info) => {
    await addRecipes(db, { ...TWO_MEALS, 'Rice Bake': ['1 yellow onion', '2 (14.5 oz) cans diced tomatoes'], 'Bean Pot': ['1 onion, diced'] })
    await openList(page, await buildTrip(request, 'Lentil Bowl\nCorn Tostadas\nRice Bake\nBean Pot'))
    expect(await item(db, 'canned diced tomatoes')).toMatchObject({ section: 'PASTA_CANNED' })
    await expectNoSidewaysScroll(page)
    expect((await box(page.getByTestId('merge-yes'))).height).toBeGreaterThanOrEqual(44)
    const garlic = await item(db, /garlic/)
    expect((await box(page.getByTestId(`item-recipes-${garlic.id}`))).height).toBeGreaterThanOrEqual(40)
    await page.getByTestId(`item-recipes-${garlic.id}`).tap()
    await expect(page.getByTestId(`item-recipes-list-${garlic.id}`)).toBeVisible()
    await expect(checkbox(page, garlic.id)).not.toBeChecked()
    await capture(page, info, 'phone-list')

    await startMerge(page, garlic.id)
    await expect(page.getByTestId('merge-bar')).toBeInViewport()
    await expectNoSidewaysScroll(page)
    const here = page.getByTestId(`merge-here-${(await item(db, /cilantro/)).id}`)
    expect((await box(here)).height).toBeGreaterThanOrEqual(44)
    await capture(page, info, 'phone-choose')
    await here.tap()
    await expect(page.getByTestId('merge-dialog')).toBeInViewport()
    await capture(page, info, 'phone-dialog')
  })
})
