/** Small helpers for the trip screens. */
import type { Locator, Page } from '@playwright/test'
import type { PrismaClient } from '@prisma/client'
import { listInOrder } from './data'
import { expect } from './test'

/** A name as part of a test id: "Paper towels" is "paper-towels". */
export const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Paste on the new-trip screen and wait for the review. Returns the trip's id. */
export async function pasteAndResolve(page: Page, text: string): Promise<string> {
  await page.goto('/trips/new')
  await page.getByTestId('paste-input').fill(text)
  await page.getByTestId('resolve-btn').click()
  await expect(page).toHaveURL(/\/trips\/[^/]+\/review$/)
  return new URL(page.url()).pathname.split('/')[2]
}

export async function buildFromReview(page: Page, tripId: string): Promise<void> {
  await page.getByTestId('build-btn').click()
  await expect(page).toHaveURL(new RegExp(`/trips/${tripId}$`))
}

export async function openList(page: Page, tripId: string): Promise<void> {
  await page.goto(`/trips/${tripId}`)
  await expect(page.getByTestId('trip-title')).toBeVisible()
}

export const row = (page: Page, id: string): Locator => page.getByTestId(`item-${id}`)
export const checkbox = (page: Page, id: string): Locator => page.getByTestId(`item-check-${id}`)

/** Open an item's menu and use one of its entries. */
export async function itemMenu(page: Page, id: string, entry: 'edit' | 'keep' | 'hide' | 'hide-always'): Promise<void> {
  await page.getByTestId(`item-menu-${id}`).click()
  await page.getByTestId(`item-${entry}-${id}`).click()
}

export async function moveItem(page: Page, id: string, section: string): Promise<void> {
  await page.getByTestId(`item-menu-${id}`).click()
  await page.getByTestId(`item-move-${id}`).selectOption(section)
}

/** The ids of the item rows in the order they are on the page. */
const shownIds = (page: Page): Promise<string[]> =>
  page.locator('[data-testid^="item-c"]').evaluateAll(elements =>
    elements.flatMap(element => /^item-(c[a-z0-9]{24})$/.exec(element.getAttribute('data-testid')!)?.[1] ?? []))

/** The page lists exactly the rows of the active list: by section, unchecked then checked, each A to Z. */
export async function expectListOrder(page: Page, db: PrismaClient): Promise<void> {
  await expect(async () => {
    const [shown, stored] = await Promise.all([shownIds(page), listInOrder(db)])
    const names = new Map(stored.map(item => [item.id, item.name]))
    expect(shown.map(id => names.get(id) ?? id)).toEqual(stored.map(item => item.name))
  }).toPass({ timeout: 10_000 })
}

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('main')]
        .map(element => element.scrollWidth - element.clientWidth)
        .filter(overflow => overflow > 0)))
    .toEqual([])
}
