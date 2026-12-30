/** Shopping without a connection. Needs the production build: `next dev` has no service worker. */
import type { BrowserContext, Page } from '@playwright/test'
import { buildTrip, finishTrip, item, itemById, items, listInOrder } from './pages/data'
import { capture, expect, PHONE, test } from './pages/phone'
import { addItem, checkbox, openAddPanel, openList, openRecipes, row } from './pages/screens'
import { signedIn } from './support/session'

test.use({ ...PHONE, serviceWorkers: 'allow' })

const MEALS = 'White Chicken Chili\nBaked Ziti'
const CACHE = 'meal-planner-list-1'
const SOON = { timeout: 15_000 }
/**
 * What the browser logs without a connection, what Next.js logs when it then opens the page
 * itself, and the refusal of a change that was sent too late.
 */
const NO_CONNECTION = [/ERR_INTERNET_DISCONNECTED/, /Failed to fetch RSC payload/, /ERR_FAILED/, /503 \(/, /\/items.* 409/]

const notice = (page: Page) => page.getByTestId('sync-problem')

/** Until the worker has everything it needs to open the list by itself. */
const waitUntilKept = (page: Page, tripId: string) =>
  expect.poll(() => page.evaluate(async ([name, path]) =>
    Boolean(navigator.serviceWorker.controller && (await (await caches.open(name)).match(path))), [CACHE, `/trips/${tripId}`]), SOON)
    .toBe(true)

async function openAndKeep(page: Page, tripId: string) {
  await openList(page, tripId)
  await waitUntilKept(page, tripId)
}

async function goOffline(page: Page, context: BrowserContext) {
  await context.setOffline(true)
  await expect(notice(page)).toContainText('Offline.', SOON)
}

/** How many changes and trips this browser has saved, whoever they belong to. */
const countSaved = (page: Page) => page.evaluate(() => new Promise<number[]>((resolve, reject) => {
  const opening = indexedDB.open('meal-planner', 1)
  opening.onerror = () => reject(opening.error)
  opening.onsuccess = () => {
    const stores = opening.result.transaction(['changes', 'trip'])
    const changes = stores.objectStore('changes').count()
    const trips = stores.objectStore('trip').count()
    stores.oncomplete = () => {
      opening.result.close()
      resolve([changes.result, trips.result])
    }
  }
}))

test('changes made offline survive a reload and a closed page, and are sent once', async ({
  page, context, request, db, expectedErrors,
}, info) => {
  test.setTimeout(90_000)
  expectedErrors.push(...NO_CONNECTION)
  const tripId = await buildTrip(request, MEALS)
  await openAndKeep(page, tripId)
  const [eggs, milk] = [await item(db, 'eggs'), await item(db, 'milk')]
  await goOffline(page, context)

  await checkbox(page, eggs.id).tap()
  await expect(checkbox(page, eggs.id)).toBeChecked()
  await addItem(page, 'Birthday candles', '2 packs')
  await expect(page.getByText('Birthday candles', { exact: true })).toBeVisible()
  await page.getByTestId(`item-menu-${milk.id}`).tap()
  await page.getByTestId(`item-edit-${milk.id}`).tap()
  await page.getByTestId('item-edit-qty').fill('3 cartons')
  await page.getByTestId('item-edit-save').tap()
  await expect(notice(page)).toHaveText('Offline. 3 changes saved on this phone.')
  await capture(page, info, 'offline-changes')

  await page.reload()
  await expect(page.getByTestId('trip-title')).toBeVisible(SOON)
  await expect(checkbox(page, eggs.id)).toBeChecked()
  await expect(row(page, milk.id)).toContainText('3 cartons')
  await expect(notice(page)).toHaveText('Offline. 3 changes saved on this phone.', SOON)

  // As when the phone has closed the browser in the meantime. The tab "List" leads there too.
  await page.close()
  const reopened = await context.newPage()
  await reopened.goto('/trips/active')
  await expect(reopened).toHaveURL(new RegExp(`/trips/${tripId}$`), SOON)
  await expect(checkbox(reopened, eggs.id)).toBeChecked()
  const candles = reopened.locator('[data-testid^="item-c"]').filter({ hasText: 'Birthday candles' }).getByRole('checkbox')
  await candles.tap()
  await expect(notice(reopened)).toHaveText('Offline. 4 changes saved on this phone.', SOON)
  expect((await itemById(db, eggs.id)).isChecked).toBe(false)

  await context.setOffline(false)
  await expect(reopened.getByTestId('sync-done')).toHaveText('Back online. 4 changes sent.', SOON)
  await capture(reopened, info, 'back-online')
  await expect(reopened.getByTestId('sync-done')).toHaveCount(0, SOON)
  await expect(notice(reopened)).toHaveCount(0)
  expect((await itemById(db, eggs.id)).isChecked).toBe(true)
  expect(await itemById(db, milk.id)).toMatchObject({ quantity: 3 })
  expect((await items(db)).filter(({ name }) => name === 'Birthday candles')).toMatchObject([{ isChecked: true, quantity: 2 }])
  expect(await countSaved(reopened)).toEqual([0, 1])
})

test('everything on the list works offline, and what does not says so', async ({ page, context, request, db, expectedErrors }, info) => {
  expectedErrors.push(...NO_CONNECTION)
  const tripId = await buildTrip(request, MEALS)
  await openAndKeep(page, tripId)
  const [eggs, milk] = [await item(db, 'eggs'), await item(db, 'milk')]
  await goOffline(page, context)
  await expect(notice(page)).toHaveText('Offline. You can still change the items on this list.')

  await page.getByTestId(`item-menu-${eggs.id}`).tap()
  await page.getByTestId(`item-hide-${eggs.id}`).tap()
  await expect(row(page, eggs.id)).toHaveCount(0)
  await page.getByTestId('message-undo').tap()
  await expect(row(page, eggs.id)).toBeVisible()
  await page.getByTestId(`item-menu-${milk.id}`).tap()
  await page.getByTestId(`item-move-${milk.id}`).selectOption('FROZEN')
  await expect(notice(page)).toHaveText('Offline. 3 changes saved on this phone.')

  const message = page.getByTestId('message')
  await openAddPanel(page, 'meal')
  await page.getByTestId('add-meal-input').fill('Tacos: ground beef, salsa')
  await page.getByTestId('add-meal-btn').tap()
  await expect(message).toContainText('Adding a meal needs a connection.')
  await expect(page.getByTestId('add-meal-input')).toHaveValue('Tacos: ground beef, salsa')
  await capture(page, info, 'needs-connection')
  await openRecipes(page)
  await page.getByTestId('chip-remove-0').tap()
  await expect(message).toContainText('Removing a meal needs a connection.')
  await page.getByTestId('finish-trip-btn').tap()
  await expect(message).toContainText('Finishing a trip needs a connection.')
  await expect(page.getByTestId('confirm-finish-btn')).toHaveCount(0)

  await context.setOffline(false)
  await expect(page.getByTestId('sync-done')).toHaveText('Back online. 3 changes sent.', SOON)
  expect((await itemById(db, eggs.id)).isHidden).toBe(false)
  expect((await itemById(db, milk.id)).section).toBe('FROZEN')
})

test('the other shopper\'s changes arrive after reconnecting, and the later check-off counts', async ({
  page, partner, context, request, db, expectedErrors,
}) => {
  test.setTimeout(60_000)
  expectedErrors.push(...NO_CONNECTION)
  const tripId = await buildTrip(request, MEALS)
  await Promise.all([openAndKeep(page, tripId), openList(partner, tripId)])
  const [eggs, milk] = [await item(db, 'eggs'), await item(db, 'milk')]
  const [third] = (await listInOrder(db)).filter(({ id }) => id !== eggs.id && id !== milk.id)
  await goOffline(page, context)

  // Eggs: here first, there last. Milk: the other way round.
  await checkbox(page, eggs.id).tap()
  await checkbox(partner, milk.id).tap()
  await expect.poll(async () => (await itemById(db, milk.id)).isChecked).toBe(true)
  await page.waitForTimeout(500)
  await checkbox(partner, eggs.id).tap()
  await expect.poll(async () => (await itemById(db, eggs.id)).isChecked).toBe(true)
  await checkbox(partner, eggs.id).tap()
  await expect.poll(async () => (await itemById(db, eggs.id)).isChecked).toBe(false)
  await checkbox(page, milk.id).tap()
  await checkbox(page, milk.id).tap()
  await checkbox(partner, third.id).tap()

  await context.setOffline(false)
  await expect(page.getByTestId('sync-done')).toBeVisible(SOON)
  await expect(checkbox(page, third.id)).toBeChecked(SOON)
  await expect(checkbox(page, eggs.id)).not.toBeChecked()
  await expect(checkbox(page, milk.id)).not.toBeChecked()
  await expect(checkbox(partner, milk.id)).not.toBeChecked(SOON)
  expect(await itemById(db, eggs.id)).toMatchObject({ isChecked: false })
  expect(await itemById(db, milk.id)).toMatchObject({ isChecked: false })
})

test('a server that answers 503 holds changes up without losing them', async ({ page, request, db, expectedErrors }) => {
  expectedErrors.push(/503/)
  const tripId = await buildTrip(request, MEALS)
  await openAndKeep(page, tripId)
  const eggs = await item(db, 'eggs')
  await page.route('**/api/**', route => route.fulfill({ status: 503, body: '<html>Unavailable</html>' }))
  await checkbox(page, eggs.id).tap()
  await expect(notice(page)).toHaveText('The server has a problem. 1 change saved on this phone.', SOON)
  await expect(checkbox(page, eggs.id)).toBeChecked()

  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await expect(page.getByTestId('sync-done')).toHaveText('Back online. 1 change sent.', { timeout: 40_000 })
  expect((await itemById(db, eggs.id)).isChecked).toBe(true)
})

test('taps are not held up by a connection that never answers', async ({ page, request, db }) => {
  test.setTimeout(60_000)
  const tripId = await buildTrip(request, MEALS)
  await openAndKeep(page, tripId)
  const entries = [await item(db, 'eggs'), await item(db, 'milk')]
  await page.route('**/api/**', () => {})
  for (const { id } of entries) {
    await checkbox(page, id).tap()
    await expect(checkbox(page, id)).toBeChecked({ timeout: 1_000 })
  }
  await expect(notice(page)).toHaveText('Offline. 2 changes saved on this phone.', { timeout: 20_000 })
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await expect(page.getByTestId('sync-done')).toHaveText('Back online. 2 changes sent.', { timeout: 40_000 })
  for (const { id } of entries) expect((await itemById(db, id)).isChecked).toBe(true)
})

test('changes to a trip finished meanwhile are listed with the reason, and can be sent once it is reopened', async ({
  page, context, request, db, expectedErrors,
}, info) => {
  expectedErrors.push(...NO_CONNECTION)
  const tripId = await buildTrip(request, MEALS)
  await openAndKeep(page, tripId)
  const eggs = await item(db, 'eggs')
  await goOffline(page, context)
  await checkbox(page, eggs.id).tap()
  await addItem(page, 'Foil')
  await expect(notice(page)).toContainText('2 changes saved')
  await finishTrip(request, tripId)

  await context.setOffline(false)
  const refused = page.getByTestId('refused-changes')
  await expect(refused).toContainText('2 changes could not be saved', SOON)
  await expect(refused.getByRole('listitem')).toHaveText([
    /^eggs, checked off\. The trip was finished on another device\.$/i, 'Foil, added. The trip was finished on another device.',
  ])
  await expect(page.getByTestId('ended-elsewhere')).toBeVisible(SOON)
  await expect(notice(page)).toHaveCount(0, { timeout: 5_000 })
  await capture(page, info, 'refused')
  await page.reload()
  await expect(refused).toBeVisible()

  await page.getByTestId('reopen-trip-btn').tap()
  await expect(page.getByTestId('add-open-btn')).toBeVisible(SOON)
  await page.getByTestId('refused-retry').tap()
  await expect(refused).toHaveCount(0, SOON)
  await expect(checkbox(page, eggs.id)).toBeChecked()
  await expect(page.getByText('Foil', { exact: true })).toBeVisible()
  await expect.poll(async () => (await items(db, tripId)).filter(({ name }) => name === 'Foil').length).toBe(1)
  expect((await itemById(db, eggs.id)).isChecked).toBe(true)
})

test('changes wait for signing in again, and only for the same person', async ({ page, context, request, db, expectedErrors }, info) => {
  expectedErrors.push(...NO_CONNECTION, / 401/)
  const tripId = await buildTrip(request, MEALS)
  await openAndKeep(page, tripId)
  const eggs = await item(db, 'eggs')
  await goOffline(page, context)
  await checkbox(page, eggs.id).tap()
  await context.clearCookies()
  await context.setOffline(false)
  await expect(notice(page)).toHaveText('You are signed out. 1 change saved on this phone. Sign in', SOON)
  await capture(page, info, 'signed-out')
  await notice(page).getByRole('link').tap()
  await expect(page).toHaveURL(/\/auth\/login/)

  await context.addCookies((await signedIn('second-shopper@example.test')).cookies)
  await openList(page, tripId)
  await expect(checkbox(page, eggs.id)).not.toBeChecked()
  await page.waitForTimeout(3_000)
  expect((await itemById(db, eggs.id)).isChecked).toBe(false)

  await context.clearCookies()
  await context.addCookies((await signedIn()).cookies)
  await openList(page, tripId)
  await expect(checkbox(page, eggs.id)).toBeChecked(SOON)
  await expect.poll(async () => (await itemById(db, eggs.id)).isChecked, SOON).toBe(true)
})

test('signing out asks before changes are lost, and clears the device', async ({ page, context, request, db, expectedErrors }, info) => {
  expectedErrors.push(...NO_CONNECTION, /503/)
  const tripId = await buildTrip(request, MEALS)
  await openAndKeep(page, tripId)
  const eggs = await item(db, 'eggs')
  // Without the server the session can't be ended.
  await page.goto('/more')
  await context.setOffline(true)
  await page.getByTestId('more-sign-out').tap()
  await expect(page.getByRole('dialog')).toContainText('You are still signed in')
  await page.getByRole('button', { name: 'Cancel' }).tap()
  await context.setOffline(false)

  // Only changes can't be saved.
  await openList(page, tripId)
  await page.route('**/api/trips/*/items/*', route => route.fulfill({ status: 503, json: { error: 'Test failure' } }))
  await checkbox(page, eggs.id).tap()
  await expect(notice(page)).toContainText('1 change saved', SOON)
  await page.goto('/more')
  await page.getByTestId('more-sign-out').tap()
  await expect(page.getByRole('dialog')).toContainText('Sign out and lose 1 change?', SOON)
  await capture(page, info, 'sign-out')
  await page.getByTestId('cancel-sign-out-btn').tap()
  expect(await countSaved(page)).toEqual([1, 1])

  await page.getByTestId('more-sign-out').tap()
  await page.getByTestId('confirm-sign-out-btn').tap(SOON)
  await expect(page).toHaveURL(/\/auth\/login/, SOON)
  expect(await countSaved(page)).toEqual([0, 0])
  expect(await page.evaluate(async () => {
    const kept = await Promise.all((await caches.keys()).map(async name => (await caches.open(name)).keys()))
    return kept.flat().length
  })).toBe(0)

  // The list doesn't open any more, with or without a connection.
  await page.goto(`/trips/${tripId}`)
  await expect(page).toHaveURL(/\/auth\/login/)
  await context.setOffline(true)
  await page.goto(`/trips/${tripId}`)
  await expect(page.getByText('This page needs a connection.')).toBeVisible()
  await expect(page.getByTestId('trip-title')).toHaveCount(0)
})

test('two tabs send every change once and in order', async ({ page, context, request, db, expectedErrors }) => {
  expectedErrors.push(...NO_CONNECTION)
  const tripId = await buildTrip(request, MEALS)
  await openAndKeep(page, tripId)
  const other = await context.newPage()
  await openList(other, tripId)
  const eggs = await item(db, 'eggs')
  await goOffline(page, context)
  const sent: string[] = []
  context.on('requestfinished', async sending => {
    if (sending.method() === 'PATCH' && sending.url().includes('/items/')) sent.push(sending.postDataJSON().isChecked)
  })

  await checkbox(page, eggs.id).tap()
  await expect(checkbox(other, eggs.id)).toBeChecked()
  await checkbox(other, eggs.id).tap()
  await expect(checkbox(page, eggs.id)).not.toBeChecked()
  await checkbox(page, eggs.id).tap()
  await expect(notice(other)).toHaveText('Offline. 3 changes saved on this phone.', SOON)

  await context.setOffline(false)
  await expect(notice(page)).toHaveCount(0, SOON)
  await expect(notice(other)).toHaveCount(0, SOON)
  await expect.poll(() => sent).toEqual([true, false, true])
  expect((await itemById(db, eggs.id)).isChecked).toBe(true)
})

test('with a connection pages always come from the server; without one, other pages lead to the list', async ({
  page, context, request, expectedErrors,
}, info) => {
  expectedErrors.push(...NO_CONNECTION)
  const tripId = await buildTrip(request, MEALS)
  await openAndKeep(page, tripId)
  // Stands for the page of an earlier version of the app.
  await page.evaluate(async ([name, path]) => (await caches.open(name)).put(path, new Response(
    '<!DOCTYPE html><title>Old</title><p>Earlier version</p>', { headers: { 'Content-Type': 'text/html' } }
  )), [CACHE, `/trips/${tripId}`])
  await openList(page, tripId)
  await expect(page.getByText('Earlier version')).toHaveCount(0)
  // It is replaced, too.
  await expect.poll(() => page.evaluate(async ([name, path]) =>
    (await (await (await caches.open(name)).match(path))!.text()).includes('Earlier version'), [CACHE, `/trips/${tripId}`]), SOON)
    .toBe(false)

  await context.setOffline(true)
  await page.goto('/universal')
  await expect(page.getByText('This page needs a connection.')).toBeVisible()
  await capture(page, info, 'offline-page')
  await page.getByRole('link', { name: 'Open the shopping list' }).tap()
  await expect(page.getByTestId('trip-title')).toBeVisible(SOON)

  // From page to page inside the app, which Next.js does without loading a page.
  await page.getByTestId('bottom-nav-universal').tap()
  await expect(page.getByText('This page needs a connection.')).toBeVisible(SOON)
  await page.goBack()
  await expect(page.getByTestId('trip-title')).toBeVisible(SOON)
})

test('a slow connection opens the kept list, and a newer version takes its place when it arrives', async ({
  page, context, request, db,
}) => {
  test.setTimeout(60_000)
  const tripId = await buildTrip(request, MEALS)
  await openAndKeep(page, tripId)
  const isOldKept = () => page.evaluate(async ([name, path]) =>
    (await (await (await caches.open(name)).match(path))!.text()).includes('of-an-earlier-version'), [CACHE, `/trips/${tripId}`])
  // The page as an earlier version of the app would have made it: with other scripts.
  await page.evaluate(async ([name, path]) => {
    const cache = await caches.open(name)
    const html = await (await cache.match(path))!.text()
    await cache.put(path, new Response(html.replace('</body>', '<!-- static/chunks/of-an-earlier-version.js --></body>'), {
      headers: { 'Content-Type': 'text/html' },
    }))
  }, [CACHE, `/trips/${tripId}`])

  expect(await isOldKept()).toBe(true)

  let isSlow = true
  await context.route(`**/trips/${tripId}`, async route => {
    if (isSlow && !route.request().url().includes('/api/')) {
      isSlow = false
      await new Promise(resolve => setTimeout(resolve, 8_000))
    }
    await route.continue()
  })
  let loads = 0
  page.on('load', () => { loads++ })
  await page.goto(`/trips/${tripId}`)
  // Opened before the server has answered.
  await expect(page.getByTestId('trip-title')).toBeVisible()
  expect(loads).toBe(1)

  await expect.poll(() => loads, SOON).toBe(2)
  await expect(page.getByTestId('trip-title')).toBeVisible(SOON)
  expect(await isOldKept()).toBe(false)
  const eggs = await item(db, 'eggs')
  await checkbox(page, eggs.id).tap()
  await expect.poll(async () => (await itemById(db, eggs.id)).isChecked).toBe(true)
})

test.describe('on a wide screen', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 })

  test('the notice speaks of a device, and signing out in the sidebar asks as well', async ({
    page, context, request, db, expectedErrors,
  }, info) => {
    expectedErrors.push(...NO_CONNECTION)
    const tripId = await buildTrip(request, MEALS)
    await openAndKeep(page, tripId)
    await goOffline(page, context)
    await checkbox(page, (await item(db, 'eggs')).id).click()
    await expect(notice(page)).toHaveText('Offline. 1 change saved on this device.')
    await capture(page, info, 'wide-offline')
    await page.getByRole('button', { name: 'Sign Out' }).click()
    await expect(page.getByRole('dialog')).toContainText('Sign out and lose 1 change?', SOON)
    await capture(page, info, 'wide-sign-out')
    await page.getByTestId('cancel-sign-out-btn').click()

    await finishTrip(request, tripId)
    await context.setOffline(false)
    await expect(page.getByTestId('refused-changes')).toContainText('1 change could not be saved', SOON)
    await expect(notice(page)).toHaveCount(0, SOON)
    await capture(page, info, 'wide-refused')
    await page.getByTestId('refused-dismiss').click()
    await expect(page.getByTestId('refused-changes')).toHaveCount(0)
    expect(await countSaved(page)).toEqual([0, 0])
  })
})

test('the worker can be taken off again',async ({ page, request }) => {
  const tripId = await buildTrip(request, MEALS)
  await openAndKeep(page, tripId)
  // What `/sw.js` answers while OFFLINE_WORKER is "off".
  await page.evaluate(() => navigator.serviceWorker.register('/sw-off.js', { scope: '/' }))
  await expect.poll(() => page.evaluate(async () => {
    const names = (await caches.keys()).filter(name => name.startsWith('meal-planner-'))
    return names.length + (await navigator.serviceWorker.getRegistrations()).length
  }), SOON).toBe(0)
  await expect(page.getByTestId('trip-title')).toBeVisible()
})

test('the app works where service workers are refused', async ({ page, request, db }) => {
  await page.addInitScript(() => {
    navigator.serviceWorker.register = () => Promise.reject(new Error('Refused'))
  })
  await openList(page, await buildTrip(request, MEALS))
  const eggs = await item(db, 'eggs')
  await checkbox(page, eggs.id).tap()
  await expect.poll(async () => (await itemById(db, eggs.id)).isChecked).toBe(true)
})
