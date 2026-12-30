import type { Page } from '@playwright/test'
import { buildTrip, finishTrip, item, items, listInOrder } from './pages/data'
import { box, capture, expect, finger, PHONE, scrollTo, scrollTop, test } from './pages/phone'
import { checkbox, expectNoSidewaysScroll, openList, row } from './pages/screens'
import { fakeWakeLock } from './pages/wake-lock'

test.use(PHONE)

const WEEK = ['White Chicken Chili', 'Sushi Crispy Rice (Salmon)', 'Thai Basil Pork'].join('\n')
const bar = (page: Page) => page.getByTestId('pocket-lock')
const slider = (page: Page) => page.getByTestId('pocket-lock-slider')

/** Slide the handle that share of the way, and let go. */
async function slide(page: Page, share: number) {
  const track = await box(slider(page))
  const handle = await box(page.getByTestId('pocket-lock-handle'))
  const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }
  const to = { x: from.x + (track.width - handle.width) * share, y: from.y - 20 }
  const touch = await finger(page)
  await touch.down(from)
  await touch.move(from, to)
  await touch.up()
}

async function lock(page: Page) {
  await page.getByTestId('lock-btn').tap()
  await expect(bar(page)).toBeVisible()
}

/** Taps with a finger on everything in sight that could react, except the lock itself. Returns how many. */
async function tapEverything(page: Page): Promise<number> {
  const points = await page.evaluate(() =>
    [...document.querySelectorAll('a, button, input, select, [role="tab"], [data-place]')]
      .filter(element => !element.closest('[data-pocket-lock]'))
      .map(element => element.getBoundingClientRect())
      .filter(({ width, height, x, y }) => width > 0 && height > 0 && x >= 0 && y >= 0)
      .map(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 })))
  const { width, height } = page.viewportSize()!
  const lockTop = (await box(bar(page))).y
  const seen = points.filter(point => point.x < width && point.y < Math.min(height, lockTop))
  for (const { x, y } of seen) await page.touchscreen.tap(x, y)
  return seen.length
}

/** What the page holds. The round buttons come and go with scrolling, and are hidden while it is locked. */
const content = (page: Page) => page.locator('main > *').first().evaluate(element => {
  const copy = element.cloneNode(true) as Element
  for (const button of copy.querySelectorAll('[data-testid$="floating-btn"]')) button.replaceWith()
  return copy.innerHTML
})

test('locked, the list scrolls and nothing on the page reacts', async ({ page, request, db }, info) => {
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  await capture(page, info, 'list-unlocked')
  await lock(page)
  // The other shopper's changes still arrive.
  const milk = await item(db, 'milk')
  await request.patch(`/api/trips/${tripId}/items/${milk.id}`, { data: { quantity: 3 } })
  await expect(page.getByTestId('bottom-nav')).toBeHidden()
  await capture(page, info, 'locked')

  const url = page.url()
  const sent: string[] = []
  page.on('request', request => {
    if (request.method() !== 'GET') sent.push(request.url())
  })
  const before = await items(db)
  await expect(row(page, milk.id)).toContainText('3', { timeout: 10_000 })
  const shown = await content(page)
  expect(await tapEverything(page)).toBeGreaterThan(8)

  // A finger moves the list, and comes to rest on a row.
  const touch = await finger(page)
  await touch.down({ x: 200, y: 600 })
  await touch.move({ x: 200, y: 600 }, { x: 200, y: 250 })
  await touch.up()
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(200)
  await expect(bar(page)).toBeInViewport({ ratio: 1 })
  expect(await tapEverything(page)).toBeGreaterThan(8)
  await capture(page, info, 'locked-scrolled')

  expect(sent).toEqual([])
  expect(page.url()).toBe(url)
  expect(await content(page) === shown, 'the page is as it was').toBe(true)
  expect(await items(db)).toEqual(before)

  // The last row can be scrolled clear of the lock.
  await scrollTo(page, 100_000)
  const last = (await listInOrder(db)).at(-1)!
  const { y, height } = await box(row(page, last.id))
  expect(y + height).toBeLessThanOrEqual((await box(bar(page))).y)
})

test('only a full slide unlocks', async ({ page, request, db }, info) => {
  await openList(page, await buildTrip(request, WEEK))
  await lock(page)
  const handle = page.getByTestId('pocket-lock-handle')
  await handle.tap()
  await slide(page, 0.5)
  await slide(page, 0.9)
  await expect(bar(page)).toBeVisible()

  // The handle follows the finger, and goes back when the phone interrupts.
  const track = await box(slider(page))
  await expect.poll(async () => (await box(handle)).x).toBe(track.x)
  const start = await box(handle)
  const from = { x: start.x + 20, y: start.y + 20 }
  const touch = await finger(page)
  await touch.down(from)
  await touch.move(from, { x: from.x + 150, y: from.y })
  expect((await box(handle)).x - start.x).toBeGreaterThan(100)
  await capture(page, info, 'unlocking')
  await touch.cancel()
  await expect.poll(async () => (await box(handle)).x).toBe(start.x)
  // A finger that comes down elsewhere on the track doesn't move it.
  const middle = { x: track.x + track.width / 2, y: from.y }
  await touch.down(middle)
  await touch.move(middle, { x: track.x + track.width, y: from.y })
  await touch.up()
  expect((await box(handle)).x).toBe(start.x)
  await expect(bar(page)).toBeVisible()

  await slide(page, 1)
  await expect(bar(page)).toHaveCount(0)
  await expect(page.getByTestId('bottom-nav')).toBeVisible()
  expect(await page.locator('[inert]').count()).toBe(0)
  const [first] = await listInOrder(db)
  await checkbox(page, first.id).tap()
  await expect(checkbox(page, first.id)).toBeChecked()
})

for (const lost of [['pointerup'], ['pointerup', 'pointercancel', 'lostpointercapture']]) {
  test(`the slide works again after iOS lost ${lost.join(', ')}`, async ({ page, request }) => {
    await openList(page, await buildTrip(request, WEEK))
    await lock(page)
    const handle = page.getByTestId('pocket-lock-handle')
    const start = await box(handle)
    await page.evaluate(types => {
      const swallow = (event: Event) => event.stopImmediatePropagation()
      for (const type of types) window.addEventListener(type, swallow, true)
      window.addEventListener('test-over', () => {
        for (const type of types) window.removeEventListener(type, swallow, true)
      })
    }, lost)
    await slide(page, 0.6)
    // Without the end of the capture nothing tells that the finger is gone, until the next one comes.
    if (!lost.includes('lostpointercapture')) await expect.poll(async () => (await box(handle)).x).toBe(start.x)
    await page.evaluate(() => window.dispatchEvent(new Event('test-over')))
    await expect(bar(page)).toBeVisible()
    await slide(page, 1)
    await expect(bar(page)).toHaveCount(0)
  })
}

test('after a reload the menu is out of reach before the scripts have started', async ({ page, request }) => {
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  await lock(page)
  let start = () => {}
  const started = new Promise<void>(resolve => { start = resolve })
  await page.route('**/_next/static/**/*.js', async route => {
    await started
    await route.continue()
  })
  await page.reload({ waitUntil: 'commit' })
  await page.getByTestId('bottom-nav-trips').tap({ noWaitAfter: true })
  await page.waitForTimeout(500)
  await expect(page).toHaveURL(new RegExp(`/trips/${tripId}$`))
  await expect(bar(page)).toHaveCount(0)
  start()
  await expect(bar(page)).toBeVisible()
  await slide(page, 1)
  await expect(bar(page)).toHaveCount(0)
  await page.getByTestId('bottom-nav-trips').tap()
  await expect(page).toHaveURL(/\/$/)
})

/** Reloads the locked list, which then waits for its trip. Returns what lets it in. */
async function reloadWithoutTrip(page: Page, tripId: string) {
  let letIn = () => {}
  const isLetIn = new Promise<void>(resolve => { letIn = resolve })
  await page.route(`**/api/trips/${tripId}`, async route => {
    await isLetIn
    await route.continue()
  })
  // The trip kept on the phone would show after a moment.
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => { throw new Error('No storage in this test') }
  })
  await page.reload()
  await expect(bar(page)).toBeVisible()
  await expect(page.getByTestId('trip-title')).toHaveCount(0)
  return letIn
}

test('a slide begun while the list loads goes on when the list arrives', async ({ page, request }) => {
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  await lock(page)
  const letIn = await reloadWithoutTrip(page, tripId)
  const track = await box(slider(page))
  const handle = await box(page.getByTestId('pocket-lock-handle'))
  const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }
  const middle = { x: from.x + 100, y: from.y }
  const touch = await finger(page)
  await touch.down(from)
  await touch.move(from, middle)
  letIn()
  await expect(page.getByTestId('trip-title')).toBeVisible()
  expect((await box(page.getByTestId('pocket-lock-handle'))).x).toBeCloseTo(handle.x + 100, 0)
  await touch.move(middle, { x: from.x + track.width - handle.width, y: from.y })
  await touch.up()
  await expect(bar(page)).toHaveCount(0)
  await expect(page.getByTestId('bottom-nav')).toBeVisible()
  expect(await page.locator('[inert]').count()).toBe(0)
})

test('no tap gets through while the list arrives, and the lock stays the same one', async ({ page, request, db }) => {
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  await lock(page)
  const letIn = await reloadWithoutTrip(page, tripId)
  // Notes whatever a tap could reach at any moment from here on.
  await bar(page).evaluate(element => {
    const reached = new Set<string>()
    Object.assign(window, { lockBefore: element, reached })
    const look = () => {
      for (const control of document.querySelectorAll('a, button, input, select')) {
        if (!control.closest('[inert], [data-pocket-lock]')) reached.add(control.outerHTML.slice(0, 80))
      }
    }
    const { removeChild } = Node.prototype
    Node.prototype.removeChild = function <T extends Node>(child: T): T {
      const removed = removeChild.call(this, child) as T
      look()
      return removed
    }
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true })
  })
  const sent: string[] = []
  page.on('request', request => {
    if (request.method() !== 'GET') sent.push(request.url())
  })
  const url = page.url()
  letIn()
  for (let count = 0; count < 10; count++) {
    for (const y of [40, 300, 500]) await page.touchscreen.tap(350, y)
  }
  await expect(page.getByTestId('trip-title')).toBeVisible()
  expect(await tapEverything(page)).toBeGreaterThan(8)
  const { isSame, reached } = await bar(page).evaluate(element => {
    const page = window as unknown as { lockBefore: Element; reached: Set<string> }
    return { isSame: page.lockBefore === element, reached: [...page.reached] }
  })
  expect(isSame).toBe(true)
  expect(reached).toEqual([])
  expect(sent).toEqual([])
  expect(page.url()).toBe(url)
  expect((await items(db)).filter(({ isChecked }) => isChecked)).toEqual([])
})

test('after a reload the menu works when the scripts fail, or the lock is gone', async ({ page, request, expectedErrors }) => {
  expectedErrors.push(/ERR_FAILED/)
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  await lock(page)
  await page.route('**/_next/static/**/*.js', route => route.abort())
  await page.reload()
  await page.getByTestId('bottom-nav-trips').tap()
  await expect(page).toHaveURL(/\/$/)
  await page.unroute('**/_next/static/**/*.js')

  // Finished while the page was closed.
  await finishTrip(request, tripId)
  await openList(page, tripId)
  await expect(page.getByTestId('finished-note')).toBeVisible()
  await expect(bar(page)).toHaveCount(0)
  await page.getByTestId('bottom-nav-trips').tap()
  await expect(page).toHaveURL(/\/$/)
})

test('it stays locked after a reload and a step back, and is gone once the list is left', async ({ page, request }) => {
  const tripId = await buildTrip(request, WEEK)
  await page.goto('/')
  await openList(page, tripId)
  await lock(page)
  await page.reload()
  await expect(bar(page)).toBeVisible()
  await expect(page.getByTestId('trip-title')).toBeVisible()
  await slide(page, 1)
  await expect(bar(page)).toHaveCount(0)

  // The first step back, as by swiping from the edge, stays on the list.
  await lock(page)
  await page.goBack()
  await expect(bar(page)).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/trips/${tripId}$`))
  await slide(page, 1)
  await expect(bar(page)).toHaveCount(0)
  await expect(page.getByTestId('trip-title')).toBeVisible()

  await lock(page)
  await page.evaluate(() => window.history.go(-2))
  await expect(page).toHaveURL(/\/$/)
  await openList(page, tripId)
  await expect(page.getByTestId('lock-btn')).toBeVisible()
})

test('it can be locked from far down, and closes what is open', async ({ page, request, db }, info) => {
  await openList(page, await buildTrip(request, WEEK))
  const floating = page.getByTestId('lock-floating-btn')
  await expect(floating).toHaveCount(0)
  await scrollTo(page, 600)
  await expect(floating).toBeVisible()
  await capture(page, info, 'lock-floating')
  const add = await box(page.getByTestId('add-floating-btn'))
  const button = await box(floating)
  expect(button.y + button.height).toBeLessThan(add.y)

  const chosen = (await listInOrder(db)).at(-3)!
  await page.getByTestId(`item-menu-${chosen.id}`).tap()
  await page.getByTestId(`item-edit-${chosen.id}`).tap()
  await expect(row(page, chosen.id).getByRole('button', { name: 'Save' })).toBeVisible()
  const top = await scrollTop(page)
  await floating.tap()
  await expect(bar(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save', includeHidden: true })).toHaveCount(0)
  await expect(floating).toBeHidden()
  await expect(page.getByTestId('add-floating-btn')).toBeHidden()
  await slide(page, 1)
  await expect(floating).toBeFocused()
  expect(Math.abs(await scrollTop(page) - top)).toBeLessThan(80)
})

test('a touch while locked keeps the screen on again', async ({ page, request }) => {
  const phone = await fakeWakeLock(page)
  await openList(page, await buildTrip(request, WEEK))
  await page.getByTestId('keep-awake-switch').tap()
  await lock(page)
  expect(await phone.held()).toBe(1)
  await phone.takeBack()
  expect(await phone.held()).toBe(0)
  await page.touchscreen.tap(200, 500)
  await expect.poll(phone.held).toBe(1)
  await expect(bar(page)).toBeVisible()
})

test('a trip that ends elsewhere ends the lock', async ({ page, request }) => {
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  await lock(page)
  await finishTrip(request, tripId)
  await expect(page.getByTestId('ended-elsewhere')).toBeVisible({ timeout: 10_000 })
  await expect(bar(page)).toHaveCount(0)
  await expect(page.getByTestId('current-trip-link').or(page.getByTestId('all-trips-link'))).toBeEnabled()
  expect(await page.locator('[inert]').count()).toBe(0)
})

test('the arrow keys unlock too, as VoiceOver does', async ({ page, request }) => {
  await openList(page, await buildTrip(request, WEEK))
  await lock(page)
  await expect(page.getByRole('slider', { name: 'Locked. Slide to unlock' })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(bar(page)).toBeVisible()
  await slider(page).focus()
  await page.keyboard.press('ArrowRight')
  await expect(bar(page)).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(bar(page)).toHaveCount(0)
  await expect(page.getByTestId('lock-btn')).toBeFocused()
})

test('what is added to the page later is out of reach too', async ({ page, request }) => {
  await openList(page, await buildTrip(request, WEEK))
  await lock(page)
  await page.evaluate(() => {
    const late = Object.assign(document.createElement('div'), { id: 'late' })
    document.body.append(late)
  })
  await expect(page.locator('#late')).toHaveAttribute('inert', '')
})

for (const [name, viewport] of [['320', { width: 320, height: 568 }], ['landscape', { width: 844, height: 390 }]] as const) {
  test.describe(name, () => {
    test.use({ viewport })

    test(`the controls and the lock fit at ${name}`, async ({ page, request, db }, info) => {
      await openList(page, await buildTrip(request, WEEK))
      for (const id of ['keep-awake-switch', 'lock-btn', 'hide-checked-btn']) {
        expect((await box(page.getByTestId(id))).height).toBeGreaterThanOrEqual(44)
      }
      await expectNoSidewaysScroll(page)
      await capture(page, info, `list-${name}`)
      await scrollTo(page, 500)
      await expect(page.getByTestId('lock-floating-btn')).toBeInViewport({ ratio: 1 })
      await capture(page, info, `lock-floating-${name}`)
      await page.getByTestId('lock-floating-btn').tap()
      await expect(bar(page)).toBeInViewport({ ratio: 1 })
      await expectNoSidewaysScroll(page)
      const before = await content(page)
      expect(await tapEverything(page)).toBeGreaterThan(2)
      expect(await content(page)).toBe(before)
      await scrollTo(page, 100_000)
      const last = (await listInOrder(db)).at(-1)!
      const { y, height } = await box(row(page, last.id))
      expect(y + height).toBeLessThanOrEqual((await box(bar(page))).y)
      await capture(page, info, `locked-${name}`)
      await slide(page, 1)
      await expect(bar(page)).toHaveCount(0)
    })
  })
}

test.describe('on a computer', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 })

  test('there is no lock', async ({ page, request }) => {
    await openList(page, await buildTrip(request, WEEK))
    await expect(page.getByTestId('hide-checked-btn')).toBeVisible()
    await expect(page.getByTestId('lock-btn')).toHaveCount(0)
  })
})
