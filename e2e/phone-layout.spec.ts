import type { Page } from '@playwright/test'
import { buildTrip, finishTrip, item, itemById, items } from './pages/data'
import { box, capture, expect, PHONE, scrollTo, test } from './pages/phone'
import { checkbox, expectNoSidewaysScroll, openAddPanel, openList, openRecipes, row } from './pages/screens'
import { MEAL_PLAN } from './support/seed-data'

test.use(PHONE)

const WEEK = ['White Chicken Chili', 'Sushi Crispy Rice (Salmon)', 'Thai Basil Pork', 'Baked Ziti', 'Miso Glazed Cod'].join('\n')

/** Fields whose text is so small that iOS would zoom in on them. */
const smallFields = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll('input:not([type=checkbox], [type=radio]), select, textarea')]
    .filter(field => parseFloat(getComputedStyle(field).fontSize) < 16)
    .map(field => field.outerHTML.slice(0, 120)))

/** Links and buttons in sight that are hard to hit with a thumb. */
const smallTargets = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll('main button, main a, nav a')]
    .filter(target => target.getClientRects().length > 0 && getComputedStyle(target).display !== 'inline')
    .filter(target => target.getBoundingClientRect().height < 44 || target.getBoundingClientRect().width < 44)
    .map(target => target.outerHTML.slice(0, 160)))

test('the tabs lead to the list, the universal list, the trips and everything else', async ({ page, request }, info) => {
  await page.goto('/')
  await expect(page.getByTestId('first-trip-btn')).toBeVisible()
  await expect(page.getByTestId('nav-trips')).toBeHidden()
  await page.getByTestId('bottom-nav-list').tap()
  await expect(page.getByText('No active trip')).toBeVisible()
  await expect(page.getByTestId('new-trip-btn')).toBeVisible()

  const tripId = await buildTrip(request, WEEK)
  const isCurrent = (tab: string) => expect(page.getByTestId(`bottom-nav-${tab}`)).toHaveAttribute('aria-current', 'page')
  await page.getByTestId('bottom-nav-trips').tap()
  await expect(page.getByTestId('active-trip-card')).toBeVisible()
  await isCurrent('trips')
  await expectNoSidewaysScroll(page)
  await expect(page.getByTestId('progress-text')).toContainText('bought')
  await capture(page, info, 'trips-home')

  await page.getByTestId('bottom-nav-list').tap()
  await expect(page).toHaveURL(new RegExp(`/trips/${tripId}$`))
  await expect(page.getByTestId('trip-title')).toBeVisible()
  await isCurrent('list')
  await page.goBack()
  await expect(page.getByTestId('active-trip-card')).toBeVisible()

  await page.getByTestId('bottom-nav-universal').tap()
  await expect(page.getByTestId('universal-add-name')).toBeVisible()
  await isCurrent('universal')

  await page.getByTestId('bottom-nav-more').tap()
  await expect(page.getByTestId('more-settings')).toBeVisible()
  await isCurrent('more')
  await capture(page, info, 'more')

  // The bar is at the very bottom, and the page scrolls above it.
  const nav = await box(page.getByTestId('bottom-nav'))
  const main = await box(page.locator('main'))
  expect(nav.y + nav.height).toBe(844)
  expect(main.y + main.height).toBe(nav.y)
})

test('the More page reaches every other page and signs out', async ({ page }) => {
  const targets = {
    'more-new-trip': '/trips/new', 'more-recipes': '/recipes', 'more-simple': '/simple-meals', 'more-settings': '/settings',
    'more-section-order': '/settings/section-order', 'more-planner': '/plans', 'more-components': '/meal-components',
    'more-grocery': '/grocery', 'more-dashboard': '/dashboard',
  }
  for (const [link, path] of Object.entries(targets)) {
    await page.goto('/more')
    await page.getByTestId(link).tap()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page.getByTestId('bottom-nav')).toBeVisible()
  }
  await page.goto('/more')
  await page.getByTestId('more-sign-out').tap()
  await expect(page).toHaveURL(/\/auth\/login$/)
})

test('a tap anywhere on a row checks it, a tap on its menu does not', async ({ page, request, db }, info) => {
  await openList(page, await buildTrip(request, WEEK))
  await capture(page, info, 'list-top')
  const eggs = await item(db, 'eggs')
  const isChecked = async () => (await itemById(db, eggs.id)).isChecked

  await row(page, eggs.id).scrollIntoViewIfNeeded()
  const bounds = await box(row(page, eggs.id))
  expect(bounds.height).toBeGreaterThanOrEqual(60)
  // The empty space beside the short name.
  await row(page, eggs.id).tap({ position: { x: bounds.width * 0.6, y: bounds.height / 2 } })
  await expect(checkbox(page, eggs.id)).toBeChecked()
  await expect.poll(isChecked).toBe(true)

  await page.getByTestId(`item-menu-${eggs.id}`).tap()
  const sheet = page.getByTestId('item-sheet')
  await expect(sheet).toBeVisible()
  const sheetBounds = await box(sheet)
  expect(sheetBounds).toMatchObject({ x: 0, width: 390 })
  expect(sheetBounds.y + sheetBounds.height).toBe(844)
  await capture(page, info, 'item-sheet')

  // A tap beside the sheet closes it, and does nothing to what lies below.
  await page.touchscreen.tap(195, sheetBounds.y / 2)
  await expect(sheet).toBeHidden()
  await expect(page).toHaveURL(/\/trips\/[^/]+$/)
  expect((await items(db)).filter(entry => entry.isChecked).map(entry => entry.id)).toEqual([eggs.id])

  await page.getByTestId(`item-menu-${eggs.id}`).tap()
  await page.getByTestId(`item-edit-${eggs.id}`).tap()
  await expect(sheet).toBeHidden()
  await expect(page.getByTestId('item-edit-name')).toBeFocused()
  await page.getByTestId('item-edit-qty').fill('24')
  await page.getByTestId('item-edit-save').tap()
  await expect(row(page, eggs.id)).toContainText('24')

  await page.getByTestId(`item-menu-${eggs.id}`).tap()
  await page.getByTestId(`item-move-${eggs.id}`).selectOption('COSTCO')
  await expect(sheet).toBeHidden()
  await expect.poll(async () => (await itemById(db, eggs.id)).section).toBe('COSTCO')

  await page.getByTestId(`item-menu-${eggs.id}`).tap()
  await page.getByTestId(`item-hide-${eggs.id}`).tap()
  await expect(row(page, eggs.id)).toHaveCount(0)
  await capture(page, info, 'undo-message')
  const message = await box(page.getByTestId('message'))
  expect(message.y + message.height).toBeLessThanOrEqual((await box(page.getByTestId('bottom-nav'))).y)
  for (const button of await page.getByTestId('message').getByRole('button').all()) {
    const { width, height } = await box(button)
    expect(Math.min(width, height), `${button}`).toBeGreaterThanOrEqual(44)
  }
})

test('the add panel and the section heading stay at the top without overlapping', async ({ page, request }, info) => {
  await openList(page, await buildTrip(request, WEEK))
  const bar = page.locator('[data-sticky-bar]')
  const top = (await box(page.locator('main'))).y
  // Tried again, because the heading follows the bar's height a frame later.
  const check = () => expect(async () => {
    const barBounds = await box(bar)
    expect(barBounds.y).toBe(top)
    const headings = await page.locator('[data-testid^="section-heading-"]').evaluateAll(elements =>
      elements.map(element => element.getBoundingClientRect()).map(({ y, bottom }) => ({ y, bottom })))
    // Stuck means flush with the bar; the pixel is the overlap that hides the seam.
    const stuck = headings.filter(({ y }) => Math.abs(y - (top + barBounds.height - 1)) < 1)
    expect(stuck).toHaveLength(1)
    // What shows at that height is the heading, not a row that scrolls by.
    const shown = await page.evaluate(y =>
      document.elementFromPoint(120, y)?.closest('[data-testid^="section-heading-"]') !== null, stuck[0].bottom - 6)
    expect(shown).toBe(true)
  }).toPass({ timeout: 2_000 })
  await openAddPanel(page, 'item')
  // Into the section with the most rows: near its end the next one would push its heading away.
  const produce = await page.locator('section[data-section=PRODUCE]').evaluate(section => {
    const main = section.closest('main')!
    return section.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop
  })
  await scrollTo(page, produce + 30)
  await check()
  await capture(page, info, 'list-scrolled')

  // The panel grows by the error's line, and the heading moves down with it.
  await page.getByTestId('add-item-btn').tap()
  await expect(page.getByText('Type an item name first.')).toBeVisible()
  await check()
  await capture(page, info, 'list-problem')

  await page.getByTestId('add-item-name').fill('Birthday candles')
  await page.getByTestId('add-item-btn').tap()
  await expect(page.getByText(/^Birthday candles added to/)).toBeVisible()

  // Closed, it takes no room, and the heading goes to the very top.
  await page.getByTestId('add-close-btn').tap()
  await expect(bar).toBeHidden()
  await expect.poll(() => page.locator('[data-testid^="section-heading-"]').evaluateAll((elements, y) =>
    elements.some(element => Math.abs(element.getBoundingClientRect().top + 1 - y) < 1), top)).toBe(true)
})

// iOS blurs the top of a Home Screen app unless such an edge is there. No test browser shows the blur itself.
test('the top edge is solid, and the page starts below it', async ({ page, request }, info) => {
  const edge = page.getByTestId('top-edge')
  const check = async () => {
    const bounds = await box(edge)
    expect(bounds).toMatchObject({ x: 0, y: 0, width: 390 })
    expect(bounds.height).toBeGreaterThan(10)
    await expect(edge).toHaveCSS('position', 'fixed')
    // The same color as the page, without transparency.
    const color = await page.locator('main').evaluate(main => getComputedStyle(main).backgroundColor)
    expect(color).not.toMatch(/\/|rgba|transparent/)
    await expect(edge).toHaveCSS('background-color', color)
    expect((await box(page.locator('main'))).y).toBe(bounds.height)
    expect(await edge.evaluate(element => document.elementFromPoint(195, 4) === element)).toBe(true)
  }
  await page.goto('/universal')
  await expect(page.getByRole('heading', { name: 'Universal list' })).toBeVisible()
  await check()
  await capture(page, info, 'top-edge-universal')
  await openList(page, await buildTrip(request, WEEK))
  await check()
  await scrollTo(page, 300)
  await check()
  await capture(page, info, 'top-edge-scrolled')
})

test('fields are too big for iOS to zoom, and controls big enough for a thumb', async ({ page, request, signedOutPage }, info) => {
  await signedOutPage.setViewportSize({ width: 390, height: 844 })
  await signedOutPage.goto('/auth/login')
  await expect(signedOutPage.getByLabel('Email address')).toBeVisible()
  expect(await smallFields(signedOutPage)).toEqual([])
  expect((await box(signedOutPage.getByRole('button', { name: 'Send magic link' }))).height).toBeGreaterThanOrEqual(44)
  await expect(signedOutPage.locator('meta[name=viewport]')).toHaveAttribute('content', /viewport-fit=cover/)
  await capture(signedOutPage, info, 'sign-in')

  await finishTrip(request, await buildTrip(request, 'Turkey Taco Skillet'))
  const tripId = await buildTrip(request, WEEK)
  await request.post('/api/universal-items', { data: { name: 'AA batteries', quantity: 4 } })
  const screens = { '/': 'active-trip-card', [`/trips/${tripId}`]: 'progress-text', '/universal': 'universal-open', '/more': 'more-settings' }
  for (const [path, loaded] of Object.entries(screens)) {
    await page.goto(path)
    await expect(page.getByTestId(loaded)).toBeVisible()
    expect(await smallFields(page), path).toEqual([])
    expect(await smallTargets(page), path).toEqual([])
    await expectNoSidewaysScroll(page)
    await capture(page, info, `screen${path.split('/')[1]}`)
  }
  await openList(page, tripId)
  await openRecipes(page)
  for (const kind of ['item', 'meal'] as const) {
    await openAddPanel(page, kind)
    expect(await smallFields(page), kind).toEqual([])
    expect(await smallTargets(page), kind).toEqual([])
    await expectNoSidewaysScroll(page)
    await capture(page, info, `add-${kind}`)
  }
  await page.goto('/universal')
  await page.locator('[data-testid^="universal-edit-"]').first().tap()
  await capture(page, info, 'universal-edit')
  expect(await smallFields(page)).toEqual([])

  for (const path of ['/trips/new', '/recipes', '/settings', `/plans/${MEAL_PLAN.id}`]) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    expect(await smallFields(page), path).toEqual([])
  }
})

test.describe('on a computer', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 })

  test('the sidebar is there, and nothing sticks to the top', async ({ page, request, db }, info) => {
    await openList(page, await buildTrip(request, WEEK))
    await expect(page.getByTestId('bottom-nav')).toBeHidden()
    await expect(page.getByTestId('top-edge')).toBeHidden()
    expect(await box(page.locator('main'))).toEqual({ x: 256, y: 0, width: 1024, height: 800 })
    await openAddPanel(page, 'item')
    await expect(page.locator('[data-sticky-bar]')).toHaveCSS('position', 'static')
    await expect(page.locator('[data-testid^="section-heading-"]').first()).toHaveCSS('position', 'static')
    await expect(page.getByTestId('add-item-name')).toHaveCSS('font-size', '14px')
    await expect(page.getByTestId('trip-title')).toHaveCSS('font-size', '24px')

    const eggs = await item(db, 'eggs')
    await page.getByTestId(`item-hide-${eggs.id}`).scrollIntoViewIfNeeded()
    await capture(page, info, 'desktop-list')
    await scrollTo(page, 0)
    await capture(page, info, 'desktop-list-top')

    await page.getByTestId(`item-hide-${eggs.id}`).click()
    const undo = page.getByTestId('message-undo')
    expect((await box(undo)).height).toBe(36)
    await expect(undo).not.toHaveCSS('border-top-left-radius', '0px')
    for (const path of ['', 'universal', 'more', 'settings/section-order']) {
      await page.goto(`/${path}`)
      await page.waitForLoadState('networkidle')
      await capture(page, info, `desktop-${path.replace('/', '-') || 'home'}`)
    }
  })
})
