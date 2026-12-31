import { randomBytes } from 'node:crypto'
import { startAiStub } from './ai-stub'
import { assertPortFree, startApp } from './app-server'
import { connect, createTestDatabase } from './database'
import { AI_STUB_PORT, APP_PORT, appEnv } from './env'
import { resetHousehold } from './seed'

/** Playwright's global setup: a new seeded database, the AI stub and the app. Returns the teardown. */
export default async function globalSetup(): Promise<() => Promise<void>> {
  await assertPortFree(APP_PORT)
  await assertPortFree(AI_STUB_PORT)

  // The workers inherit these.
  process.env.DATABASE_URL = await createTestDatabase('e2e')
  process.env.APP_AUTH_SECRET = randomBytes(32).toString('hex')

  const prisma = connect(process.env.DATABASE_URL)
  await resetHousehold(prisma)
  await prisma.$disconnect()

  const stub = await startAiStub(AI_STUB_PORT)
  try {
    const app = await startApp(appEnv(process.env.DATABASE_URL, process.env.APP_AUTH_SECRET))
    return async () => {
      await app.stop()
      await stub.close()
    }
  } catch (error) {
    await stub.close()
    throw error
  }
}
