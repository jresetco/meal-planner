import { buildTrip, item, itemById } from './pages/data'
import { checkbox, expectNoSidewaysScroll, openList, pasteAndResolve, row } from './pages/screens'
import { expect, test } from './pages/test'

test.use({ viewport: { width: 375, height: 812 } })

// Long names are what pushes a narrow page sideways.
const PASTE = [
  'White Chicken Chili', 'Sushi Crispy Rice (Salmon)', 'Salads', 'Soba Noodles', 'Misc Items',
  '\tExtraordinarilyLongSparklingWaterVarietyPackWithoutAnySpacesAtAll', '\tFrozen Sweet Potatoes',
].join('\n')

test('the home page fits', async ({ page, request }) => {
  await buildTrip(request, 'Baked Ziti')
  await page.goto('/')
  await expect(page.getByTestId('active-trip-card')).toBeVisible()
  await expectNoSidewaysScroll(page)
})

test('new trip and review fit', async ({ page }) => {
  await page.goto('/trips/new')
  await expect(page.getByTestId('paste-input')).toBeVisible()
  await expectNoSidewaysScroll(page)

  await pasteAndResolve(page, PASTE)
  await expect(page.getByTestId('review-row-3')).toBeVisible()
  await page.getByTestId('ing-toggle-0').click()
  await expectNoSidewaysScroll(page)
})

test('the list fits, and tapping a row checks it', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, 'White Chicken Chili'))
  const eggs = await item(db, 'eggs')
  await expect(row(page, eggs.id)).toBeVisible()
  await expectNoSidewaysScroll(page)

  await row(page, eggs.id).getByText(/^eggs$/i).click()
  await expect(checkbox(page, eggs.id)).toBeChecked()
  await expect.poll(async () => (await itemById(db, eggs.id)).isChecked).toBe(true)
})

test('the universal list fits', async ({ page, request }) => {
  const added = await request.post('/api/universal-items', {
    data: { name: 'ExtraordinarilyLongSparklingWaterVarietyPackWithoutAnySpacesAtAll', quantity: 12, unit: 'bottle' },
  })
  expect(added.status()).toBe(201)
  await page.goto('/universal')
  await expect(page.getByTestId('universal-open')).toBeVisible()
  await expectNoSidewaysScroll(page)
})
