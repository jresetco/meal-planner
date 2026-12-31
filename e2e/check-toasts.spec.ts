import type { Locator, Page } from '@playwright/test'
import { buildTrip, item, itemById, listInOrder } from './pages/data'
import { box, capture, expect, PHONE, scrollTo, test } from './pages/phone'
import { checkbox, expectNoSidewaysScroll, openList } from './pages/screens'

test.use(PHONE)

const WEEK = ['White Chicken Chili', 'Sushi Crispy Rice (Salmon)', 'Thai Basil Pork'].join('\n')
const toasts = (page: Page) => page.getByTestId('check-toast')
const undo = (page: Page, name: string) => page.getByRole('button', { name: `Undo ${name}`, exact: true })

async function expectApart(one: Locator, other: Locator) {
  const [a, b] = [await box(one), await box(other)]
  const isApart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
  expect(isApart, `${one} and ${other} are apart`).toBe(true)
}

test('the last three items show, the newest on top, each with Undo', async ({ page, request, db }, info) => {
  await openList(page, await buildTrip(request, WEEK))
  const ids = Object.fromEntries((await listInOrder(db)).map(({ name, id }) => [name.toLowerCase(), id]))
  for (const name of ['garlic', 'eggs', 'milk', 'coffee']) await checkbox(page, ids[name]).tap()
  await expect(toasts(page)).toHaveText([/Coffee\s*CheckedUndo/i, /Milk\s*Checked · 1 gallonUndo/i, /Eggs\s*Checked · 12Undo/i])
  await capture(page, info, 'check-toasts')
  await page.waitForTimeout(400)

  await undo(page, (await item(db, 'milk')).name).tap()
  await expect(checkbox(page, ids.milk)).not.toBeChecked()
  await expect(toasts(page)).toHaveCount(2)
  await expect.poll(async () => (await itemById(db, ids.milk)).isChecked).toBe(false)
  expect((await itemById(db, ids.coffee)).isChecked).toBe(true)

  // Unchecking is offered back as well.
  await checkbox(page, ids.coffee).tap()
  await expect(toasts(page)).toHaveText([/Coffee\s*UncheckedUndo/i, /Eggs/i])
  await page.waitForTimeout(400)
  await undo(page, (await item(db, 'coffee')).name).tap()
  await expect(checkbox(page, ids.coffee)).toBeChecked()

  await expect(toasts(page)).toHaveCount(0, { timeout: 6_000 })
})

test('a tap right after one appears was meant for what was there before', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, WEEK))
  const milk = await item(db, 'milk')
  // Both within the moment, however slow the test runs. `detail` marks a real tap.
  await page.evaluate(async id => {
    document.querySelector<HTMLElement>(`[data-testid="item-check-${id}"]`)!.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    document.querySelector('[data-testid="check-toast"] button')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
  }, milk.id)
  await expect(toasts(page)).toHaveCount(1)
  await expect(checkbox(page, milk.id)).toBeChecked()
  await page.waitForTimeout(400)
  await undo(page, milk.name).tap()
  await expect(checkbox(page, milk.id)).not.toBeChecked()
})

test("another shopper's items don't show", async ({ page, partner, request, db }) => {
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  await openList(partner, tripId)
  const milk = await item(db, 'milk')
  await checkbox(partner, milk.id).tap()
  await expect(toasts(partner)).toHaveCount(1)
  await expect(checkbox(page, milk.id)).toBeChecked({ timeout: 10_000 })
  await expect(toasts(page)).toHaveCount(0)
})

test('it works without a connection', async ({ page, request, db, context, expectedErrors }) => {
  expectedErrors.push(/ERR_INTERNET_DISCONNECTED/)
  await openList(page, await buildTrip(request, WEEK))
  const milk = await item(db, 'milk')
  const eggs = await item(db, 'eggs')
  await context.setOffline(true)
  await checkbox(page, milk.id).tap()
  await checkbox(page, eggs.id).tap()
  await expect(toasts(page)).toHaveCount(2)
  await page.waitForTimeout(400)
  await undo(page, milk.name).tap()
  await expect(checkbox(page, milk.id)).not.toBeChecked()
  await context.setOffline(false)
  await expect.poll(async () => (await itemById(db, eggs.id)).isChecked, { timeout: 20_000 }).toBe(true)
  expect((await itemById(db, milk.id)).isChecked).toBe(false)
})

test('hidden rows can be brought back, and leaving the list clears them', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, WEEK))
  await page.getByTestId('hide-checked-btn').tap()
  const milk = await item(db, 'milk')
  await checkbox(page, milk.id).tap()
  await expect(page.getByTestId(`item-${milk.id}`)).toHaveCount(0)
  await undo(page, milk.name).tap()
  await expect(checkbox(page, milk.id)).not.toBeChecked()
  await checkbox(page, milk.id).tap()
  await page.getByTestId('bottom-nav-trips').tap()
  await expect(page.getByTestId('trip-title')).toHaveCount(0)
  await expect(toasts(page)).toHaveCount(0)
})

test('an item that no recipe needs offers one Undo', async ({ page, request, db }) => {
  const tripId = await buildTrip(request, WEEK)
  const salmon = await item(db, /salmon/i)
  await openList(page, tripId)
  await checkbox(page, salmon.id).tap()
  await expect(toasts(page)).toHaveCount(1)
  const stored = await (await request.get(`/api/trips/${tripId}`)).json() as { lines: { id: string; sourceLine: string }[] }
  const line = stored.lines.find(({ sourceLine }) => sourceLine.includes('Salmon'))!
  expect((await request.delete(`/api/trips/${tripId}/recipes/${line.id}`)).ok()).toBe(true)
  await expect(page.getByTestId(`not-needed-${salmon.id}`)).toBeVisible({ timeout: 10_000 })

  await checkbox(page, salmon.id).tap()
  await expect(page.getByTestId('message')).toContainText('No recipe needs it.')
  await expect(toasts(page)).toHaveCount(0)
  await page.getByTestId('message-undo').tap()
  await expect(checkbox(page, salmon.id)).toBeChecked()
})

for (const width of [390, 320]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 568 } })

    test('they cover neither the menu, the round buttons nor the lock', async ({ page, request, db }, info) => {
      await openList(page, await buildTrip(request, WEEK))
      await scrollTo(page, 500)
      const listed = await listInOrder(db)
      for (const { id } of listed.slice(-3)) {
        await checkbox(page, id).evaluate(element => (element as HTMLElement).click())
      }
      await expect(toasts(page)).toHaveCount(3)
      await scrollTo(page, 500)
      const stack = page.getByTestId('check-toasts').getByRole('listitem')
      for (const id of ['bottom-nav', 'add-floating-btn', 'lock-floating-btn']) {
        for (const toast of await stack.all()) await expectApart(toast, page.getByTestId(id))
      }
      for (const button of await stack.getByRole('button').all()) {
        expect((await box(button)).height).toBeGreaterThanOrEqual(44)
      }
      await expectNoSidewaysScroll(page)
      await capture(page, info, `check-toasts-${width}`)

      // While the list is locked their Undo is out of reach too.
      await page.getByTestId('lock-floating-btn').tap()
      const lock = page.getByTestId('pocket-lock')
      for (const toast of await stack.all()) await expectApart(toast, lock)
      const { x, y, width: wide, height } = await box(stack.first().getByRole('button'))
      await page.touchscreen.tap(x + wide / 2, y + height / 2)
      await capture(page, info, `check-toasts-locked-${width}`)
      await expect(stack.first()).toBeVisible()
      expect((await listInOrder(db)).filter(({ isChecked }) => isChecked)).toHaveLength(3)
    })
  })
}

test('they fit on a computer', async ({ browser, request, db, storageState }, info) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, storageState })
  const page = await context.newPage()
  await openList(page, await buildTrip(request, WEEK))
  for (const name of ['garlic', 'eggs', 'milk']) await checkbox(page, (await item(db, name)).id).click()
  await expect(toasts(page)).toHaveCount(3)
  await capture(page, info, 'check-toasts-desktop')
  await context.close()
})
