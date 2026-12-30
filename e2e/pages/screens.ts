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

/** Whether the page is wide enough for a row's actions to be icons in the row. */
const hasRowIcons = (page: Page) => page.viewportSize()!.width >= 1024

/** Use one of an item's actions: its icon, or on a narrower page the entry of its menu. */
export async function itemMenu(
  page: Page, id: string, entry: 'merge' | 'edit' | 'keep' | 'hide' | 'hide-always' | 'recurring'
): Promise<void> {
  if (!hasRowIcons(page)) await page.getByTestId(`item-menu-${id}`).click()
  await page.getByTestId(`item-${entry}-${id}`).click()
}

export async function moveItem(page: Page, id: string, section: string): Promise<void> {
  if (hasRowIcons(page)) {
    await page.getByTestId(`item-move-${id}`).click()
    await page.getByTestId(`move-to-${section}`).click()
  } else {
    await page.getByTestId(`item-menu-${id}`).click()
    await page.getByTestId(`item-move-${id}`).selectOption(section)
  }
}

/** What has the focus after an action on an item: the Tab stop of its icons, or its menu button. */
export const actionsButton = (page: Page, id: string): Locator => row(page, id).locator('[data-focus-id^="menu-"]')

/** Unfold the trip's recipes. */
export async function openRecipes(page: Page): Promise<void> {
  await page.getByTestId('recipes-toggle').click()
  await expect(page.getByTestId('recipes-toggle')).toHaveAttribute('aria-expanded', 'true')
}

/** Open the panel that adds items and meals, if it isn't open, and choose which of the two. */
export async function openAddPanel(page: Page, kind: 'item' | 'meal'): Promise<void> {
  const opener = page.getByTestId('add-open-btn')
  if ((await opener.getAttribute('aria-expanded')) === 'false') await opener.click()
  await page.getByTestId(`add-kind-${kind}`).click()
}

export async function addItem(page: Page, name: string, amount = ''): Promise<void> {
  await openAddPanel(page, 'item')
  await page.getByTestId('add-item-name').fill(name)
  await page.getByTestId('add-item-qty').fill(amount)
  await page.getByTestId('add-item-btn').click()
}

export async function addMeal(page: Page, text: string): Promise<void> {
  await openAddPanel(page, 'meal')
  await page.getByTestId('add-meal-input').fill(text)
  await page.getByTestId('add-meal-btn').click()
  await expect(page.getByTestId('add-meal-input')).toHaveValue('')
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
