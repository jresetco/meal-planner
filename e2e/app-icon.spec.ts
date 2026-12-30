import { expect, test } from '@playwright/test'

test('the page names its icons, and they come without a session', async ({ page, playwright, baseURL }) => {
  await page.goto('/')
  const hrefs = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll(links => links.map(link => link.getAttribute('href')!))
  expect(hrefs.map(href => href.split('?')[0]).sort()).toEqual(['/apple-icon.png', '/favicon.ico', '/icon.svg'])

  const signedOut = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  for (const href of hrefs) {
    const response = await signedOut.get(href, { maxRedirects: 0 })
    expect(response.status(), href).toBe(200)
    expect(response.headers()['content-type'], href).toMatch(/^image\//)
  }
  await signedOut.dispose()
})
