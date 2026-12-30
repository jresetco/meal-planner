import type { Page } from '@playwright/test'
import { buildTrip, item, itemById, items, listInOrder } from './pages/data'
import { box, capture, expect, finger, PHONE, scrollTo, scrollTop, test } from './pages/phone'
import { checkbox, expectListOrder, expectNoSidewaysScroll, itemMenu, openList, row } from './pages/screens'

test.use(PHONE)

const WEEK = ['White Chicken Chili', 'Sushi Crispy Rice (Salmon)', 'Thai Basil Pork'].join('\n')
const button = (page: Page) => page.getByTestId('hide-checked-btn')
const middle = async (page: Page, id: string) => {
  const { x, y, width, height } = await box(row(page, id))
  return { x: x + width / 2, y: y + height / 2 }
}

test('checked items are hidden and shown again, and the choice is remembered', async ({ page, request, db }, info) => {
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  const listed = await listInOrder(db)
  // All of one section, and one item of another.
  const dairy = listed.filter(entry => entry.section === 'EGGS_DAIRY')
  const salmon = await item(db, /salmon/i)
  expect(dairy.length).toBeGreaterThan(1)
  for (const { id } of [...dairy, salmon]) await checkbox(page, id).tap()
  const count = dairy.length + 1
  await expect(button(page)).toHaveText(`Hide checked (${count})`)
  await capture(page, info, 'hide-checked-off')

  await button(page).tap()
  await expect(button(page)).toHaveText(`Show checked (${count})`)
  for (const { id } of [...dairy, salmon]) await expect(row(page, id)).toHaveCount(0)
  await expect(page.getByTestId('section-heading-EGGS_DAIRY')).toHaveCount(0)
  await expect(page.getByTestId('progress-text')).toHaveText(`${count} of ${listed.length} bought`)
  await scrollTo(page, 0)
  await capture(page, info, 'hide-checked-on')

  await page.reload()
  await expect(button(page)).toHaveText(`Show checked (${count})`)
  await expect(row(page, salmon.id)).toHaveCount(0)

  await button(page).tap()
  await expect(row(page, salmon.id)).toBeVisible()
  await expectListOrder(page, db)
})

test('a checked item stays a moment, and leaves only when no finger is down', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, WEEK))
  await button(page).tap()
  const listed = await listInOrder(db)
  const [first, second] = listed.slice(8, 10)
  await scrollTo(page, (await box(row(page, first.id))).y - 200)
  const before = await box(row(page, first.id))
  const above = await box(row(page, listed[7].id))

  await checkbox(page, first.id).tap()
  await expect(checkbox(page, first.id)).toBeChecked()
  // It stays where it was, so nothing moves yet.
  expect((await box(row(page, first.id))).y).toBe(before.y)
  const touch = await finger(page)
  await touch.down(await middle(page, second.id))
  await page.waitForTimeout(3_000)
  await expect(row(page, first.id)).toBeVisible()
  await touch.cancel()
  await expect(row(page, first.id)).toHaveCount(0)
  // The rows above it have not moved.
  expect(Math.abs((await box(row(page, listed[7].id))).y - above.y)).toBeLessThanOrEqual(1)
  expect((await items(db)).filter(entry => entry.isChecked).map(entry => entry.id)).toEqual([first.id])
})

test('a checked item stays while a finger drags the list, until it is lifted', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, WEEK))
  await button(page).tap()
  const [first] = await listInOrder(db)
  await checkbox(page, first.id).tap()
  await expect(checkbox(page, first.id)).toBeChecked()
  // The browser cancels the pointer once the touch scrolls.
  await page.evaluate(() => window.addEventListener('pointercancel', () => {
    document.body.dataset.cancelled = 'yes'
  }))
  const touch = await finger(page)
  await touch.down({ x: 200, y: 600 })
  await touch.move({ x: 200, y: 600 }, { x: 200, y: 520 })
  await expect(page.locator('body')).toHaveAttribute('data-cancelled', 'yes')
  await page.waitForTimeout(3_000)
  await expect(row(page, first.id)).toHaveCount(1)
  await touch.up()
  await expect(row(page, first.id)).toHaveCount(0)
})

test('items checked above the rows in sight leave without moving those', async ({ page, partner, request, db }) => {
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  await openList(partner, tripId)
  await button(page).tap()
  const listed = await listInOrder(db)
  const watched = listed[Math.floor(listed.length / 2)]
  await scrollTo(page, (await box(row(page, watched.id))).y - 300)
  const { y } = await box(row(page, watched.id))
  const top = await scrollTop(page)

  for (const { id } of listed.slice(0, 2)) await checkbox(partner, id).tap()
  await expect(button(page)).toHaveText('Show checked (2)', { timeout: 10_000 })
  for (const { id } of listed.slice(0, 2)) await expect(row(page, id)).toHaveCount(0)
  expect(Math.abs((await box(row(page, watched.id))).y - y)).toBeLessThanOrEqual(1)
  expect(await scrollTop(page)).toBeLessThan(top)
})

test('a tap in the moment when rows move does nothing', async ({ page, request, db }) => {
  await openList(page, await buildTrip(request, WEEK))
  await button(page).tap()
  const listed = await listInOrder(db)
  const [first] = listed
  // Clicks whatever comes to the place of the row as soon as that is gone.
  await page.evaluate(id => {
    const leaving = document.querySelector(`[data-testid="item-${id}"]`)!
    const { left, top, width, height } = leaving.getBoundingClientRect()
    new MutationObserver((_, observer) => {
      if (leaving.isConnected) return
      observer.disconnect()
      const target = document.elementFromPoint(left + width / 3, top + height / 2)
      target?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
      Object.assign(window, { clicked: target?.closest('[data-place]')?.getAttribute('data-testid') })
    }).observe(document.body, { childList: true, subtree: true })
  }, first.id)
  await checkbox(page, first.id).tap()
  await expect.poll(() => page.evaluate(() => (window as { clicked?: string }).clicked)).toBe(`item-${listed[1].id}`)
  await page.waitForTimeout(500)
  await expect(checkbox(page, listed[1].id)).not.toBeChecked()
  await checkbox(page, listed[1].id).tap()
  await expect(checkbox(page, listed[1].id)).toBeChecked()
})

test('a row with an open menu stays, and the list says when all is checked', async ({ page, request, db }, info) => {
  const tripId = await buildTrip(request, 'Miso Glazed Cod')
  await openList(page, tripId)
  await button(page).tap()
  const cod = await item(db, /cod/i)
  await checkbox(page, cod.id).tap()
  await page.getByTestId(`item-menu-${cod.id}`).tap()
  await page.waitForTimeout(3_500)
  await expect(page.getByTestId('item-sheet')).toBeVisible()
  await expect(page.getByTestId(`item-${cod.id}`)).toBeAttached()
  await page.getByRole('button', { name: 'Cancel' }).tap()
  await expect(row(page, cod.id)).toHaveCount(0)

  for (const { id, isChecked } of await listInOrder(db)) {
    if (!isChecked) await request.patch(`/api/trips/${tripId}/items/${id}`, { data: { isChecked: true } })
  }
  await expect(page.getByTestId('list-empty')).toHaveText('Everything on the list is checked off.', { timeout: 10_000 })
  await scrollTo(page, 0)
  await capture(page, info, 'hide-checked-all')
  await expect.poll(async () => (await itemById(db, cod.id)).isChecked).toBe(true)
})

test.describe('on a narrow phone', () => {
  test.use({ viewport: { width: 320, height: 568 } })

  test('the button fits', async ({ page, request }, info) => {
    await openList(page, await buildTrip(request, WEEK))
    await expect(button(page)).toBeVisible()
    expect((await box(button(page))).height).toBeGreaterThanOrEqual(44)
    await expectNoSidewaysScroll(page)
    await capture(page, info, 'hide-checked-320')
  })
})

test.describe('with a keyboard', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 })

  test('the focus goes on to a row that is still there', async ({ page, request, db }, info) => {
    await openList(page, await buildTrip(request, WEEK))
    await button(page).click()
    const [first, second] = await listInOrder(db)
    await checkbox(page, first.id).focus()
    await page.keyboard.press('Space')
    await expect(row(page, first.id)).toHaveCount(0)
    await expect(checkbox(page, second.id)).toBeFocused()
    await page.keyboard.press('Space')
    await expect(checkbox(page, second.id)).toBeChecked()
    // The actions of a row that is left are used as before.
    const milk = await item(db, 'milk')
    await itemMenu(page, milk.id, 'hide')
    await expect(row(page, milk.id)).toHaveCount(0)
    await capture(page, info, 'hide-checked-desktop')
  })
})
