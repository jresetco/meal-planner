import type { Page } from '@playwright/test'
import type { PrismaClient } from '@prisma/client'
import { box, capture, expect, PHONE, scrollTo, scrollTop, test } from './pages/phone'

test.use(PHONE)

async function openOrder(page: Page): Promise<string[]> {
  await page.goto('/settings/section-order')
  await expect(page.getByTestId('section-order')).toBeVisible()
  return shownOrder(page)
}
const shownOrder = (page: Page) => page.locator('[data-testid^="section-row-"]').evaluateAll(rows =>
  rows.map(row => row.getAttribute('data-testid')!.replace('section-row-', '')))
const storedOrder = async (db: PrismaClient) => (await db.mealSettings.findFirstOrThrow()).sectionOrder as string[]

/** `order` with the entry at `from` moved to `to`. */
const moved = (order: string[], from: number, to: number) => {
  const rest = order.filter((_, n) => n !== from)
  return [...rest.slice(0, to), order[from], ...rest.slice(to)]
}

const middle = async (page: Page, part: 'row' | 'drag', section: string) => {
  const { x, y, width, height } = await box(page.getByTestId(`section-${part}-${section}`))
  return { x: x + width / 2, y: y + height / 2 }
}

/** A finger, as the browser itself sees it: `touch-action` and scrolling apply. */
async function finger(page: Page) {
  const client = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', point?: { x: number; y: number }) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] })
  return {
    down: (point: { x: number; y: number }) => send('touchStart', point),
    async move(from: { x: number; y: number }, to: { x: number; y: number }) {
      for (let step = 1; step <= 10; step++) {
        await send('touchMove', { x: from.x + ((to.x - from.x) * step) / 10, y: from.y + ((to.y - from.y) * step) / 10 })
      }
    },
    up: () => send('touchEnd'),
    cancel: () => send('touchCancel'),
  }
}

test('a section is dragged with a finger, and the page does not scroll with it', async ({ page, db }, info) => {
  const order = await openOrder(page)
  const touch = await finger(page)
  const from = await middle(page, 'drag', order[1])
  const target = await middle(page, 'row', order[4])

  await touch.down(from)
  await touch.move(from, { x: from.x + 20, y: target.y + 5 })
  // The number shows where the section would land.
  await expect(page.getByTestId(`section-row-${order[1]}`)).toContainText(/^5/)
  await expect(page.getByTestId(`section-row-${order[4]}`)).toContainText(/^4/)
  await capture(page, info, 'dragging')
  await touch.up()

  const expected = moved(order, 1, 4)
  await expect.poll(() => shownOrder(page)).toEqual(expected)
  await expect(page.getByTestId('section-order-status')).toHaveText('Saved')
  expect(await scrollTop(page)).toBe(0)
  expect((await storedOrder(db)).slice(0, expected.length)).toEqual(expected)
  await capture(page, info, 'section-order')

  await page.reload()
  await expect(page.getByTestId('section-order')).toBeVisible()
  expect(await shownOrder(page)).toEqual(expected)
})

test('the page scrolls along to reach the end of the list', async ({ page, db }) => {
  const order = await openOrder(page)
  const touch = await finger(page)
  const from = await middle(page, 'drag', order[0])
  const nav = await box(page.getByTestId('bottom-nav'))
  await touch.down(from)
  await touch.move(from, { x: from.x, y: nav.y - 4 })
  await expect(page.getByTestId(`section-row-${order[0]}`)).toContainText(new RegExp(`^${order.length}`), { timeout: 10_000 })
  await touch.up()
  await expect.poll(() => shownOrder(page)).toEqual(moved(order, 0, order.length - 1))
  await expect.poll(async () => (await storedOrder(db))[0]).toBe(order[1])
})

test('elsewhere on a row a finger scrolls, and an interrupted drag changes nothing', async ({ page, db }) => {
  const order = await openOrder(page)
  const before = await storedOrder(db)
  const touch = await finger(page)
  const row = await middle(page, 'row', order[6])
  await touch.down(row)
  await touch.move(row, { x: row.x, y: row.y - 200 })
  await touch.up()
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(50)

  await scrollTo(page, 0)
  const from = await middle(page, 'drag', order[0])
  await touch.down(from)
  await touch.move(from, { x: from.x, y: from.y + 150 })
  await expect(page.getByTestId(`section-row-${order[0]}`)).not.toContainText(/^1\D/)
  await touch.cancel()
  await expect(page.getByTestId(`section-row-${order[0]}`)).toContainText(/^1\D/)
  expect(await shownOrder(page)).toEqual(order)
  expect(await storedOrder(db)).toEqual(before)
})

test('a drag that cannot be saved is undone with a message', async ({ page, db, expectedErrors }) => {
  expectedErrors.push(/section-order.* 500/)
  const order = await openOrder(page)
  const before = await storedOrder(db)
  await page.route('**/api/settings/section-order', route =>
    route.request().method() === 'PUT' ? route.fulfill({ status: 500, json: { error: 'Test failure' } }) : route.fallback())
  const touch = await finger(page)
  const from = await middle(page, 'drag', order[0])
  await touch.down(from)
  await touch.move(from, { x: from.x, y: from.y + 150 })
  await touch.up()
  await expect(page.getByTestId('message')).toBeVisible()
  await expect(page.getByTestId('section-order-status')).toHaveText('Not saved')
  await expect.poll(() => shownOrder(page)).toEqual(order)
  expect(await storedOrder(db)).toEqual(before)
})

test.describe('on a computer', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 })

  test('a section is dragged with the mouse, Escape cancels, and the arrows work with the keyboard', async ({ page, db }, info) => {
    const order = await openOrder(page)
    const from = await middle(page, 'drag', order[5])
    const target = await middle(page, 'row', order[2])
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x, target.y - 5, { steps: 8 })
    await expect(page.getByTestId(`section-row-${order[5]}`)).toContainText(/^3/)
    await capture(page, info, 'desktop-dragging')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId(`section-row-${order[5]}`)).toContainText(/^6/)
    await page.mouse.up()
    expect(await shownOrder(page)).toEqual(order)

    // A quick drag: the button is released before the next frame.
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x, target.y - 5)
    await page.mouse.up()
    const dragged = moved(order, 5, 2)
    await expect.poll(() => shownOrder(page)).toEqual(dragged)
    await expect(page.getByTestId('section-order-status')).toHaveText('Saved')

    await page.getByTestId(`section-up-${order[5]}`).focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => shownOrder(page)).toEqual(moved(dragged, 2, 1))
    await page.keyboard.press('Enter')
    const expected = moved(dragged, 2, 0)
    await expect.poll(() => shownOrder(page)).toEqual(expected)
    // The first section can't go up, so the focus is on its other arrow.
    await expect(page.getByTestId(`section-down-${order[5]}`)).toBeFocused()
    await expect.poll(async () => (await storedOrder(db)).slice(0, expected.length)).toEqual(expected)
  })
})
