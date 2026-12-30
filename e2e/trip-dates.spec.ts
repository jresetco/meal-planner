// The start date of a new trip: today where the user is.
import type { Page } from '@playwright/test'
import { finishTrip, trip, buildTrip } from './pages/data'
import { capture, expect, test } from './pages/phone'

const day = (date: Date | null) => date && date.toISOString().slice(0, 10)
const start = (page: Page) => page.getByTestId('trip-start')
const end = (page: Page) => page.getByTestId('trip-end')

async function resolve(page: Page): Promise<string> {
  await page.getByTestId('resolve-btn').click()
  await expect(page).toHaveURL(/\/trips\/[^/]+\/review$/)
  return new URL(page.url()).pathname.split('/')[2]
}

for (const { timezoneId, now, today, week } of [
  // Still the day before in UTC, and already the day after.
  { timezoneId: 'Pacific/Auckland', now: '2026-12-31T20:00:00Z', today: '2027-01-01', week: 'Week of Jan 1' },
  { timezoneId: 'America/Los_Angeles', now: '2027-01-01T04:00:00Z', today: '2026-12-31', week: 'Week of Dec 31' },
]) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId })

    // A hydration mismatch would be a console error, which fails the test.
    test('a new trip starts today, and names itself after it', async ({ page, db }) => {
      await page.clock.setFixedTime(new Date(now))
      await page.goto('/trips/new')
      await expect(start(page)).toHaveValue(today)
      await expect(end(page)).toHaveValue('')
      await expect(page.getByTestId('trip-label')).toHaveAttribute('placeholder', week)
      await page.getByTestId('paste-input').fill('Baked Ziti')
      const id = await resolve(page)
      const stored = await trip(db, id)
      expect([day(stored.startDate), stored.endDate, stored.label]).toEqual([today, null, null])
      await expect(page.locator('main')).toContainText(week)
      await expect(page.locator('main')).not.toContainText('From ')
    })
  })
}

test('the start date can be changed or cleared, and stays so when editing the trip', async ({ page, db }) => {
  await page.goto('/trips/new')
  await expect(start(page)).not.toHaveValue('')
  await start(page).fill('2027-03-04')
  await end(page).fill('2027-03-09')
  await page.getByTestId('paste-input').fill('Baked Ziti')
  const id = await resolve(page)
  await expect(page.locator('main')).toContainText('Mar 4 to Mar 9')
  await page.getByRole('link', { name: 'Back to edit' }).click()
  await expect(start(page)).toHaveValue('2027-03-04')
  await expect(end(page)).toHaveValue('2027-03-09')
  expect(day((await trip(db, id)).startDate)).toBe('2027-03-04')

  await start(page).fill('')
  await end(page).fill('')
  await page.getByTestId('resolve-btn').click()
  await page.getByTestId('confirm-replace-btn').click()
  await expect(page).toHaveURL(url => url.pathname.endsWith('/review') && !url.pathname.includes(id))
  const next = new URL(page.url()).pathname.split('/')[2]
  expect((await trip(db, next)).startDate).toBeNull()
  await page.getByRole('link', { name: 'Back to edit' }).click()
  await expect(page.getByTestId('paste-input')).toHaveValue('Baked Ziti')
  await expect(start(page)).toHaveValue('')
})

test('the list of a finished trip starts a new one today', async ({ page, request, db }) => {
  const id = await buildTrip(request, 'Baked Ziti')
  await finishTrip(request, id)
  await db.shoppingTrip.update({
    where: { id }, data: { startDate: new Date('2026-01-05'), endDate: new Date('2026-01-10') },
  })
  await page.goto(`/trips/new?from=${id}`)
  await expect(page.getByTestId('paste-input')).toHaveValue('Baked Ziti')
  await expect(start(page)).toHaveValue(await page.evaluate(() => new Date().toLocaleDateString('sv-SE')))
  await expect(end(page)).toHaveValue('')
})

test('an end date before the start date is pointed out at once', async ({ page, db }, info) => {
  await page.clock.setFixedTime(new Date('2026-12-29T12:00:00Z'))
  await page.goto('/trips/new')
  const problem = page.getByTestId('trip-dates-error')
  await end(page).fill('2026-12-20')
  await expect(problem).toBeVisible()
  await expect(end(page)).toHaveAttribute('aria-invalid', 'true')
  await capture(page, info, 'dates')
  await page.getByTestId('resolve-btn').click()
  await expect(end(page)).toBeFocused()
  expect(await db.shoppingTrip.count()).toBe(0)
  await start(page).fill('')
  await expect(problem).toBeHidden()
  await resolve(page)
})
