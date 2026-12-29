import { TEST_COMMIT } from './support/env'
import { RECIPES } from './support/seed-data'
import { expect, test } from './support/test'

test('signed out, the home page redirects to sign-in', async ({ signedOutPage: page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/auth\/login$/)
})

test('signed in, the recipes page shows a seeded recipe', async ({ page }) => {
  await page.goto('/recipes')
  await expect(page.getByText(RECIPES[0].name, { exact: true })).toBeVisible()
})

test('the health check reaches the database and names the running commit', async ({ request }) => {
  const response = await request.get('/api/health')
  expect(response.status()).toBe(200)
  expect(await response.json()).toMatchObject({ ok: true, db: true, commit: TEST_COMMIT })
})
