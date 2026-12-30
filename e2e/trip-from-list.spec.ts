import { STORE_SECTIONS } from '@/lib/constants'
import { REAL_LIST } from '@/lib/trips/fixture'
import { isOnList, items, listInOrder, tripStatus } from './pages/data'
import { buildFromReview, expectListOrder, slug } from './pages/screens'
import { expect, test } from './pages/test'
import { IS_AI_OFF } from './support/env'

const LOOSE = [
  'Eggs', 'Bread', 'Pasta', 'Berries', 'Cuties', 'Yogurt', 'Cottage Cheese', 'Frozen Veggies', 'Quinoa',
  'Frozen Sweet Potatoes',
]

/** Meal, status and something its card shows, in pasted order. */
const ROWS: [string, string, RegExp][] = [
  ['Tofu Stir Fry', 'Manual entry', /firm tofu/i],
  ['White Chicken Chili', 'Matched', /White Chicken Chili/],
  ['Burgers + fries', 'Manual entry', /frozen fries/i],
  ['Sushi Crispy Rice', 'Matched', /Sushi Crispy Rice \(Salmon\)/],
  ['Salads', 'Manual entry', /salad mix/i],
  ['Chicken Gyros', 'Manual entry', /pickled onions/i],
  ['1-pan dumpling bake', 'Manual entry', /frozen dumplings/i],
  ['Soba Noodles', 'Pick one', /Soba Noodles/],
]

test('the real pasted list becomes a sorted shopping list', async ({ page, db, ai }) => {
  test.skip(IS_AI_OFF, 'needs the AI to draft a simple meal')
  await page.goto('/')
  await page.getByTestId('new-trip-btn').click()
  await page.getByTestId('paste-input').fill(REAL_LIST)
  await page.getByTestId('resolve-btn').click()
  await expect(page).toHaveURL(/\/trips\/[^/]+\/review$/)
  const tripId = new URL(page.url()).pathname.split('/')[2]

  await expect(page.getByTestId('review-summary')).toContainText('8 meals')
  for (const [n, [, status, shown]] of ROWS.entries()) {
    await expect(page.getByTestId(`row-status-${n}`), `row ${n}`).toHaveText(status)
    await expect(page.getByTestId(`review-row-${n}`), `row ${n}`).toContainText(shown)
  }
  await expect(page.getByTestId('review-row-8')).toHaveCount(0)

  for (const name of LOOSE) await expect(page.getByTestId(`loose-row-${slug(name)}`)).toBeVisible()
  await expect(page.locator('[data-testid^="loose-row-"]')).toHaveCount(LOOSE.length)
  await expect(page.getByTestId('loose-row-frozen-veggies')).toContainText('Costco')
  await expect(page.getByTestId('loose-row-eggs')).toContainText(/already a recurring buy/i)
  await expect(page.getByTestId('loose-every-bread')).toHaveAttribute('aria-pressed', 'true')

  await expect(page.getByTestId('build-btn')).toBeDisabled()
  await page.locator('[data-testid^="recipe-result-7-"]').filter({ hasText: 'Cold Sesame Soba Noodles' }).click()
  await expect(page.getByTestId('row-status-7')).toHaveText('Matched')

  const salads = page.getByTestId('review-row-4')
  for (const name of [/salad mix/i, /cherry tomatoes/i, /salad dressing/i]) {
    await expect(salads.getByRole('checkbox', { name })).toBeChecked()
  }
  expect((await ai.requests()).filter(call => call.call === 'classify').map(call => call.prompt).join())
    .toContain('Salads')

  await buildFromReview(page, tripId)
  await expect.poll(() => tripStatus(db, tripId)).toBe('ACTIVE')

  const list = (await items(db)).filter(isOnList)
  const names = list.map(row => row.name.toLowerCase())
  for (const expected of [
    /firm tofu/, /chicken breasts/, /cannellini/, /red onion/, /frozen fries/, /sushi rice/, /salmon/, /salad mix/,
    /tzatziki/, /pickled onions/, /hummus/, /frozen dumplings/, /soba noodles/, /^eggs$/, /^milk$/, /^coffee$/,
    /^bread$/, /^quinoa$/, /frozen sweet potatoes/,
  ]) {
    expect(names.filter(name => expected.test(name)), `${expected} in ${names}`).not.toHaveLength(0)
  }
  // Staples and the unticked recurring buy stay off; a name listed twice is kept once, at the store.
  for (const absent of ['salt', 'olive oil', 'paper towels', 'peanut butter']) expect(names).not.toContain(absent)
  expect(names.filter(name => name === 'frozen veggies')).toHaveLength(1)
  expect(list.find(row => row.name.toLowerCase() === 'frozen veggies')?.section).toBe('COSTCO')

  await expectListOrder(page, db)
  const ordered = await listInOrder(db)
  expect(ordered.at(-1)?.section).toBe('COSTCO')
  for (const { value, label } of STORE_SECTIONS) {
    if (!ordered.some(row => row.section === value)) continue
    await expect(page.getByRole('heading').filter({ hasText: label }).first()).toBeVisible()
  }
})
