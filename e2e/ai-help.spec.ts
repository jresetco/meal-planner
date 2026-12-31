import { isOnList, items, tripStatus } from './pages/data'
import { buildFromReview, pasteAndResolve } from './pages/screens'
import { expect, test } from './pages/test'
import { IS_AI_OFF } from './support/env'

const NOTICE = "Couldn't reach the AI helper, so some meals may need your pick."

test('an AI that never answers holds up neither the review nor the build', async ({ page, db, ai }) => {
  // The browser gives up after 120 seconds; the app's own limits are 25 per call and 75 per request.
  test.setTimeout(240_000)
  await ai.setMode('silent')
  await page.goto('/trips/new')
  await page.getByTestId('paste-input').fill('White Chicken Chili\nBaked Ziti\nSalads\nTaco night\nMisc Items\n\tQuinoa')
  await page.getByTestId('resolve-btn').click()
  await expect(page).toHaveURL(/\/trips\/[^/]+\/review$/, { timeout: 85_000 })
  const tripId = new URL(page.url()).pathname.split('/')[2]

  await expect(page.getByTestId('ai-notice')).toHaveText(NOTICE)
  await expect(page.getByTestId('row-status-0')).toHaveText('Matched')
  await expect(page.getByTestId('row-status-2')).toHaveText('Unmatched')
  await expect(page.getByTestId('loose-row-quinoa')).toBeVisible()
  // One call for the list, then one per unknown meal, none of them repeated.
  expect((await ai.requests()).map(call => call.call)).toEqual(['structure', 'classify', 'classify'])

  await page.getByTestId('remove-line-3').click()
  await page.getByTestId('remove-line-2').click()
  await expect(page.getByTestId('review-row-2')).toHaveCount(0)
  await page.getByTestId('build-btn').click()
  await expect(page).toHaveURL(new RegExp(`/trips/${tripId}$`), { timeout: 85_000 })
  expect(await tripStatus(db, tripId)).toBe('ACTIVE')
  const names = (await items(db)).filter(isOnList).map(row => row.name.toLowerCase())
  for (const name of ['chicken broth', 'ziti pasta', 'quinoa']) expect(names).toContain(name)
})

test('the review says when the AI could not be reached', async ({ page, ai }) => {
  if (!IS_AI_OFF) await ai.setMode('no_key')
  await pasteAndResolve(page, 'Taco night\nBaked Ziti')
  await expect(page.getByTestId('ai-notice')).toHaveText(NOTICE)
  await expect(page.getByTestId('row-status-0')).toHaveText('Unmatched')
})

test('the review says nothing about the AI when it answered', async ({ page }) => {
  test.skip(IS_AI_OFF, 'needs the AI to answer')
  const tripId = await pasteAndResolve(page, 'Taco night')
  await expect(page.getByTestId('row-status-0')).toHaveText('Manual entry')
  await expect(page.getByTestId('ai-notice')).toHaveCount(0)
  await buildFromReview(page, tripId)
})
