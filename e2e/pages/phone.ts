/** What the specs for phones share. */
import type { Locator, Page, TestInfo } from '@playwright/test'
import { BASE_URL } from '../support/env'
import { signedIn } from '../support/session'
import { expect, test as base } from './test'

export { expect }

/**
 * An iPhone's size, with touch and the behavior of a mobile browser. Every spec
 * says `test.use(PHONE)` itself: said here, it would count for the first one only.
 */
export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }

/** `page` and `partner` are the phones of two shoppers with a session each. */
export const test = base.extend<{ partner: Page }>({
  partner: async ({ browser }, provide) => {
    const context = await browser.newContext({
      ...PHONE, baseURL: BASE_URL, storageState: await signedIn('second-shopper@example.test'),
    })
    await provide(await context.newPage())
    await context.close()
  },
})

/** Put a screenshot into the test report. */
export async function capture(page: Page, info: TestInfo, name: string): Promise<void> {
  const path = info.outputPath(`${name}.png`)
  await page.screenshot({ path, animations: 'disabled' })
  await info.attach(name, { path, contentType: 'image/png' })
}

export async function box(locator: Locator) {
  const bounds = await locator.boundingBox()
  expect(bounds, `${locator} is on the page`).not.toBeNull()
  return bounds!
}

interface Point { x: number; y: number }

/** A finger, as the browser itself sees it: `touch-action` and scrolling apply. */
export async function finger(page: Page) {
  const client = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', point?: Point) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] })
  return {
    down: (point: Point) => send('touchStart', point),
    async move(from: Point, to: Point) {
      for (let step = 1; step <= 10; step++) {
        await send('touchMove', { x: from.x + ((to.x - from.x) * step) / 10, y: from.y + ((to.y - from.y) * step) / 10 })
      }
    },
    up: () => send('touchEnd'),
    cancel: () => send('touchCancel'),
  }
}

/** Scroll the page the way the app does: its content scrolls inside `<main>`. */
export const scrollTo = (page: Page, top: number) =>
  page.locator('main').evaluate((main, y) => main.scrollTo(0, y), top)
export const scrollTop = (page: Page) => page.locator('main').evaluate(main => main.scrollTop)
