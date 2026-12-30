import type { Page } from '@playwright/test'
import { buildTrip, item, itemById } from './pages/data'
import { checkbox, expectNoSidewaysScroll, openList } from './pages/screens'
import { codeField, enterCode, openLink, readEmail, requestEmail } from './pages/sign-in'
import { expect, test } from './pages/test'
import { CODE_DIGITS } from '@/lib/sign-in/rules'
import { BASE_URL, SECOND_SHOPPER, SHOPPER } from './support/env'
import { USER_ID } from './support/seed-data'
import { signedIn } from './support/session'

/** As in src/lib/sign-in/limits.ts, which can't be imported here because it opens the database. */
const MAX_ATTEMPTS_PER_CODE = 25

const REFUSED = 'That code is wrong or no longer valid'
/** The browser logs every refused answer as an error. */
const REFUSED_REQUEST = /\/api\/auth\/verify.* 401 /

/** A code that differs from the right one. */
const wrong = (code: string, step = 1) => String((Number(code) + step) % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, '0')

/** Send a code that has to be refused, without the page. */
async function tryCode(page: Page, code: string): Promise<void> {
  const response = await page.request.post('/api/auth/verify-code', { data: { email: SHOPPER, code } })
  expect(response.status()).toBe(401)
}

/** Each refusal is awaited by its request, because the message stays the same. */
async function enterWrongCode(page: Page, code: string): Promise<void> {
  const answer = page.waitForResponse('**/api/auth/verify-code')
  await enterCode(page, code)
  expect((await answer).status()).toBe(401)
  await expect(page.getByRole('alert').filter({ hasText: REFUSED })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled()
}

test('the link signs in once, leads to the page asked for, and turns off the code', async ({ signedOutPage: page, mail, expectedErrors }) => {
  expectedErrors.push(REFUSED_REQUEST)
  const { link, code } = await requestEmail(page, mail, SHOPPER, '/universal')
  await openLink(page, link)
  await expect(page).toHaveURL(/\/universal$/)
  await expect(page.getByRole('heading', { name: 'Universal list' })).toBeVisible()

  await page.context().clearCookies()
  await openLink(page, link)
  await expect(page.getByText('already used')).toBeVisible()
  const byCode = await page.request.post('/api/auth/verify-code', { data: { email: SHOPPER, code } })
  expect(byCode.status()).toBe(401)
})

test('a mail scanner that opens the link does not use it up', async ({ signedOutPage: page, browser, mail, db }) => {
  const { link } = await requestEmail(page, mail, SHOPPER)

  // A browser of its own that runs the page's scripts but presses nothing.
  const scanner = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  const scannerPage = await scanner.newPage()
  const calls: string[] = []
  scannerPage.on('request', request => {
    if (request.url().includes('/api/')) calls.push(request.url())
  })
  await scannerPage.goto(link)
  await expect(scannerPage.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  await scannerPage.waitForLoadState('networkidle')
  expect(calls).toEqual([])
  expect(await scanner.cookies()).toEqual([])
  expect(await db.signInChallenge.count({ where: { usedAt: null } })).toBe(1)
  await scanner.close()

  await openLink(page, link)
  await expect(page).toHaveURL(/\/$/)
  expect(await db.signInChallenge.count({ where: { usedAt: null } })).toBe(0)
})

test('the code signs in after a wrong one, and turns off the link', async ({ signedOutPage: page, mail, db, expectedErrors }) => {
  expectedErrors.push(REFUSED_REQUEST)
  const { link, code } = await requestEmail(page, mail, SHOPPER, '/universal')
  await expect(codeField(page)).toHaveAttribute('autocomplete', 'one-time-code')
  await expect(codeField(page)).toHaveAttribute('inputmode', 'numeric')

  await enterWrongCode(page, wrong(code))
  // As it may be pasted.
  await enterCode(page, `${code.slice(0, 4)} ${code.slice(4)}`)
  await expect(page).toHaveURL(/\/universal$/)
  await expect(page.getByRole('heading', { name: 'Universal list' })).toBeVisible()
  expect(await db.user.findUnique({ where: { email: SHOPPER } })).toMatchObject({ householdId: 'default-household' })

  await page.context().clearCookies()
  await openLink(page, link)
  await expect(page.getByText('already used')).toBeVisible()
})

test('an expired code is refused, and a new one works', async ({ signedOutPage: page, mail, db, expectedErrors }) => {
  expectedErrors.push(REFUSED_REQUEST)
  const { code } = await requestEmail(page, mail, SHOPPER)
  await db.signInChallenge.updateMany({ data: { codeExpiresAt: new Date(Date.now() - 1_000) } })
  await enterWrongCode(page, code)

  const before = (await mail.to(SHOPPER)).length
  await page.getByRole('button', { name: 'Send a new code' }).click()
  await expect(page.getByRole('status')).toContainText('A new code is on its way')
  await enterCode(page, (await readEmail(mail, SHOPPER, before)).code)
  await expect(page).toHaveURL(/\/$/)
})

test('after too many wrong codes the right one is refused, and the link still works', async ({ signedOutPage: page, mail, expectedErrors }) => {
  expectedErrors.push(REFUSED_REQUEST)
  const { link, code } = await requestEmail(page, mail, SHOPPER)
  for (let step = 2; step <= MAX_ATTEMPTS_PER_CODE; step++) await tryCode(page, wrong(code, step))
  await enterWrongCode(page, wrong(code))
  await enterWrongCode(page, code)
  await openLink(page, link)
  await expect(page).toHaveURL(/\/$/)
})

test('someone on another IP cannot lock the owner out', async ({ signedOutPage: page, mail, browser }) => {
  await page.setExtraHTTPHeaders({ 'x-real-ip': '203.0.113.1' })
  const { code } = await requestEmail(page, mail, SHOPPER)

  const attacker = await browser.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { 'x-real-ip': '203.0.113.2' } })
  let [emails, tries] = [0, 0]
  for (let i = 0; i < 30; i++) {
    const email = await attacker.request.post('/api/auth/request-link', { data: { email: SHOPPER } })
    if (email.status() === 200) emails++
    const attempt = await attacker.request.post('/api/auth/verify-code', { data: { email: SHOPPER, code: wrong(code) } })
    if (attempt.status() === 401) tries++
  }
  await attacker.close()
  // Twice as many when a new hour begins during the test.
  expect([5, 10]).toContain(emails)
  expect([10, 20]).toContain(tries)

  await enterCode(page, code)
  await expect(page).toHaveURL(/\/$/)
})

test('after too many requests for an email, a code that already arrived can still be typed', async ({ signedOutPage: page, mail, db, expectedErrors }) => {
  expectedErrors.push(/\/api\/auth\/request-link.* 429 /)
  const { code } = await requestEmail(page, mail, SHOPPER)
  await page.getByRole('button', { name: 'Use another email' }).click()
  await db.signInLimit.updateMany({ data: { count: 1_000 } })

  await page.getByLabel('Email address').fill(SHOPPER)
  await page.getByRole('button', { name: 'Email me a link and code' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Too many sign-in emails' })).toBeVisible()
  await expect(page.getByText(`If an email to ${SHOPPER} has already arrived`)).toBeVisible()
  await enterCode(page, code)
  await expect(page).toHaveURL(/\/$/)
})

test('a session ends when its address is not on the allowlist any more', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: BASE_URL, storageState: await signedIn('removed@example.test') })
  const page = await context.newPage()
  await page.goto('/universal')
  await expect(page).toHaveURL(/\/auth\/login\?from=%2Funiversal$/)
  expect((await page.request.get('/api/trips')).status()).toBe(401)
  await context.close()
})

test('an address that is not allowed sees the same page and gets no email', async ({ signedOutPage: page, mail, expectedErrors }) => {
  expectedErrors.push(REFUSED_REQUEST)
  const stranger = 'stranger@example.test'
  await page.goto('/auth/login')
  await page.getByLabel('Email address').fill(stranger)
  await page.getByRole('button', { name: 'Email me a link and code' }).click()
  await expect(page.getByText(`If ${stranger} is on the allowlist`)).toBeVisible()
  await enterWrongCode(page, '12345678')
  // An email asked for later has arrived, so one to the stranger would have too.
  await page.getByRole('button', { name: 'Use another email' }).click()
  await requestEmail(page, mail, SHOPPER, '/auth/login')
  expect(await mail.to(stranger)).toEqual([])
})

test.describe('on a phone', () => {
  test('the code field survives a reload, and the pages fit', async ({ browser, mail }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, storageState: { cookies: [], origins: [] } })
    const page = await context.newPage()
    await page.goto('/auth/login')
    await expectNoSidewaysScroll(page)
    const { code } = await requestEmail(page, mail, SHOPPER, '/auth/login')
    await page.reload()
    await expect(codeField(page)).toBeVisible()
    await expectNoSidewaysScroll(page)
    await enterCode(page, code)
    await expect(page).toHaveURL(/\/$/)
    await context.close()
  })
})

test('the list shows who else checked an item off', async ({ page, signedOutPage: second, request, mail, db }) => {
  const tripId = await buildTrip(request, 'White Chicken Chili')
  const [eggs, milk, coffee] = [await item(db, 'eggs'), await item(db, 'milk'), await item(db, 'coffee')]
  const checkedBy = (on: Page, id: string) => on.getByTestId(`checked-by-${id}`)

  // `page` still has a session from before people had records: nobody is named for it.
  await openList(page, tripId)
  await checkbox(page, coffee.id).click()
  await expect.poll(async () => (await itemById(db, coffee.id)).checkedByUserId).toBe(USER_ID)

  await openLink(second, (await requestEmail(second, mail, SECOND_SHOPPER)).link)
  await expect(second).toHaveURL(/\/$/)
  await openList(second, tripId)
  await checkbox(second, eggs.id).click()
  await expect.poll(async () => (await itemById(db, eggs.id)).isChecked).toBe(true)
  await second.reload()
  await expect(checkbox(second, coffee.id)).toBeChecked()
  for (const entry of [eggs, milk, coffee]) await expect(checkedBy(second, entry.id)).toHaveCount(0)

  await page.reload()
  await expect(checkedBy(page, eggs.id)).toHaveText('Checked by second-shopper')
  await expect(checkedBy(page, coffee.id)).toHaveCount(0)

  // Checking it again makes it one's own.
  await checkbox(page, eggs.id).click()
  await expect(checkedBy(page, eggs.id)).toHaveCount(0)
  await checkbox(page, eggs.id).click()
  await expect.poll(async () => (await itemById(db, eggs.id)).checkedByUserId).toBe(USER_ID)
  await expect(checkedBy(page, eggs.id)).toHaveCount(0)
})
