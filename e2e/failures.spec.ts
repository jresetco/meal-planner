import { buildTrip, createTrip, item, itemById, tripStatus } from './pages/data'
import { checkbox, openList } from './pages/screens'
import { expect, test } from './pages/test'

const fail = { status: 500, json: { error: 'Test failure' } }

// One that gets no proper answer is kept and sent again: see offline.spec.ts.
test('a check-off that the server refuses is undone with a message', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/\/items\/.* 400/)
  await openList(page, await buildTrip(request, 'Baked Ziti'))
  const eggs = await item(db, 'eggs')
  await page.route('**/api/trips/*/items/*', route =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 400, json: { error: 'Test refusal' } })
      : route.fallback())

  await checkbox(page, eggs.id).click()
  await expect(page.getByTestId('message')).toHaveText('Eggs: Test refusal.')
  await expect(checkbox(page, eggs.id)).not.toBeChecked()
  expect((await itemById(db, eggs.id)).isChecked).toBe(false)
})

test('a build that fails shows an error and keeps the review', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/\/build .* 500/)
  const tripId = await createTrip(request, 'Baked Ziti')
  await page.goto(`/trips/${tripId}/review`)
  await page.route('**/api/trips/*/build', route => route.fulfill(fail))

  await page.getByTestId('build-btn').click()
  await expect(page.getByTestId('message')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/trips/${tripId}/review$`))
  await expect(page.getByTestId('review-row-0')).toContainText('Baked Ziti')
  await expect(page.getByTestId('build-btn')).toBeEnabled()
  expect(await tripStatus(db, tripId)).toBe('REVIEW')
})

for (const path of [
  '/', '/trips/new', '/trips/some-trip/review', '/trips/some-trip', '/universal', '/simple-meals',
  '/settings/section-order', '/dashboard',
]) {
  test(`signed out, ${path} redirects to sign-in`, async ({ signedOutPage: page }) => {
    await page.goto(path)
    await expect(page).toHaveURL(/\/auth\/login(\?.*)?$/)
  })
}
