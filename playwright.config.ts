import { defineConfig, devices } from '@playwright/test'
import { APP_PORT, BASE_URL, IS_DEV_SERVER } from './e2e/support/env'

/**
 * End-to-end tests. `npm run e2e` builds the app and tests that build;
 * `npm run e2e:dev` uses `next dev`. The global setup creates a new database and
 * starts everything. Settings: E2E_PORT, E2E_AI_PORT, E2E_PG_URL, E2E_AI=off.
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: `./test-results/run-${APP_PORT}`,
  globalSetup: './e2e/support/global-setup.ts',
  // The app has one household with one active trip, so tests can't run side by side.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  // The first visit to a page compiles it in dev.
  timeout: IS_DEV_SERVER ? 90_000 : 30_000,
  expect: { timeout: IS_DEV_SERVER ? 20_000 : 5_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Only `offline.spec.ts` is about the service worker.
    serviceWorkers: 'block',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
