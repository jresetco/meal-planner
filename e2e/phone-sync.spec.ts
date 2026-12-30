import type { Page } from '@playwright/test'
import { buildTrip, createTrip, finishTrip, item, itemById, items, listInOrder, tripStatus } from './pages/data'
import { box, capture, expect, PHONE, scrollTo, scrollTop, test } from './pages/phone'
import { checkbox, expectListOrder, openList, row } from './pages/screens'
import { enterCode, requestEmailHere, signInByCode } from './pages/sign-in'
import { SECOND_SHOPPER, SHOPPER } from './support/env'
import { createSessionToken } from '@/lib/session-token'

test.use(PHONE)

const WEEK = ['White Chicken Chili', 'Sushi Crispy Rice (Salmon)', 'Thai Basil Pork', 'Baked Ziti'].join('\n')
/** What one shopper does has to show on the other phone within this time. */
const SOON = { timeout: 10_000 }

/** Counts the polls of a page from now on. */
function countPolls(page: Page) {
  const polls: string[] = []
  page.on('request', request => {
    if (request.url().includes('/api/trips/active')) polls.push(request.url())
  })
  return polls
}

/** What the browser does when the phone is locked or another app is opened, and back. */
const setHidden = (page: Page, isHidden: boolean) => page.evaluate(hidden => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
  document.dispatchEvent(new Event('visibilitychange'))
}, isHidden)

test('two shoppers check different items at the same time and see each other\'s', async ({ page, partner, request, db }) => {
  const tripId = await buildTrip(request, WEEK)
  await Promise.all([openList(page, tripId), openList(partner, tripId)])
  const all = await listInOrder(db)
  const mine = all.slice(0, 4)
  const theirs = all.slice(-4)
  const checkAll = async (phone: Page, entries: typeof all) => {
    for (const { id } of entries) await checkbox(phone, id).tap()
  }
  await Promise.all([checkAll(page, mine), checkAll(partner, theirs)])

  await Promise.all([page, partner].flatMap(phone =>
    [...mine, ...theirs].map(({ id }) => expect(checkbox(phone, id)).toBeChecked(SOON))))
  await Promise.all([page, partner].map(phone =>
    expect(phone.getByTestId('progress-text')).toHaveText(`8 of ${all.length} bought`)))
  expect((await items(db)).filter(entry => entry.isChecked)).toHaveLength(8)
  await expectListOrder(page, db)
  await expectListOrder(partner, db)

  // Unchecking, adding and changing arrive too. Nobody is named: both sessions are from before people had user records.
  await checkbox(partner, mine[0].id).tap()
  await partner.getByTestId('add-item-name').fill('Birthday candles')
  await partner.getByTestId('add-item-btn').tap()
  await expect(checkbox(page, mine[0].id)).not.toBeChecked(SOON)
  await expect(page.getByText('Birthday candles')).toBeVisible(SOON)
  await expect(page.getByText(/second-shopper|Default User|checked by/i)).toHaveCount(0)
})

test('who checked an item off arrives with the sync, without a reload', async ({ page, partner, mail, request, db }, info) => {
  await signInByCode(page, mail, SHOPPER)
  await signInByCode(partner, mail, SECOND_SHOPPER)
  const tripId = await buildTrip(request, WEEK)
  await Promise.all([openList(page, tripId), openList(partner, tripId)])
  // Gone if a page is loaded again.
  for (const phone of [page, partner]) await phone.evaluate(() => Object.assign(window, { wasNotReloaded: true }))
  const [eggs, milk] = [await item(db, 'eggs'), await item(db, 'milk')]
  const checkedBy = (phone: Page, id: string) => phone.getByTestId(`checked-by-${id}`)

  await checkbox(partner, eggs.id).tap()
  await expect(checkedBy(page, eggs.id)).toHaveText('Checked by second-shopper', SOON)
  await capture(page, info, 'checked-by')
  await checkbox(page, milk.id).tap()
  await expect(checkedBy(partner, milk.id)).toHaveText('Checked by shopper', SOON)
  // Nobody is told about their own.
  await expect(checkedBy(partner, eggs.id)).toHaveCount(0)
  await expect(checkedBy(page, milk.id)).toHaveCount(0)

  // Unchecked here and checked again: now it was this shopper.
  await checkbox(page, eggs.id).tap()
  await expect(checkbox(partner, eggs.id)).not.toBeChecked(SOON)
  await checkbox(page, eggs.id).tap()
  await expect(checkedBy(partner, eggs.id)).toHaveText('Checked by shopper', SOON)
  await expect(checkedBy(page, eggs.id)).toHaveCount(0)
  for (const phone of [page, partner]) expect(await phone.evaluate(() => 'wasNotReloaded' in window)).toBe(true)
})

for (const { title, session } of [
  // The allowlist of the running app can't be changed: this address is as good as taken off it.
  { title: 'whose address was taken off the allowlist', session: () => createSessionToken('removed@example.test') },
  { title: 'that expired', session: () => createSessionToken(SHOPPER, -60) },
]) {
  test(`a session ${title} while the list is open leads to sign-in and back to the list`, async ({
    page, context, mail, request, db, expectedErrors,
  }) => {
    expectedErrors.push(/\/api\/trips\/active.* 401 /)
    const tripId = await buildTrip(request, WEEK)
    const eggs = await item(db, 'eggs')
    await openList(page, tripId)
    const polls = countPolls(page)
    await expect.poll(() => polls.length, SOON).toBeGreaterThan(0)

    const [cookie] = await context.cookies()
    await context.addCookies([{ ...cookie, value: await session() }])
    const notice = page.getByTestId('sync-problem')
    await expect(notice).toHaveText('You are signed out. Sign in', SOON)
    // It stops asking, and never says that the connection is gone.
    const count = polls.length
    await page.waitForTimeout(6_000)
    expect(polls.length).toBe(count)
    await expect(notice).toHaveText('You are signed out. Sign in')

    await notice.getByRole('link', { name: 'Sign in' }).tap()
    await expect(page).toHaveURL(/\/auth\/login\?from=/)
    await enterCode(page, (await requestEmailHere(page, mail, SHOPPER)).code)
    await expect(page).toHaveURL(new RegExp(`/trips/${tripId}$`))
    await expect(checkbox(page, eggs.id)).toBeVisible()
    await expect(notice).toHaveCount(0)
  })
}

test('changes from the other phone leave an open editor and the scroll position alone', async ({ page, partner, request, db }, info) => {
  const tripId = await buildTrip(request, WEEK)
  await Promise.all([openList(page, tripId), openList(partner, tripId)])
  const listed = await listInOrder(db)
  const edited = listed[Math.floor(listed.length / 2)]
  const [first, second] = listed

  await page.getByTestId(`item-menu-${edited.id}`).tap()
  await page.getByTestId(`item-edit-${edited.id}`).tap()
  await page.getByTestId('item-edit-name').fill('Half typed')
  await page.getByTestId('item-edit-name').evaluate((input: HTMLInputElement) => input.setSelectionRange(4, 4))
  const before = { top: await scrollTop(page), y: (await box(row(page, edited.id))).y }
  expect(before.top).toBeGreaterThan(200)

  // Two rows above leave, and the item in the editor is changed and checked off.
  for (const { id } of [first, second]) {
    await partner.getByTestId(`item-menu-${id}`).tap()
    await partner.getByTestId(`item-hide-${id}`).tap()
  }
  await partner.getByTestId(`item-menu-${edited.id}`).tap()
  await partner.getByTestId(`item-edit-${edited.id}`).tap()
  await partner.getByTestId('item-edit-qty').fill('7 cans')
  await partner.getByTestId('item-edit-save').tap()
  await checkbox(partner, edited.id).tap()
  await expect(page.getByTestId('progress-text')).toHaveText(`1 of ${listed.length - 2} bought`, SOON)
  await expect(row(page, second.id)).toHaveCount(0)
  await expect.poll(async () => (await itemById(db, edited.id)).isChecked).toBe(true)
  await page.waitForTimeout(5_000)

  await expect(page.getByTestId('item-edit-name')).toHaveValue('Half typed')
  await expect(page.getByTestId('item-edit-name')).toBeFocused()
  expect(await page.getByTestId('item-edit-name').evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(4)
  expect(Math.abs((await box(row(page, edited.id))).y - before.y)).toBeLessThanOrEqual(1)
  expect(await scrollTop(page)).toBeLessThan(before.top)
  await capture(page, info, 'editor-during-sync')

  // Closing the editor shows what the other shopper made of the item.
  await page.getByTestId('item-edit-cancel').tap()
  await expect(row(page, edited.id)).toContainText('7 cans')
  await expect(checkbox(page, edited.id)).toBeChecked()
})

/** The ids of the rows between the bar at the top and the end of the page, from top to bottom. */
const rowsInSight = (page: Page) => page.locator('main').evaluate(main => {
  const top = main.querySelector('[data-sticky-bar]')!.getBoundingClientRect().bottom
  const { bottom } = main.getBoundingClientRect()
  return [...main.querySelectorAll<HTMLElement>('[data-place]')]
    .filter(element => element.getBoundingClientRect().bottom > top && element.getBoundingClientRect().top < bottom)
    .map(element => element.dataset.testid!.replace('item-', ''))
})

test('the rows in sight stay put while the other phone removes others, out of sight and in sight', async ({ page, partner, request, db }) => {
  const tripId = await buildTrip(request, WEEK)
  await Promise.all([openList(page, tripId), openList(partner, tripId)])
  const listed = await listInOrder(db)
  const watched = listed[Math.floor(listed.length / 2)]
  await scrollTo(page, 0)
  await scrollTo(page, (await box(row(page, watched.id))).y - 300)
  const { y } = await box(row(page, watched.id))

  const inSight = await rowsInSight(page)
  const place = inSight.indexOf(watched.id)
  expect(place).toBeGreaterThan(0)
  expect(inSight.length).toBeGreaterThan(place + 2)
  expect(inSight).not.toContain(listed[0].id)
  // Above everything in sight, below the watched row, and the first one in sight.
  for (const id of [listed[0].id, inSight[place + 1], inSight[0]]) {
    await partner.getByTestId(`item-menu-${id}`).tap()
    await partner.getByTestId(`item-hide-${id}`).tap()
    await expect(row(page, id)).toHaveCount(0, SOON)
    expect(Math.abs((await box(row(page, watched.id))).y - y), `after ${id} left`).toBeLessThanOrEqual(1)
  }
})

test('nothing moves under a finger, so a tap checks the item it was aimed at', async ({ page, request, db }) => {
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  const listed = await listInOrder(db)
  await scrollTo(page, (await box(row(page, listed[2].id))).y - 250)
  // It is in sight above the target, but not the first in sight, so its leaving moves the target.
  const [leaving, target] = [listed[2], listed[3]]
  expect((await rowsInSight(page))[0]).not.toBe(leaving.id)

  // The poll that brings the change is answered while the finger is down.
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  let isHolding = false
  await page.route('**/api/trips/active**', async route => {
    const response = await route.fetch()
    if (!isHolding && (await response.json()).changed) {
      isHolding = true
      await held
    }
    await route.fulfill({ response })
  })
  await request.patch(`/api/trips/${tripId}/items/${leaving.id}`, { data: { isHidden: true } })
  await expect.poll(() => isHolding, SOON).toBe(true)

  const before = await box(row(page, target.id))
  const touch = await page.context().newCDPSession(page)
  const finger = { x: before.x + 150, y: before.y + before.height / 2 }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger] })
  const answered = page.waitForResponse('**/api/trips/active**')
  release()
  await (await answered).finished()
  await page.waitForTimeout(250)
  expect((await box(row(page, target.id))).y).toBe(before.y)
  await expect(row(page, leaving.id)).toHaveCount(1)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })

  await expect(row(page, leaving.id)).toHaveCount(0, SOON)
  // On a slow machine the touch can count as a long press, which checks nothing.
  const checked = (await items(db)).filter(entry => entry.isChecked).map(entry => entry.id)
  expect([[], [target.id]]).toContainEqual(checked)
})

test('an open menu stays, also when its item is hidden on the other phone', async ({ page, partner, request, db }) => {
  const tripId = await buildTrip(request, WEEK)
  await Promise.all([openList(page, tripId), openList(partner, tripId)])
  const eggs = await item(db, 'eggs')
  const milk = await item(db, 'milk')
  await page.getByTestId(`item-menu-${eggs.id}`).tap()
  await expect(page.getByTestId('item-sheet')).toBeVisible()

  await partner.getByTestId(`item-menu-${eggs.id}`).tap()
  await partner.getByTestId(`item-hide-${eggs.id}`).tap()
  await checkbox(partner, milk.id).tap()
  await expect(checkbox(page, milk.id)).toBeChecked(SOON)
  await expect(page.getByTestId('item-sheet')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).tap()
  await expect(row(page, eggs.id)).toHaveCount(0)
})

test('a meal added on one phone arrives on the other, and a half-made choice there is kept', async ({ page, partner, request, db }, info) => {
  const tripId = await buildTrip(request, 'White Chicken Chili\nBaked Ziti')
  await Promise.all([openList(page, tripId), openList(partner, tripId)])
  await partner.getByTestId('add-meal-input').fill('Soba Noodles')
  await partner.getByTestId('add-meal-btn').tap()
  await expect(page.getByTestId('chip-status-2')).toHaveText('Pick one', SOON)

  await page.getByTestId('chip-resolve-2').tap()
  await page.getByTestId('recipe-search-2').fill('Turk')
  await capture(page, info, 'resolve-dialog')
  await partner.getByTestId('add-meal-input').fill('Turkey Taco Skillet')
  await partner.getByTestId('add-meal-btn').tap()
  await expect(page.getByTestId('recipe-chip-3')).toHaveCount(1, SOON)
  await expect(page.getByTestId('recipe-search-2')).toHaveValue('Turk')
  await expect(page.getByTestId('recipe-search-2')).toBeFocused()
  await page.locator('[data-testid^="recipe-result-2-"]').filter({ hasText: 'Turkey Taco Skillet' }).tap()
  await expect(page.getByTestId('row-status-2')).toHaveText('Matched')
  await page.getByTestId('resolve-done-btn').tap()
  await expect(partner.getByTestId('recipe-chip-2')).toContainText('Turkey Taco Skillet', SOON)
  await expect(row(page, (await item(db, 'ground turkey')).id)).toBeVisible()
})

test('a check-off on its way wins over what the server said before',async ({ page, partner, request, db }) => {
  const tripId = await buildTrip(request, WEEK)
  await Promise.all([openList(page, tripId), openList(partner, tripId)])
  const eggs = await item(db, 'eggs')
  const [first, second] = (await listInOrder(db)).filter(entry => entry.id !== eggs.id)

  // Everything the box shows from here on.
  await page.evaluate(testId => {
    const seen: boolean[] = []
    Object.assign(window, { seen })
    const watch = () => {
      const box = document.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`)
      if (box) seen.push(box.checked)
      requestAnimationFrame(watch)
    }
    watch()
  }, `item-check-${eggs.id}`)

  // An answer to a poll is held back: it is from before the check-off, and arrives after it is done.
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  let isHolding = false
  await page.route('**/api/trips/active**', async route => {
    if (isHolding) return route.continue()
    isHolding = true
    const response = await route.fetch()
    await held
    await route.fulfill({ response })
  })
  await checkbox(partner, first.id).tap()
  await expect.poll(() => isHolding, SOON).toBe(true)
  await checkbox(page, eggs.id).tap()
  await expect.poll(async () => (await itemById(db, eggs.id)).isChecked).toBe(true)
  release()
  await expect(checkbox(page, first.id)).toBeChecked(SOON)
  await expect(checkbox(page, eggs.id)).toBeChecked()

  // A slow change: polls are due while it is under way.
  await page.route('**/api/trips/*/items/*', async route => {
    await new Promise(resolve => setTimeout(resolve, 6_000))
    await route.continue()
  })
  await checkbox(page, eggs.id).tap()
  await checkbox(partner, second.id).tap()
  await expect(checkbox(page, second.id)).toBeChecked({ timeout: 15_000 })
  await expect.poll(async () => (await itemById(db, eggs.id)).isChecked).toBe(false)

  // Checked once and unchecked once, without flickering in between.
  const seen = await page.evaluate(() => (window as unknown as { seen: boolean[] }).seen)
  expect(seen.filter((value, n) => value !== seen[n - 1])).toEqual([false, true, false])
})

test('a reload that ends late does not undo what a poll brought meanwhile', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/\/items\/.* 500/)
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  const [mine, , , theirs] = await listInOrder(db)

  // A check-off fails, which loads the trip again. That answer is held back.
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  let isHolding = false
  await page.route(`**/api/trips/${tripId}`, async route => {
    const response = await route.fetch()
    isHolding = true
    await held
    await route.fulfill({ response })
  })
  await page.route('**/api/trips/*/items/*', route => route.fulfill({ status: 500, json: { error: 'Test failure' } }))
  await checkbox(page, mine.id).tap()
  await expect.poll(() => isHolding).toBe(true)
  await request.patch(`/api/trips/${tripId}/items/${theirs.id}`, { data: { isChecked: true } })
  await expect(checkbox(page, theirs.id)).toBeChecked(SOON)

  const reloaded = page.waitForResponse(`**/api/trips/${tripId}`)
  release()
  await (await reloaded).finished()
  await page.waitForTimeout(500)
  expect(await checkbox(page, theirs.id).isChecked()).toBe(true)
})

test('a change that hangs is given up and the list then shows the truth, and silence is announced', async ({ page, request, db }) => {
  test.setTimeout(90_000)
  await openList(page, await buildTrip(request, WEEK))
  const eggs = await item(db, 'eggs')
  const milk = await item(db, 'milk')
  const notice = page.getByTestId('sync-problem')
  const message = page.getByTestId('message')

  // The check-off arrives, but its answer doesn't.
  await page.route('**/api/trips/*/items/*', async route => void (await route.fetch()))
  await checkbox(page, eggs.id).tap()
  await expect(message).toContainText("Couldn't reach the server", { timeout: 20_000 })
  await expect(checkbox(page, eggs.id)).toBeChecked(SOON)
  expect((await itemById(db, eggs.id)).isChecked).toBe(true)
  await expect(notice).toHaveCount(0, SOON)
  await page.getByRole('button', { name: 'Dismiss' }).tap()

  // Nothing gets through any more, without any request failing by itself.
  await page.route('**/api/**', () => {})
  await checkbox(page, milk.id).tap()
  await expect(checkbox(page, milk.id)).toBeChecked()
  await expect(notice).toContainText('No connection', { timeout: 15_000 })
  await expect(message).toContainText("Couldn't reach the server")
  await expect(checkbox(page, milk.id)).not.toBeChecked()

  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await expect(notice).toHaveCount(0, { timeout: 30_000 })
  await checkbox(page, milk.id).tap()
  await expect.poll(async () => (await itemById(db, milk.id)).isChecked, SOON).toBe(true)
})

test('a trip finished or replaced on the other phone is announced, with the way to the current one', async ({
  page, partner, request, db, expectedErrors,
}, info) => {
  // The failing polls and the refused check-off of the last part.
  expectedErrors.push(/\/api\/trips\/active.* 500/, /\/items\/.* 409/)
  const first = await buildTrip(request, 'Baked Ziti')
  await Promise.all([openList(page, first), openList(partner, first)])
  await scrollTo(page, 500)
  await partner.getByTestId('finish-trip-btn').tap()
  await partner.getByTestId('confirm-finish-btn').tap()
  await expect(partner.getByTestId('history-trip-0')).toBeVisible()

  const note = page.getByTestId('ended-elsewhere')
  await expect(note).toContainText('finished on another device', SOON)
  await expect(note).toContainText('No trip is active now')
  await expect(note).toBeInViewport()
  await expect(page.getByTestId('add-item-name')).toHaveCount(0)

  // Reopened over there: the list is back here.
  await partner.getByTestId('reopen-trip-0').tap()
  await expect(page.getByTestId('add-item-name')).toBeVisible(SOON)
  await expect(note).toHaveCount(0)

  const second = await createTrip(request, 'Thai Basil Pork')
  await request.patch(`/api/trips/${second}`, { data: { label: 'New Year' } })
  await partner.goto(`/trips/${second}/review`)
  await partner.getByTestId('build-btn').tap()
  await partner.getByTestId('confirm-finish-btn').tap()
  await expect(note).toContainText('The current trip is New Year.', SOON)
  await capture(page, info, 'ended-elsewhere')
  await page.getByTestId('current-trip-link').tap()
  await expect(page).toHaveURL(new RegExp(`/trips/${second}$`))
  await expect(page.getByTestId('trip-title')).toHaveText('New Year')

  // Found out by a check-off that the server refuses, before a poll tells.
  await page.route('**/api/trips/active**', route => route.fulfill({ status: 500, json: { error: 'Test failure' } }))
  await finishTrip(request, second)
  await checkbox(page, (await item(db, 'thai basil', second)).id).tap()
  await expect(note).toContainText('finished on another device')
  expect(await tripStatus(db, second)).toBe('FINISHED')
})

test('finishing the trip here is not announced as done elsewhere', async ({ page, request }) => {
  await openList(page, await buildTrip(request, 'Baked Ziti'))
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="ended-elsewhere"]')) Object.assign(window, { wasAnnounced: true })
    }).observe(document.body, { childList: true, subtree: true })
  })
  await page.getByTestId('finish-trip-btn').tap()
  await page.getByTestId('confirm-finish-btn').tap()
  await expect(page.getByTestId('history-trip-0')).toBeVisible()
  expect(await page.evaluate(() => 'wasAnnounced' in window)).toBe(false)
})

/**
 * Stops the page's clock, so that its timers run only as far as `clock.runFor`
 * says. Needs `clock.install()` before the page is opened.
 */
const stopClock = async (page: Page) => page.clock.pauseAt(await page.evaluate(() => Date.now() + 500))

test('nothing is asked while the page is hidden, and at once when it is back', async ({ page, request, db }) => {
  await page.clock.install()
  const tripId = await buildTrip(request, 'Baked Ziti')
  await openList(page, tripId)
  const polls = countPolls(page)
  await expect.poll(() => polls.length, SOON).toBeGreaterThan(1)
  // After the first answer, only what is newer is asked for.
  expect(polls.at(-1)).toMatch(/\?since=/)

  await stopClock(page)
  await setHidden(page, true)
  const count = polls.length
  const eggs = await item(db, 'eggs')
  await request.patch(`/api/trips/${tripId}/items/${eggs.id}`, { data: { isChecked: true } })
  await page.clock.runFor(60_000)
  expect(polls.length).toBe(count)
  await expect(checkbox(page, eggs.id)).not.toBeChecked()

  // Far less than the time between two polls passes for the page.
  await setHidden(page, false)
  await page.clock.runFor(100)
  await expect(checkbox(page, eggs.id)).toBeChecked(SOON)
})

test('without a connection the list says it may be out of date, and catches up when it is back', async ({
  page, context, request, db, expectedErrors,
}, info) => {
  expectedErrors.push(/ERR_INTERNET_DISCONNECTED/)
  await page.clock.install()
  const tripId = await buildTrip(request, WEEK)
  await openList(page, tripId)
  const eggs = await item(db, 'eggs')
  await context.setOffline(true)
  await expect(page.getByTestId('sync-problem')).toBeVisible({ timeout: 20_000 })
  await stopClock(page)
  await capture(page, info, 'offline')
  await request.patch(`/api/trips/${tripId}/items/${eggs.id}`, { data: { isChecked: true } })
  const polls = countPolls(page)
  await context.setOffline(false)
  // After two failures the next poll is due in 16 seconds. At most 2 pass for the page.
  await expect(async () => {
    await page.clock.runFor(100)
    expect(polls.length).toBeGreaterThan(0)
  }).toPass({ timeout: 10_000, intervals: [500] })
  await expect(checkbox(page, eggs.id)).toBeChecked(SOON)
  await expect(page.getByTestId('sync-problem')).toHaveCount(0)
})

test('the universal list follows the other phone, with and without a trip', async ({ page, partner, request, db }) => {
  const add = async (name: string) =>
    (await (await request.post('/api/universal-items', { data: { name } })).json()).id as string
  const [batteries, foil, tape] = [await add('AA batteries'), await add('Foil'), await add('Tape')]
  await Promise.all([page.goto('/universal'), partner.goto('/universal')])
  const entry = (phone: Page, id: string) => phone.getByTestId(`universal-item-${id}`)
  await expect(entry(page, tape)).toBeVisible()

  // Deleting leaves no newer row behind, and there is no trip that could tell.
  await partner.getByTestId(`universal-remove-${foil}`).tap()
  await expect(entry(page, foil)).toHaveCount(0, SOON)

  await page.getByTestId(`universal-edit-${batteries}`).tap()
  await page.getByTestId('universal-edit-name').fill('AAA batteries')
  await partner.getByTestId(`universal-check-${batteries}`).tap()
  await partner.getByTestId(`universal-check-${tape}`).tap()
  await expect(page.getByTestId('universal-bought-toggle')).toHaveText(/Bought \(1\)/, SOON)
  await expect(page.getByTestId('universal-edit-name')).toHaveValue('AAA batteries')
  await page.getByTestId('universal-edit-save').tap()
  await expect(page.getByTestId('universal-bought-toggle')).toHaveText(/Bought \(2\)/)
  // The new name is stored, and the other shopper's check-off is not undone.
  await expect.poll(() => db.universalItem.findUniqueOrThrow({ where: { id: batteries } }))
    .toMatchObject({ name: 'AAA batteries', boughtAt: expect.any(Date) })

  await partner.getByTestId('universal-add-name').fill('Light bulbs')
  await partner.getByTestId('universal-add-btn').tap()
  await expect(page.getByText('Light bulbs')).toBeVisible(SOON)
  await buildTrip(request, 'Baked Ziti')
  await expect(page.getByText('on this trip')).toBeVisible(SOON)
})
