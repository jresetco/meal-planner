// The top of the trip (folded recipes, the add panel) and the actions of a row at every width.
import type { Page } from '@playwright/test'
import { buildTrip, finishTrip, item, itemById, items, listInOrder } from './pages/data'
import { box, capture, expect, PHONE, scrollTo, scrollTop, test } from './pages/phone'
import {
  actionsButton, addItem, addMeal, checkbox, expectNoSidewaysScroll, itemMenu, moveItem, openList, openRecipes, row,
} from './pages/screens'

const CHILI = 'White Chicken Chili'
const WEEK = [CHILI, 'Sushi Crispy Rice (Salmon)', 'Thai Basil Pork', 'Baked Ziti', 'Miso Glazed Cod'].join('\n')
const COMPUTER = { viewport: { width: 1280, height: 900 } }

const focusedTestId = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid'))

for (const { device, options } of [{ device: 'on a computer', options: COMPUTER }, { device: 'on a phone', options: PHONE }]) {
  test.describe(device, () => {
    test.use(options)
    const isPhone = options === PHONE

    test('the recipes start folded, and the choice is remembered for each trip', async ({ page, request }, info) => {
      const first = await buildTrip(request, WEEK)
      await openList(page, first)
      const toggle = page.getByTestId('recipes-toggle')
      const recipe = page.getByTestId('recipe-chip-0')
      await expect(toggle).toHaveText('5 recipes')
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(recipe).toBeHidden()
      await expect(page.getByTestId('recipes-pick')).toHaveCount(0)
      await expectNoSidewaysScroll(page)
      await capture(page, info, 'folded')

      await openRecipes(page)
      await expect(recipe).toBeVisible()
      await page.getByTestId('chip-servings-inc-0').click()
      await expect(page.getByTestId('chip-servings-val-0')).toHaveText('7')
      await expectNoSidewaysScroll(page)
      await capture(page, info, 'unfolded')
      await page.reload()
      await expect(recipe).toBeVisible()

      // Another trip begins folded, and this one can still be looked at when it is finished.
      await openList(page, await buildTrip(request, 'Baked Ziti'))
      await expect(toggle).toHaveText('1 recipe')
      await expect(recipe).toBeHidden()
      await openList(page, first)
      await expect(page.getByTestId('finished-note')).toBeVisible()
      await expect(page.getByTestId('add-open-btn')).toHaveCount(0)
      await toggle.click()
      await expect(recipe).toBeHidden()
      await page.reload()
      await expect(toggle).toBeVisible()
      await expect(recipe).toBeHidden()
    })

    test('meals that need a pick are announced while folded and can be chosen from there', async ({ page, request, db }, info) => {
      const tripId = await buildTrip(request, CHILI)
      await openList(page, tripId)
      await addMeal(page, 'Soba Noodles')
      await addMeal(page, 'Mystery Dish')
      const pick = page.getByTestId('recipes-pick')
      await expect(page.getByTestId('recipes-toggle')).toHaveText('3 recipes')
      await expect(pick).toHaveText('2 need your pick')
      await expectNoSidewaysScroll(page)
      await page.getByTestId('add-close-btn').click()
      await capture(page, info, 'needs-pick')

      await pick.click()
      const dialog = page.getByRole('dialog')
      await dialog.locator('[data-testid^="recipe-result-1-"]').filter({ hasText: 'Cold Sesame Soba Noodles' }).click()
      await dialog.getByTestId('resolve-done-btn').click()
      await expect(dialog).toBeHidden()
      await expect(pick).toHaveText('1 needs your pick')
      await expect(pick).toBeFocused()
      await expect(row(page, (await item(db, /soba noodles/i)).id)).toBeVisible()

      // The last one is removed from the dialog, and the focus goes to what is left.
      await pick.click()
      await dialog.getByTestId('remove-line-2').click()
      await page.getByTestId('confirm-remove-btn').click()
      await expect(pick).toHaveCount(0)
      await expect(page.getByTestId('recipes-toggle')).toHaveText('2 recipes')
      await expect(page.getByTestId('recipes-toggle')).toBeFocused()
    })

    test('one panel adds items and meals until it is closed', async ({ page, request, db }, info) => {
      await openList(page, await buildTrip(request, CHILI))
      const opener = page.getByTestId('add-open-btn')
      const panel = page.getByTestId('add-panel')
      const name = page.getByTestId('add-item-name')
      const meal = page.getByTestId('add-meal-input')
      await expect(panel).toBeHidden()
      await expect(opener).toHaveAttribute('aria-expanded', 'false')

      await opener.click()
      await expect(name).toBeFocused()
      await expect(page.getByTestId('add-kind-item')).toHaveAttribute('aria-pressed', 'true')
      await name.fill('Birthday candles')
      await page.getByTestId('add-item-qty').fill('2')

      // What was typed is still there after a look at the other form.
      await page.getByTestId('add-kind-meal').click()
      await expect(meal).toBeFocused()
      await expect(name).toBeHidden()
      await meal.fill('Turkey Taco Skillet')
      await page.getByTestId('add-kind-item').click()
      await expect(name).toHaveValue('Birthday candles')
      await expect(page.getByTestId('add-item-qty')).toHaveValue('2')
      await capture(page, info, 'add-item')

      await name.press('Enter')
      await expect(name).toHaveValue('')
      await expect(name).toBeFocused()
      await page.keyboard.type('Napkins')
      await page.keyboard.press('Enter')
      await expect.poll(async () => (await items(db)).map(entry => entry.name)).toEqual(expect.arrayContaining(['Birthday candles', 'Napkins']))

      await page.getByTestId('add-kind-meal').click()
      await expect(meal).toHaveValue('Turkey Taco Skillet')
      await capture(page, info, 'add-meal')
      await page.getByTestId('add-meal-btn').click()
      await expect(meal).toHaveValue('')
      await expect(meal).toBeFocused()
      await expect(page.getByTestId('recipes-toggle')).toHaveText('2 recipes')

      await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
      await expect(opener).toBeFocused()
      await opener.click()
      await page.getByTestId('add-close-btn').click()
      await expect(panel).toBeHidden()
      await expect(opener).toBeFocused()
    })

    test('an empty list says how to add something', async ({ page, request, db }) => {
      await db.recurringGroceryItem.updateMany({ data: { isActive: false } })
      await openList(page, await buildTrip(request, 'Misc: candles'))
      await itemMenu(page, (await item(db, 'candles')).id, 'hide')
      await expect(page.getByText('Nothing on the list yet. Use the Add button above.')).toBeVisible()
      await addItem(page, 'Napkins')
      await expect(page.getByText('Napkins', { exact: true })).toBeVisible()
    })

    test('the recipes are printed although they are folded, and no buttons are', async ({ page, request }, info) => {
      const tripId = await buildTrip(request, WEEK)
      await openList(page, tripId)
      const check = async () => {
        await page.emulateMedia({ media: 'print' })
        for (let i = 0; i < 5; i++) await expect(page.getByTestId(`recipe-chip-${i}`)).toBeVisible()
        await expect(page.getByTestId('recipe-chip-0')).toContainText('6 servings')
        const buttons = await page.locator('main button').evaluateAll(elements => elements
          .filter(element => element.getClientRects().length > 0 && element.getAttribute('role') !== 'tab')
          .map(element => element.outerHTML.slice(0, 120)))
        // "Check you have" is a heading, and the recipes of an item are text, that also work as a button.
        expect(buttons.filter(html => !/stock-section-toggle|item-recipes-/.test(html))).toEqual([])
        await capture(page, info, 'print')
        await page.emulateMedia({ media: 'screen' })
      }
      await check()
      await finishTrip(request, tripId)
      await openList(page, tripId)
      await check()
    })

    if (!isPhone) return

    test('an item can be added from far down the list, without a strip across the screen', async ({ page, request }, info) => {
      await openList(page, await buildTrip(request, WEEK))
      const floating = page.getByTestId('add-floating-btn')
      await expect(floating).toHaveCount(0)
      await scrollTo(page, 700)
      await expect(floating).toBeVisible()
      await expect(page.locator('[data-sticky-bar]')).toBeHidden()
      const bounds = await box(floating)
      expect(Math.min(bounds.width, bounds.height)).toBeGreaterThanOrEqual(44)
      expect(bounds.y + bounds.height).toBeLessThanOrEqual((await box(page.getByTestId('bottom-nav'))).y)
      await capture(page, info, 'far-down')

      await floating.tap()
      await expect(page.getByTestId('add-item-name')).toBeFocused()
      await expect(page.getByTestId('add-panel')).toBeInViewport({ ratio: 1 })
      expect(await scrollTop(page)).toBeGreaterThanOrEqual(700)
      await page.getByTestId('add-item-name').fill('Napkins')
      await page.getByTestId('add-item-btn').tap()
      await expect(page.getByText(/^Napkins added to/)).toBeVisible()
      await capture(page, info, 'far-down-open')
      await page.getByTestId('add-close-btn').tap()
      await expect(floating).toBeFocused()
      expect(await scrollTop(page)).toBeGreaterThan(500)

      // The message doesn't lie over it.
      const message = await box(page.getByTestId('message'))
      const lifted = await box(floating)
      expect(lifted.y + lifted.height).toBeLessThanOrEqual(message.y)
    })

    test('the sheet has an icon before every entry', async ({ page, request, db }, info) => {
      await openList(page, await buildTrip(request, CHILI))
      await addItem(page, 'Napkins')
      await expect.poll(async () => (await items(db)).map(entry => entry.name)).toContain('Napkins')
      await page.getByTestId('add-close-btn').tap()
      const { id } = await item(db, 'Napkins')
      await expect(page.getByRole('toolbar')).toHaveCount(0)
      await page.getByTestId(`item-menu-${id}`).tap()
      for (const entry of ['merge', 'edit', 'keep', 'hide', 'hide-always', 'recurring']) {
        await expect(page.getByTestId(`item-${entry}-${id}`).locator('svg')).toHaveCount(1)
      }
      await expect(page.getByTestId('item-sheet').locator('label svg')).toHaveCount(1)
      await capture(page, info, 'sheet')
    })
  })
}

test.describe('the icons of a row', () => {
  test.use(COMPUTER)

  test('every action is one click away, and says what it does to which item', async ({ page, request, db }, info) => {
    await db.universalItem.create({ data: { householdId: 'default-household', name: 'AA batteries' } })
    await openList(page, await buildTrip(request, WEEK))
    await addItem(page, 'Napkins', '2')
    await expect.poll(async () => (await items(db)).map(entry => entry.name)).toContain('Napkins')
    await page.getByTestId('add-close-btn').click()
    const [eggs, napkins, batteries] = await Promise.all(['eggs', 'Napkins', 'AA batteries'].map(name => item(db, name)))
    const actionsOf = async (id: string) => (await row(page, id).getByRole('toolbar').getByRole('button').all()).length
    await expect(page.locator('[data-testid^="item-menu-"]')).toHaveCount(0)
    // Keep only on what was added by hand; always hide and recurring not on universal items.
    expect(await Promise.all([eggs, napkins, batteries].map(({ id }) => actionsOf(id)))).toEqual([6, 7, 4])

    for (const button of await row(page, napkins.id).getByRole('toolbar').getByRole('button').all()) {
      await expect(button).toHaveCSS('opacity', '1')
      await expect(button).toHaveAttribute('title', /\w/)
      await expect(button).toHaveAccessibleName(/: Napkins$/)
    }
    // The same icon is at the same place in every row, and names keep their room.
    const left = async (testId: string) => (await box(page.getByTestId(testId))).x
    expect(await left(`item-edit-${eggs.id}`)).toBe(await left(`item-edit-${napkins.id}`))
    expect(await left(`item-hide-${batteries.id}`)).toBe(await left(`item-hide-${napkins.id}`))
    await capture(page, info, 'icons')

    // The section picker: the current one is marked, Escape leaves everything as it is.
    await page.getByTestId(`item-move-${eggs.id}`).click()
    const picker = page.getByTestId('section-picker')
    await expect(picker).toContainText('Remembered for next time.')
    await expect(page.getByTestId(`move-to-${eggs.section}`)).toHaveAttribute('aria-checked', 'true')
    await expect(picker).toBeInViewport({ ratio: 1 })
    await capture(page, info, 'section-picker')
    await page.keyboard.press('Escape')
    await expect(picker).toHaveCount(0)
    await expect(page.getByTestId(`item-move-${eggs.id}`)).toBeFocused()

    await moveItem(page, eggs.id, 'FROZEN')
    await expect(picker).toHaveCount(0)
    await expect(page.locator('section[data-section=FROZEN]').getByTestId(`item-${eggs.id}`)).toBeVisible()
    await expect(actionsButton(page, eggs.id)).toBeFocused()
    await expect.poll(async () => (await itemById(db, eggs.id)).section).toBe('FROZEN')

    // Keeping takes three icons away, also the one that has the focus.
    await itemMenu(page, napkins.id, 'keep')
    await expect.poll(() => actionsOf(napkins.id)).toBe(4)
    await expect(actionsButton(page, napkins.id)).toBeFocused()
  })

  test('a row is one Tab stop, and the arrow keys go from icon to icon', async ({ page, request, db }) => {
    await openList(page, await buildTrip(request, CHILI))
    const [first, second, third] = await listInOrder(db)
    const press = async (key: string) => {
      await page.keyboard.press(key)
      return focusedTestId(page)
    }
    await checkbox(page, first.id).focus()
    expect(await press('Tab')).toBe(`item-recipes-${first.id}`)
    expect(await press('Tab')).toBe(`item-edit-${first.id}`)
    expect(await press('ArrowRight')).toBe(`item-move-${first.id}`)
    expect(await press('End')).toBe(`item-recurring-${first.id}`)
    expect(await press('ArrowRight')).toBe(`item-merge-${first.id}`)
    expect(await press('ArrowLeft')).toBe(`item-recurring-${first.id}`)
    expect(await press('Home')).toBe(`item-merge-${first.id}`)
    await press('ArrowRight')
    await press('ArrowRight')
    expect(await press('ArrowRight')).toBe(`item-hide-${first.id}`)
    expect(await press('Tab')).toBe(`item-check-${second.id}`)
    // Back to the icon used last.
    expect(await press('Shift+Tab')).toBe(`item-hide-${first.id}`)

    // Hidden: the focus goes to the next row. Edited: it comes back.
    await page.keyboard.press('Enter')
    await expect(row(page, first.id)).toHaveCount(0)
    await expect(actionsButton(page, second.id)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('item-edit-name')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId(`item-edit-${second.id}`)).toBeFocused()

    // The section picker with the keyboard.
    await press('ArrowRight')
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('section-picker')).toBeVisible()
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await itemById(db, second.id)).section).not.toBe(second.section)
    await expect(actionsButton(page, second.id)).toBeFocused()
    await expect(row(page, third.id)).toBeVisible()
  })

  test('a row stays while its section picker is open', async ({ page, request, db }) => {
    const tripId = await buildTrip(request, WEEK)
    await openList(page, tripId)
    const [eggs, milk] = [await item(db, 'eggs'), await item(db, 'milk')]
    await page.getByTestId(`item-move-${eggs.id}`).click()
    for (const [id, data] of [[eggs.id, { isHidden: true }], [milk.id, { isChecked: true }]] as const) {
      await request.patch(`/api/trips/${tripId}/items/${id}`, { data })
    }
    await expect(checkbox(page, milk.id)).toBeChecked({ timeout: 10_000 })
    await expect(page.getByTestId('section-picker')).toBeVisible()
    await expect(row(page, eggs.id)).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(row(page, eggs.id)).toHaveCount(0)
  })

  test('a narrower window has the menu instead, and closes what was open', async ({ page, request, db }, info) => {
    const tripId = await buildTrip(request, WEEK)
    await openList(page, tripId)
    const eggs = await item(db, 'eggs')
    for (const { width, hasIcons } of [{ width: 1024, hasIcons: true }, { width: 1023, hasIcons: false }, { width: 768, hasIcons: false }]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(row(page, eggs.id).getByRole('toolbar')).toHaveCount(hasIcons ? 1 : 0)
      await expect(page.getByTestId(`item-menu-${eggs.id}`)).toHaveCount(hasIcons ? 0 : 1)
      await expectNoSidewaysScroll(page)
      await capture(page, info, `width-${width}`)
    }
    await page.getByTestId(`item-menu-${eggs.id}`).click()
    const popup = page.getByTestId('item-popup')
    await expect(popup.locator('svg')).toHaveCount(6)
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
    await capture(page, info, 'tablet-menu')

    // The row was held for the open menu. It isn't any more once the menu went away with the width.
    await page.setViewportSize({ width: 1280, height: 900 })
    await expect(popup).toHaveCount(0)
    await request.patch(`/api/trips/${tripId}/items/${eggs.id}`, { data: { isHidden: true } })
    await expect(row(page, eggs.id)).toHaveCount(0, { timeout: 10_000 })
  })
})
