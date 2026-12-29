/**
 * The `test` of the trip specs: the harness's, plus a failure on any uncaught
 * page error or console error. A spec that provokes a failed request lists the
 * console message it expects in `expectedErrors`.
 */
import type { Page } from '@playwright/test'
import { expect, test as base } from '../support/test'

export { expect }

interface Fixtures {
  /** Console errors that are part of the test, matched against "<url> <text>". */
  expectedErrors: RegExp[]
  pageProblems: string[]
}

export const test = base.extend<Fixtures>({
  expectedErrors: async ({}, provide) => {
    await provide([])
  },

  pageProblems: async ({ expectedErrors }, provide) => {
    const problems: string[] = []
    await provide(problems)
    // Filtered at the end, so that a test can add what it expects at any time.
    expect(
      problems.filter(problem => !expectedErrors.some(expected => expected.test(problem))),
      'page and console errors'
    ).toEqual([])
  },

  page: async ({ page, pageProblems }, provide) => {
    watch(page, pageProblems)
    await provide(page)
  },

  signedOutPage: async ({ signedOutPage, pageProblems }, provide) => {
    watch(signedOutPage, pageProblems)
    await provide(signedOutPage)
  },
})

function watch(page: Page, problems: string[]): void {
  page.on('pageerror', error => problems.push(`${page.url()} uncaught: ${error.message}`))
  page.on('console', message => {
    if (message.type() === 'error') problems.push(`${message.location().url} ${message.text()}`)
  })
}
