import { buildTrip, item, itemById, items } from './pages/data'
import { checkbox, itemMenu, openList, row } from './pages/screens'
import { expect, test } from './pages/test'

test('recipe changes keep edits and checks, and mark what changed', async ({ page, request, db }) => {
  const tripId = await buildTrip(request, 'White Chicken Chili\nTurkey Taco Skillet')
  await openList(page, tripId)
  const chicken = await item(db, /chicken breasts/i)
  const sourCream = await item(db, /sour cream/i)
  const salsa = await item(db, 'salsa')
  const turkey = await item(db, 'ground turkey')

  await checkbox(page, chicken.id).click()
  await checkbox(page, salsa.id).click()
  const editAmount = async (amount: string) => {
    await itemMenu(page, sourCream.id, 'edit')
    await page.getByTestId('item-edit-qty').fill(amount)
    await page.getByTestId('item-edit-save').click()
  }
  await editAmount('3 cups')
  await page.getByTestId('add-item-name').fill('Candles')
  await page.getByTestId('add-item-btn').click()
  await expect.poll(async () => (await items(db)).map(entry => entry.name)).toContain('Candles')

  // More servings: what was checked or edited keeps its amount and is marked.
  await page.getByTestId('chip-servings-inc-0').click()
  await expect(page.getByTestId('chip-servings-val-0')).toHaveText('7')
  await expect(page.getByTestId(`needs-more-${chicken.id}`)).toContainText('2⅓')
  await expect(page.getByTestId(`needs-more-${sourCream.id}`)).toBeVisible()
  await expect(checkbox(page, chicken.id)).toBeChecked()
  expect(await itemById(db, chicken.id)).toMatchObject({ isChecked: true, quantity: 2, needsMore: true })
  expect(await itemById(db, sourCream.id)).toMatchObject({ quantity: 3, needsMore: true })

  // Unchecking or editing the amount clears the marker.
  await checkbox(page, chicken.id).click()
  await expect(page.getByTestId(`needs-more-${chicken.id}`)).toHaveCount(0)
  await expect(row(page, chicken.id)).toContainText('2⅓')
  await editAmount('4 cups')
  await expect(page.getByTestId(`needs-more-${sourCream.id}`)).toHaveCount(0)
  await expect.poll(() => itemById(db, sourCream.id)).toMatchObject({ quantity: 4, needsMore: false })

  // Removing a recipe drops its unchecked items and marks the checked ones.
  await page.getByTestId('chip-remove-1').click()
  await page.getByTestId('confirm-remove-btn').click()
  await expect(page.getByTestId(`not-needed-${salsa.id}`)).toBeVisible()
  await expect(checkbox(page, salsa.id)).toBeChecked()
  await expect(row(page, turkey.id)).toHaveCount(0)
  expect(await itemById(db, salsa.id)).toMatchObject({ isChecked: true, noLongerNeeded: true })
  expect(await db.groceryItem.findUnique({ where: { id: turkey.id } })).toBeNull()
  expect(await itemById(db, sourCream.id)).toMatchObject({ quantity: 4 })
  await expect(row(page, (await item(db, 'Candles')).id)).toBeVisible()

  // The marker goes when a recipe needs the item again.
  const added = await request.post(`/api/trips/${tripId}/recipes`, { data: { text: 'Turkey Taco Skillet' } })
  expect(added.ok()).toBe(true)
  await page.reload()
  await expect(row(page, salsa.id)).toBeVisible()
  await expect(page.getByTestId(`not-needed-${salsa.id}`)).toHaveCount(0)
  await expect(checkbox(page, salsa.id)).toBeChecked()
})
