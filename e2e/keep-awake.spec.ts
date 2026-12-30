import type { Page } from '@playwright/test'
import { buildTrip } from './pages/data'
import { box, capture, expect, PHONE, test } from './pages/phone'
import { expectNoSidewaysScroll, openList } from './pages/screens'
import { fakeWakeLock, withoutWakeLock } from './pages/wake-lock'

test.use(PHONE)

const MEAL = 'Miso Glazed Cod'
const toggle = (page: Page) => page.getByTestId('keep-awake-switch')

test('the screen stays on while the list is open, also after a reload', async ({ page, request }, info) => {
  const phone = await fakeWakeLock(page)
  const tripId = await buildTrip(request, MEAL)
  await openList(page, tripId)
  await expect(toggle(page)).toHaveText('Keep screen on')
  await expect(toggle(page)).not.toBeChecked()
  expect(await phone.requests()).toBe(0)

  await toggle(page).tap()
  await expect(toggle(page)).toHaveText('Screen stays on')
  await expect(toggle(page)).toBeChecked()
  expect(await phone.held()).toBe(1)
  await capture(page, info, 'keep-awake-on')

  await page.reload()
  await expect(toggle(page)).toHaveText('Screen stays on')

  // Another screen of the app lets it go. The choice stays.
  await page.getByTestId('bottom-nav').getByRole('link', { name: 'Universal' }).tap()
  await expect(page).toHaveURL(/universal/)
  await expect.poll(phone.held).toBe(0)
  await openList(page, tripId)
  await expect(toggle(page)).toHaveText('Screen stays on')

  await toggle(page).tap()
  await expect(toggle(page)).toHaveText('Keep screen on')
  expect(await phone.held()).toBe(0)
  await page.reload()
  await expect(toggle(page)).toHaveText('Keep screen on')
  expect(await phone.requests()).toBe(0)
})

test('back from another app it is asked for again, and a refusal shows', async ({ page, request }, info) => {
  const phone = await fakeWakeLock(page)
  await openList(page, await buildTrip(request, MEAL))
  await toggle(page).tap()
  await expect(toggle(page)).toHaveText('Screen stays on')

  await phone.show(false)
  await expect(toggle(page)).toHaveText('Tap to keep on')
  await phone.show(true)
  await expect(toggle(page)).toHaveText('Screen stays on')
  expect(await phone.held()).toBe(1)

  await phone.refuse(true)
  await phone.show(false)
  await phone.show(true)
  await expect(toggle(page)).toHaveText('Tap to keep on')
  await capture(page, info, 'keep-awake-waiting')
  // Any touch will do, also one beside the switch.
  await phone.refuse(false)
  await page.getByTestId('progress-text').tap()
  await expect(toggle(page)).toHaveText('Screen stays on')
  expect(await phone.held()).toBe(1)
})

test('a tap on the switch that waits tries again, and switches off when refused', async ({ page, request }) => {
  const phone = await fakeWakeLock(page)
  await openList(page, await buildTrip(request, MEAL))
  await toggle(page).tap()
  await expect(toggle(page)).toHaveText('Screen stays on')

  await phone.takeBack()
  await expect(toggle(page)).toHaveText('Tap to keep on')
  await toggle(page).tap()
  await expect(toggle(page)).toHaveText('Screen stays on')

  await phone.refuse(true)
  await phone.takeBack()
  await expect(toggle(page)).toHaveText('Tap to keep on')
  await toggle(page).tap()
  await expect(page.getByTestId('message')).toContainText("Your phone doesn't allow this right now.")
  await expect(toggle(page)).toHaveText('Keep screen on')
  await expect(toggle(page)).not.toBeChecked()
})

test('finishing the trip lets the screen go', async ({ page, request }) => {
  const phone = await fakeWakeLock(page)
  await openList(page, await buildTrip(request, MEAL))
  await toggle(page).tap()
  await expect.poll(phone.held).toBe(1)
  await page.getByTestId('finish-trip-btn').tap()
  await page.getByTestId('confirm-finish-btn').tap()
  await expect(page).toHaveURL(/\/$/)
  await expect.poll(phone.held).toBe(0)
})

test('a browser that cannot do it says so', async ({ page, request }, info) => {
  await withoutWakeLock(page)
  await openList(page, await buildTrip(request, MEAL))
  await expect(toggle(page)).toHaveText("Can't keep screen on")
  await toggle(page).tap()
  await expect(page.getByTestId('message')).toContainText('An iPhone needs iOS 16.4')
  await expect(toggle(page)).not.toBeChecked()
  await capture(page, info, 'keep-awake-unsupported')
})

test.describe('on a narrow phone', () => {
  test.use({ viewport: { width: 320, height: 568 } })

  test('the switch fits', async ({ page, request }, info) => {
    await withoutWakeLock(page)
    await openList(page, await buildTrip(request, MEAL))
    expect((await box(toggle(page))).height).toBeGreaterThanOrEqual(44)
    await expectNoSidewaysScroll(page)
    await capture(page, info, 'keep-awake-320')
  })
})

test.describe('on a computer', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 })

  test('there is no switch', async ({ page, request }) => {
    await openList(page, await buildTrip(request, MEAL))
    await expect(page.getByTestId('hide-checked-btn')).toBeVisible()
    await expect(toggle(page)).toHaveCount(0)
  })
})
