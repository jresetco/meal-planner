import type { Page } from '@playwright/test'
import { buildTrip, finishTrip, item, items, tripStatus } from './pages/data'
import { openList } from './pages/screens'
import { expect, test } from './pages/test'

async function finishOnScreen(page: Page) {
  await page.getByTestId('finish-trip-btn').click()
  await page.getByTestId('confirm-finish-btn').click()
  await expect(page.getByRole('dialog')).toBeHidden()
}

test('a finished trip is read-only and can be reopened', async ({ page, request, db }) => {
  const tripId = await buildTrip(request, 'Turkey Taco Skillet')
  await openList(page, tripId)
  await finishOnScreen(page)
  await expect.poll(() => tripStatus(db, tripId)).toBe('FINISHED')

  await openList(page, tripId)
  await expect(page.getByTestId('finished-note')).toBeVisible()
  await expect(page.getByTestId('finish-trip-btn')).toHaveCount(0)
  await expect(page.getByTestId('add-open-btn')).toHaveCount(0)
  await expect(page.getByTestId('add-item-name')).toHaveCount(0)
  await expect(page.locator('[data-testid^="item-menu-"], [role=toolbar]')).toHaveCount(0)
  await expect(page.getByTestId('recipe-chip-0')).toBeHidden()
  await page.getByTestId('recipes-toggle').click()
  await expect(page.getByTestId('recipe-chip-0')).toHaveText(/^Turkey Taco Skillet\d+ servings$/)
  await expect(page.locator('[data-testid^="item-check-"]:not([disabled])')).toHaveCount(0)
  await expect(page.getByText(/^ground turkey$/i)).toBeVisible()

  await page.goto('/')
  await expect(page.getByTestId('history-trip-0')).toBeVisible()
  await page.getByTestId('reopen-trip-0').click()
  await expect(page.getByTestId('active-trip-card')).toBeVisible()
  await expect.poll(() => tripStatus(db, tripId)).toBe('ACTIVE')
})

test('reopening is refused while another trip is active', async ({ page, request, db }) => {
  const first = await buildTrip(request, 'Turkey Taco Skillet')
  await finishTrip(request, first)
  const second = await buildTrip(request, 'Baked Ziti')

  await page.goto('/')
  await page.getByTestId('reopen-trip-0').click()
  await expect(page.getByTestId('reopen-refused-0')).toBeVisible()
  expect(await tripStatus(db, first)).toBe('FINISHED')
  expect(await tripStatus(db, second)).toBe('ACTIVE')
})

test('universal items carry over to the next trip, recipe items do not', async ({ page, request, db }) => {
  const added = await request.post('/api/universal-items', { data: { name: 'AA batteries' } })
  expect(added.status()).toBe(201)
  const first = await buildTrip(request, 'Turkey Taco Skillet')
  await item(db, 'ground turkey')
  await openList(page, first)
  await finishOnScreen(page)
  await expect.poll(() => tripStatus(db, first)).toBe('FINISHED')

  const second = await buildTrip(request, 'Baked Ziti')
  await openList(page, second)
  const batteries = await item(db, 'AA batteries')
  expect(batteries).toMatchObject({ origin: 'UNIVERSAL', isChecked: false })
  await expect(page.getByTestId(`item-${batteries.id}`)).toBeVisible()
  expect((await items(db, second)).map(entry => entry.name.toLowerCase())).not.toContain('ground turkey')
  await expect(page.getByText(/^ground turkey$/i)).toHaveCount(0)
})
