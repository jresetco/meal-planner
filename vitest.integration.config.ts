import { defineConfig } from 'vitest/config'

/** Tests of the trip service against a real, newly created Postgres database (`npm run test:integration`). */
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.integration.test.ts'],
    globalSetup: './e2e/support/integration-setup.ts',
    setupFiles: './e2e/support/integration-env.ts',
    globals: false,
    pool: 'forks',
    testTimeout: 20_000,
  },
})
