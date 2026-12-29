import { buildTrip, finishTrip, isOnList, item, itemById, items, listInOrder } from './pages/data'
import { checkbox, expectListOrder, itemMenu, moveItem, openList, row } from './pages/screens'
import { expect, test } from './pages/test'

const CHILI = 'White Chicken Chili'

test('a checked item drops to the bottom of its section and comes back', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, CHILI))
  const eggs = await item(db, 'eggs')
  const dairy = async () =>
    (await listInOrder(db)).filter(entry => entry.section === eggs.section).map(entry => entry.id)
  expect((await dairy())[0]).toBe(eggs.id)

  await checkbox(page, eggs.id).click()
  await expect.poll(async () => (await dairy()).at(-1)).toBe(eggs.id)
  await expectListOrder(page, db)

  await checkbox(page, eggs.id).click()
  await expect.poll(async () => (await dairy())[0]).toBe(eggs.id)
  await expectListOrder(page, db)
})

test('quick check-offs are all kept', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, CHILI))
  const five = (await listInOrder(db)).slice(0, 5)
  for (const entry of five) await checkbox(page, entry.id).click()

  await expect.poll(async () => (await items(db)).filter(entry => entry.isChecked).length).toBe(5)
  await page.reload()
  for (const entry of five) await expect(checkbox(page, entry.id)).toBeChecked()
  await expectListOrder(page, db)
})

test('adding, editing, moving and keeping an item', async ({ page, request, db }) => {
  const tripId = await buildTrip(request, CHILI)
  await openList(page, tripId)

  await page.getByTestId('add-item-name').fill('Birthday candles')
  await page.getByTestId('add-item-qty').fill('2')
  await page.getByTestId('add-item-btn').click()
  await expect.poll(async () => (await items(db)).map(entry => entry.name)).toContain('Birthday candles')
  const candles = await item(db, 'Birthday candles')
  expect(candles).toMatchObject({ quantity: 2, origin: 'MANUAL' })
  await expect(row(page, candles.id)).toContainText('Birthday candles')

  await itemMenu(page, candles.id, 'edit')
  await page.getByTestId('item-edit-name').fill('Party candles')
  await page.getByTestId('item-edit-qty').fill('3')
  await page.getByTestId('item-edit-save').click()
  await expect(row(page, candles.id)).toContainText('Party candles')
  await expect.poll(() => itemById(db, candles.id)).toMatchObject({ name: 'Party candles', quantity: 3 })

  const sourCream = await item(db, /sour cream/i)
  await moveItem(page, sourCream.id, 'FROZEN')
  await expect.poll(async () => (await itemById(db, sourCream.id)).section).toBe('FROZEN')
  await expectListOrder(page, db)

  await itemMenu(page, candles.id, 'keep')
  await expect.poll(async () => (await db.universalItem.findMany()).map(entry => entry.name)).toEqual(['Party candles'])
  expect((await itemById(db, candles.id)).origin).toBe('UNIVERSAL')

  // The next trip has the item in the section it was moved to, and the kept item.
  await finishTrip(request, tripId)
  await openList(page, await buildTrip(request, CHILI))
  expect((await item(db, /sour cream/i)).section).toBe('FROZEN')
  await expect(row(page, (await item(db, 'Party candles')).id)).toBeVisible()
})

test('a hidden item can be brought back, and always hiding makes a staple', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, CHILI))
  const coffee = await item(db, 'coffee')

  await itemMenu(page, coffee.id, 'hide')
  await expect(row(page, coffee.id)).toHaveCount(0)
  await expect.poll(async () => (await itemById(db, coffee.id)).isHidden).toBe(true)
  await page.getByTestId('message-undo').click()
  await expect(row(page, coffee.id)).toBeVisible()
  await expect.poll(async () => (await itemById(db, coffee.id)).isHidden).toBe(false)

  const onion = await item(db, /yellow onion/i)
  await itemMenu(page, onion.id, 'hide-always')
  await expect(row(page, onion.id)).toHaveCount(0)
  await expect.poll(() => db.pantryStaple.count({ where: { ingredientName: { contains: 'onion' } } })).toBe(1)

  await buildTrip(request, CHILI)
  expect((await item(db, /yellow onion/i)).isStaple).toBe(true)
})

test('"check you have" answered both ways', async ({ page, request, db }) => {
  await db.pantryStaple.create({
    data: { householdId: 'default-household', ingredientName: 'sour cream', mode: 'CHECK_FIRST' },
  })
  await openList(page, await buildTrip(request, CHILI))
  const paprika = await item(db, /smoked paprika/i)
  const sourCream = await item(db, /sour cream/i)
  await expect(row(page, paprika.id)).toHaveCount(0)

  await page.getByTestId('stock-section-toggle').click()
  await page.getByTestId(`stock-need-${paprika.id}`).click()
  await expect(row(page, paprika.id)).toBeVisible()
  await page.getByTestId(`stock-have-${sourCream.id}`).click()
  await expect(page.getByTestId(`stock-have-${sourCream.id}`)).toHaveCount(0)
  await expect(row(page, sourCream.id)).toHaveCount(0)

  await expect.poll(async () => (await itemById(db, paprika.id)).stockCheck).toBe('NEED')
  await expect.poll(async () => (await itemById(db, sourCream.id)).stockCheck).toBe('HAVE')
  await expectListOrder(page, db)
})

test('pantry staples are on the excluded tab', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, CHILI))
  const excluded = (await items(db)).filter(entry => entry.isStaple)
  expect(excluded.map(entry => entry.name.toLowerCase()).sort()).toEqual(['olive oil', 'salt'])
  expect(excluded.some(isOnList)).toBe(false)

  await expect(page.getByTestId('tab-excluded')).toContainText('2')
  await page.getByTestId('tab-excluded').click()
  await expect(page.getByTestId('tab-excluded')).toHaveAttribute('aria-selected', 'true')
  for (const entry of excluded) await expect(page.getByTestId(`excluded-${entry.id}`)).toContainText(entry.name)
  await expect(page.locator('[data-testid^="excluded-"]')).toHaveCount(2)
  await page.getByTestId('tab-active').click()
  await expectListOrder(page, db)
})
