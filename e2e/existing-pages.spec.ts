import type { Page } from '@playwright/test'
import { MEAL_PLAN, RECIPES } from './support/seed-data'
import { expect, test } from './pages/test'

const heading = (name: string) => (page: Page) => page.getByRole('heading', { name }).first()
const text = (value: string | RegExp) => (page: Page) => page.getByText(value).first()

/** Path, and something that shows once the page has its data. */
const PAGES: [string, (page: Page) => ReturnType<Page['getByText']>][] = [
  ['/dashboard', heading('Dashboard')],
  // The plan's name is the value of a text box, so look for its meal count.
  ['/plans', text('3 meals planned')],
  [`/plans/${MEAL_PLAN.id}/grocery-list`, text(/ground turkey/i)],
  ['/recipes', text(RECIPES[0].name)],
  [`/recipes/${RECIPES[0].id}`, heading(RECIPES[0].name)],
  ['/meal-components', heading('Meal Components')],
  ['/grocery', heading('Grocery Lists')],
  ['/settings', heading('Pantry Staples')],
]

for (const [path, loaded] of PAGES) {
  test(`${path} loads without errors`, async ({ page }) => {
    await page.goto(path)
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(loaded(page)).toBeVisible()
    // Errors of requests made after the first content still count.
    await page.waitForLoadState('networkidle')
  })
}
