// The review page's buttons: check all, pantry staple, recurring buy, discard edits, remove a meal, add an ingredient.
import type { Page } from '@playwright/test'
import { buildTrip, createTrip, item, items } from './pages/data'
import { box, capture, expect, PHONE, test } from './pages/phone'
import {
  actionsButton, buildFromReview, expectNoSidewaysScroll, itemMenu, openList, openRecipes, pasteAndResolve, row,
} from './pages/screens'
import { IS_AI_OFF } from './support/env'

const CHILI = 'White Chicken Chili'
/** The seeded chili's ingredients, by their number on the page. */
const [ONION, GARLIC, PAPRIKA, SOUR_CREAM, SALT] = [1, 2, 5, 7, 9]

const line = (db: Parameters<typeof items>[0], tripId: string, position = 0) =>
  db.tripRecipe.findFirstOrThrow({ where: { tripId, position } })
const ingredient = (page: Page, index: number, name: RegExp) =>
  page.getByTestId(`review-row-${index}`).getByRole('checkbox', { name })
const openIngredients = (page: Page, index = 0) => page.getByTestId(`ing-toggle-${index}`).click()

/** The buttons in a meal's row that are hard to hit with a thumb. */
const smallButtons = (page: Page, testId: RegExp) => page.locator('main button, main label').evaluateAll((elements, source) =>
  elements.flatMap(element => {
    const id = element.getAttribute('data-testid') ?? element.querySelector('input')?.getAttribute('data-testid') ?? ''
    const { width, height } = element.getBoundingClientRect()
    return new RegExp(source).test(id) && width > 0 && Math.min(width, height) < 44 ? [`${id} ${width}x${height}`] : []
  }), testId.source)

for (const { device, options } of [
  { device: 'on a computer', options: { viewport: { width: 1280, height: 900 } } },
  { device: 'on a phone', options: PHONE },
]) {
  test.describe(device, () => {
    test.use(options)
    const isPhone = options === PHONE

    test('one box ticks and unticks all ingredients of a meal, extras included', async ({ page, db }) => {
      const tripId = await pasteAndResolve(page, `${CHILI}\n\tcorn chips\nPicnic\n\tbread\n\tcheese`)
      const excluded = async (position: number) => (await line(db, tripId, position)).excludedIngredients.length
      let requests = 0
      page.on('request', request => {
        if (request.method() === 'PATCH') requests++
      })
      await openIngredients(page)
      const all = page.getByTestId('ing-all-0')
      const label = page.locator('label', { has: all })
      await expect(label).toHaveText('Uncheck all')
      await expect(all).toBeChecked()

      await all.click()
      await expect(ingredient(page, 0, /garlic/)).not.toBeChecked()
      await expect(ingredient(page, 0, /corn chips/)).not.toBeChecked()
      await expect(label).toHaveText('Check all')
      await expect.poll(() => excluded(0)).toBe(11)
      expect(requests).toBe(1)

      await ingredient(page, 0, /garlic/).click()
      await expect(all).toBeChecked({ indeterminate: true })
      await expect(label).toHaveText('Check all')
      await expect.poll(() => excluded(0)).toBe(10)
      await page.reload()
      await openIngredients(page)
      await expect(all).toBeChecked({ indeterminate: true })
      await expect(ingredient(page, 0, /garlic/)).toBeChecked()

      // With the keyboard, from "some" to all.
      await all.focus()
      await page.keyboard.press('Space')
      await expect(label).toHaveText('Uncheck all')
      await expect(ingredient(page, 0, /corn chips/)).toBeChecked()
      await expect.poll(() => excluded(0)).toBe(0)

      await page.getByTestId('ing-all-1').click()
      for (const name of [/bread/, /cheese/]) await expect(ingredient(page, 1, name)).not.toBeChecked()
      await expect.poll(() => excluded(1)).toBe(2)
      await page.getByTestId('ing-all-1').click()
      await page.getByTestId('ing-all-0').click()
      await expect.poll(() => excluded(0)).toBe(11)
      await buildFromReview(page, tripId)
      expect((await items(db)).filter(entry => entry.origin === 'RECIPE').map(entry => entry.name)).toEqual(['bread', 'cheese'])
    })

    test('an ingredient becomes a pantry staple in every meal, and back', async ({ page, db }, info) => {
      const tripId = await pasteAndResolve(page, `${CHILI}\nThai Basil Pork\nPicnic\n\tgarlic\n\tbread`)
      await expect(page.getByTestId('icon-legend')).toBeVisible()
      await openIngredients(page, 0)
      await openIngredients(page, 1)
      const garlic = page.getByTestId(`ing-pantry-0-${GARLIC}`)
      const others = [page.getByTestId('ing-pantry-1-3'), page.getByTestId('ing-pantry-2-0')]
      await expect(garlic).toHaveAccessibleName('Add to pantry')
      await expect(garlic).toHaveAttribute('title', 'Add to pantry')
      await expect(garlic).toHaveAttribute('aria-pressed', 'false')
      // A staple from before shows as one.
      await expect(page.getByTestId(`ing-pantry-0-${SALT}`)).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId(`ing-pantry-0-${PAPRIKA}`)).toHaveAttribute('aria-pressed', 'false')

      const staple = () => db.pantryStaple.findFirst({ where: { ingredientName: 'garlic' } })
      await garlic.click()
      for (const button of [garlic, ...others]) await expect(button).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('li', { has: garlic }).last()).toContainText('pantry staple')
      await expect.poll(staple).toMatchObject({ isActive: true, mode: 'ALWAYS_HAVE' })
      await capture(page, info, 'pantry-on')

      await others[0].click()
      for (const button of [garlic, ...others]) await expect(button).toHaveAttribute('aria-pressed', 'false')
      await expect.poll(staple).toMatchObject({ isActive: false })

      // One that was there before is not taken away.
      await page.getByTestId(`ing-pantry-0-${SALT}`).click()
      await expect(page.getByTestId('message')).toContainText('Settings')
      await expect(page.getByTestId(`ing-pantry-0-${SALT}`)).toHaveAttribute('aria-pressed', 'true')

      await garlic.focus()
      await page.keyboard.press('Enter')
      await expect(garlic).toHaveAttribute('aria-pressed', 'true')
      await expect.poll(staple).toMatchObject({ isActive: true })
      await page.reload()
      await openIngredients(page, 0)
      await expect(garlic).toHaveAttribute('aria-pressed', 'true')
      await buildFromReview(page, tripId)
      const built = await item(db, 'garlic')
      expect(built).toMatchObject({ isStaple: true, mealNames: [CHILI, 'Thai Basil Pork', 'Picnic'] })
      await expect(row(page, built.id)).toHaveCount(0)
      await page.getByTestId('tab-excluded').click()
      await expect(page.getByTestId(`excluded-${built.id}`)).toBeVisible()
    })

    test('an ingredient becomes a recurring buy without doubling its amount, and back', async ({ page, db }) => {
      const tripId = await pasteAndResolve(page, `${CHILI}\nPicnic\n\tmilk\n\tpaper towels`)
      const buyNames = async () => (await db.recurringGroceryItem.findMany()).map(buy => buy.name.toLowerCase()).sort()
      await openIngredients(page)
      const button = page.getByTestId(`ing-recurring-0-${SOUR_CREAM}`)
      await expect(button).toHaveAccessibleName('Add to recurring buys')
      await expect(page.getByTestId('ing-recurring-1-0')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId('ing-recurring-1-1')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId('recurring-paper-towels')).not.toBeChecked()

      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId('recurring-sour-cream')).toBeChecked()
      await expect.poll(buyNames).toContain('sour cream')
      await button.click()
      await expect(page.getByTestId('recurring-sour-cream')).toHaveCount(0)
      await expect.poll(buyNames).toEqual(['coffee', 'eggs', 'milk', 'paper towels'])

      await button.click()
      await expect.poll(buyNames).toContain('sour cream')
      await page.reload()
      await openIngredients(page)
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId('recurring-sour-cream')).toBeChecked()
      await buildFromReview(page, tripId)
      const built = await item(db, 'sour cream')
      expect(built).toMatchObject({ quantity: 0.5, unit: 'cup', mealNames: [CHILI, 'Recurring'] })
      await expect(row(page, built.id)).toContainText('Recurring')
    })

    test('a button that fails goes back and says so', async ({ page, db, expectedErrors }) => {
      expectedErrors.push(/household-items .* 500/)
      await pasteAndResolve(page, CHILI)
      await openIngredients(page)
      await page.route('**/household-items', route => route.fulfill({ status: 500, json: { error: 'Test failure' } }))
      for (const testId of [`ing-pantry-0-${ONION}`, `ing-recurring-0-${ONION}`]) {
        await page.getByTestId(testId).click()
        await expect(page.getByTestId('message')).toContainText('Test failure')
        await expect(page.getByTestId(testId)).toHaveAttribute('aria-pressed', 'false')
      }
      expect(await db.pantryStaple.count()).toBe(3)
    })

    test('discarding edits brings back the first review, without the AI', async ({ page, db, ai }, info) => {
      test.skip(IS_AI_OFF, 'needs the AI to draft a simple meal')
      const tripId = await pasteAndResolve(page, `${CHILI}\nSalads\nBaked Ziti\nMisc Items\n\tQuinoa`)
      const discard = page.getByTestId('discard-edits-btn')
      await expect(discard).toBeDisabled()
      const calls = (await ai.requests()).length

      await page.getByTestId('servings-inc-0').click()
      await openIngredients(page)
      await ingredient(page, 0, /garlic/).click()
      await page.getByTestId('ing-add-0').fill('2 cups rice')
      await page.getByTestId('ing-add-btn-0').click()
      await expect(ingredient(page, 0, /rice/)).toBeChecked()
      await page.getByTestId(`ing-pantry-0-${ONION}`).click()
      await page.getByTestId(`ing-recurring-0-${SOUR_CREAM}`).click()
      await page.getByTestId('ing-remove-1-0').click()
      await page.getByTestId('remove-line-2').click()
      await page.getByTestId('loose-until-quinoa').click()
      await page.getByTestId('recurring-eggs').click()
      await expect(page.getByTestId('loose-until-quinoa')).toHaveAttribute('aria-pressed', 'true')
      await expect(discard).toBeEnabled()

      await discard.click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText('stay saved')
      await capture(page, info, 'discard-dialog')
      await page.getByTestId('cancel-discard-btn').click()
      await expect(page.getByTestId('servings-val-0')).toHaveText('7')

      await discard.click()
      await page.getByTestId('confirm-discard-btn').click()
      await expect(dialog).toBeHidden()
      const checkRestored = async () => {
        await expect(page.getByTestId('review-row-2')).toContainText('Baked Ziti')
        await expect(page.getByTestId('servings-val-0')).toHaveText('6')
        await expect(ingredient(page, 1, /salad mix/)).toBeChecked()
        await expect(page.getByTestId('loose-every-quinoa')).toHaveAttribute('aria-pressed', 'true')
        await expect(page.getByTestId('recurring-eggs')).toBeChecked()
        await expect(discard).toBeDisabled()
        await openIngredients(page)
        await expect(ingredient(page, 0, /garlic/)).toBeChecked()
        await expect(ingredient(page, 0, /rice/)).toHaveCount(0)
        // What was saved for the household stays.
        await expect(page.getByTestId(`ing-pantry-0-${ONION}`)).toHaveAttribute('aria-pressed', 'true')
        await expect(page.getByTestId(`ing-recurring-0-${SOUR_CREAM}`)).toHaveAttribute('aria-pressed', 'true')
        await expect(page.getByTestId('recurring-sour-cream')).not.toBeChecked()
      }
      await checkRestored()
      await page.reload()
      await checkRestored()
      expect(await db.tripRecipe.count({ where: { tripId } })).toBe(3)
      expect((await ai.requests()).length).toBe(calls)
    })

    test('a meal is removed with a trash can, here and on the list', async ({ page, request }) => {
      await pasteAndResolve(page, `${CHILI}\nBaked Ziti`)
      await expect(page.getByTestId('remove-line-0').locator('svg')).toHaveClass(/lucide-trash/)
      await page.getByTestId('remove-line-0').click()
      await expect(page.getByTestId('review-row-0')).toContainText('Baked Ziti')
      await openList(page, await buildTrip(request, CHILI))
      await expect(page.getByTestId('chip-remove-0').locator('svg')).toHaveClass(/lucide-trash/)
    })

    test('an ingredient added to a recipe is bought on this trip and can be removed', async ({ page, db, expectedErrors }, info) => {
      expectedErrors.push(/\/recipes\/.* 400/)
      const tripId = await pasteAndResolve(page, `${CHILI}\n\tcorn chips`)
      await openIngredients(page)
      const field = page.getByTestId('ing-add-0')
      await expect(page.getByTestId('ing-add-btn-0')).toHaveText('Add ingredient')
      await field.fill('2 cups rice')
      await page.keyboard.press('Enter')
      const extras = page.getByTestId('extras-0')
      await expect(extras).toContainText('rice')
      await expect(extras).toContainText('2 cups')
      await expect(field).toHaveValue('')
      await expect(field).toBeFocused()
      await field.fill('limes')
      await page.getByTestId('ing-add-btn-0').click()
      await expect(extras).toContainText('limes')
      await capture(page, info, 'recipe-open')

      // Refused with the reason, and the text stays to be changed.
      await field.fill('3 limes')
      await page.getByTestId('ing-add-btn-0').click()
      await expect(page.getByTestId('message')).toContainText('already')
      await expect(field).toHaveValue('3 limes')

      await page.getByTestId('extra-remove-0-0').click()
      await expect(extras).not.toContainText('corn chips')
      await page.reload()
      await openIngredients(page)
      await expect(extras.getByRole('checkbox')).toHaveCount(2)
      await buildFromReview(page, tripId)
      expect(await item(db, 'rice')).toMatchObject({ quantity: 2, unit: 'cup', mealNames: [CHILI] })
      expect((await items(db)).map(entry => entry.name)).not.toContain('corn chips')
      expect((await db.recipe.findUniqueOrThrow({ where: { id: 'white-chicken-chili' } })).ingredients).toHaveLength(10)
    })

    test('the buttons work in the dialog of an active trip', async ({ page, request, db, expectedErrors }, info) => {
      expectedErrors.push(/\/recipes\/.* 400/)
      const tripId = await buildTrip(request, 'Baked Ziti')
      await request.post(`/api/trips/${tripId}/recipes`, { data: { text: 'Soba Noodles' } })
      await openList(page, tripId)
      await openRecipes(page)
      await page.getByTestId('chip-resolve-1').click()
      const dialog = page.getByRole('dialog')
      await dialog.locator('[data-testid^="recipe-result-1-"]').filter({ hasText: 'Cold Sesame Soba Noodles' }).click()
      await dialog.getByTestId('ing-toggle-1').click()
      await dialog.getByTestId('ing-add-1').fill('2 limes')
      await dialog.getByTestId('ing-add-btn-1').click()
      await expect(dialog.getByTestId('extras-1')).toContainText('limes')
      await dialog.getByTestId('ing-add-1').fill('limes')
      await dialog.getByTestId('ing-add-btn-1').click()
      // Said inside the dialog, which covers the page's own message.
      await expect(dialog.getByTestId('dialog-message')).toContainText('already')
      await expect(dialog.getByTestId('dialog-message')).toBeInViewport({ ratio: 1 })
      await dialog.getByTestId('dialog-message').getByRole('button', { name: 'Dismiss' }).click()
      await dialog.getByTestId('ing-pantry-1-1').click()
      await dialog.getByTestId('ing-recurring-1-3').click()
      await expect.poll(async () => (await item(db, 'soy sauce')).isStaple).toBe(true)
      await expect.poll(async () => (await item(db, 'cucumber')).mealNames).toEqual(['Cold Sesame Soba Noodles', 'Recurring'])
      expect(await item(db, 'limes')).toMatchObject({ quantity: 2 })
      expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
      await capture(page, info, 'active-dialog')
      await dialog.getByTestId('resolve-done-btn').click()
      await expect(row(page, (await item(db, 'cucumber')).id)).toBeVisible()
    })

    test('an item on the list becomes a recurring buy', async ({ page, request, db }, info) => {
      await openList(page, await buildTrip(request, CHILI))
      const sourCream = await item(db, 'sour cream')
      const recurring = page.getByTestId(`item-recurring-${sourCream.id}`)
      if (isPhone) {
        await page.getByTestId(`item-menu-${sourCream.id}`).click()
        await expect(recurring).toHaveText('Add to recurring buys')
      } else {
        await expect(recurring).toHaveAttribute('title', 'Add to recurring buys')
        await expect(recurring).toHaveAttribute('aria-pressed', 'false')
      }
      await expect(recurring.locator('svg')).toHaveClass(/lucide-refresh-cw/)
      await expect(page.getByTestId(`item-hide-always-${sourCream.id}`).locator('svg')).toHaveClass(/pantry-cabinet/)
      await capture(page, info, 'list-menu')
      await recurring.click()
      await expect(row(page, sourCream.id)).toContainText('Recurring')
      await expect(actionsButton(page, sourCream.id)).toBeFocused()
      expect(await item(db, 'sour cream')).toMatchObject({ id: sourCream.id, quantity: 0.5, unit: 'cup' })
      if (isPhone) {
        await page.getByTestId(`item-menu-${sourCream.id}`).click()
        await expect(page.getByTestId(`item-is-recurring-${sourCream.id}`)).toBeVisible()
        await page.keyboard.press('Escape')
      } else {
        await expect(recurring).toHaveAttribute('aria-pressed', 'true')
        await expect(recurring).toHaveAttribute('title', 'A recurring buy. Press again to undo.')
      }

      await page.getByTestId('message-undo').click()
      await expect(row(page, sourCream.id)).not.toContainText('Recurring')
      await expect.poll(() => db.recurringGroceryItem.count()).toBe(4)

      // The icon takes back what it did as well.
      if (isPhone) return
      await itemMenu(page, sourCream.id, 'recurring')
      await expect(row(page, sourCream.id)).toContainText('Recurring')
      await itemMenu(page, sourCream.id, 'recurring')
      await expect(row(page, sourCream.id)).not.toContainText('Recurring')
      await expect(recurring).toHaveAttribute('aria-pressed', 'false')
      await expect.poll(() => db.recurringGroceryItem.count()).toBe(4)
    })

    test('the review page fits, with controls big enough to hit', async ({ page }, info) => {
      await pasteAndResolve(page, `${CHILI}\n\tExtraordinarilyLongSparklingWaterVarietyPackWithoutAnySpacesAtAll\nPicnic\n\tbread\n\t2 lb cheese`)
      await openIngredients(page)
      await page.getByTestId(`ing-pantry-0-${GARLIC}`).click()
      await page.getByTestId(`ing-recurring-0-${SOUR_CREAM}`).click()
      await expect(page.getByTestId('recurring-sour-cream')).toBeChecked()
      await expectNoSidewaysScroll(page)
      // One line.
      expect((await box(page.getByTestId('icon-legend'))).height).toBeLessThan(30)
      if (isPhone) {
        expect(await smallButtons(page, /^(ing-|extra-remove|remove-line|discard)/)).toEqual([])
      }
      // The buttons leave at least a third of the row to the name and amount.
      const label = page.locator('label:has([data-testid="ing-check-0-0"])')
      const whole = page.locator('li:has(> label [data-testid="ing-check-0-0"])')
      expect((await box(label)).width).toBeGreaterThan((await box(whole)).width / 3)
      await capture(page, info, 'review')
      await page.getByTestId('review-row-1').scrollIntoViewIfNeeded()
      await capture(page, info, 'simple-meal')
    })
  })
}

test('a trip made before edits could be discarded has no such button', async ({ page, request, db }) => {
  const tripId = await createTrip(request, CHILI)
  await db.$executeRaw`UPDATE "ShoppingTrip" SET "reviewState" = NULL WHERE id = ${tripId}`
  await page.goto(`/trips/${tripId}/review`)
  await page.getByTestId('servings-inc-0').click()
  await expect(page.getByTestId('servings-val-0')).toHaveText('7')
  await expect(page.getByTestId('discard-edits-btn')).toHaveCount(0)
})

test('the settings show the same two icons', async ({ page }, info) => {
  await page.goto('/settings')
  const heading = page.getByText('Pantry Staples', { exact: true })
  await expect(heading.locator('svg')).toHaveClass(/pantry-cabinet/)
  await expect(page.getByText('Recurring Grocery Items').locator('svg')).toHaveClass(/lucide-refresh-cw/)
  await heading.scrollIntoViewIfNeeded()
  await capture(page, info, 'settings')
  await page.goto('/settings/recurring-grocery')
  await expect(page.getByRole('heading', { name: 'Recurring Grocery Items' }).locator('svg')).toHaveClass(/lucide-refresh-cw/)
})
