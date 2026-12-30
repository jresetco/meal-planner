/**
 * The `test` that specs import. `page`, `context` and `request` are signed in,
 * and every test starts with the seeded household and no trips.
 */
import { test as base, type Browser, type BrowserContext, type Page } from '@playwright/test'
import type { PrismaClient } from '@prisma/client'
import { aiStubClient, type AiStubClient } from './ai-stub'
import { connect } from './database'
import { AI_STUB_URL, BASE_URL, SECOND_SHOPPER } from './env'
import { mailStubClient, type MailStubClient } from './mail-stub'
import { resetHousehold } from './seed'
import { SIGNED_OUT, signedIn, type StorageState } from './session'

export { expect } from '@playwright/test'

interface Fixtures {
  /** The AI stub: the calls it received, and `setMode('no_key')` or `setMode('silent')`. */
  ai: AiStubClient
  /** The emails the app sent, kept by the mail stub. */
  mail: MailStubClient
  /** A page of a second signed-in shopper, in a browser context of its own. */
  secondShopper: Page
  /** A page without a session. */
  signedOutPage: Page
  /** Runs before every test. */
  knownState: void
}

interface WorkerFixtures {
  /** The test database, for checks and for data the screens can't make. */
  db: PrismaClient
}

async function withContext(
  browser: Browser,
  storageState: StorageState,
  run: (context: BrowserContext) => Promise<void>
): Promise<void> {
  const context = await browser.newContext({ baseURL: BASE_URL, storageState })
  try {
    await run(context)
  } finally {
    await context.close()
  }
}

export const test = base.extend<Fixtures, WorkerFixtures>({
  db: [async ({}, provide) => {
    const prisma = connect(process.env.DATABASE_URL)
    await provide(prisma)
    await prisma.$disconnect()
  }, { scope: 'worker' }],

  ai: async ({}, provide) => {
    await provide(aiStubClient(AI_STUB_URL))
  },

  mail: async ({}, provide) => {
    await provide(mailStubClient(process.env.E2E_MAIL_URL ?? ''))
  },

  knownState: [async ({ db, ai }, provide) => {
    await ai.reset()
    await resetHousehold(db)
    await provide()
  }, { auto: true }],

  storageState: async ({}, provide) => {
    await provide(await signedIn())
  },

  secondShopper: async ({ browser }, provide) => {
    await withContext(browser, await signedIn(SECOND_SHOPPER), async context => {
      await provide(await context.newPage())
    })
  },

  signedOutPage: async ({ browser }, provide) => {
    await withContext(browser, SIGNED_OUT, async context => {
      await provide(await context.newPage())
    })
  },
})
