import type { TestProject } from 'vitest/node'
import { startAiStub } from './ai-stub'
import { createTestDatabase } from './database'

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string
    aiStubUrl: string
  }
}

/** Vitest's global setup for the integration tests: one new database and one AI stub per run. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  project.provide('databaseUrl', await createTestDatabase('int'))
  const stub = await startAiStub(0)
  project.provide('aiStubUrl', stub.url)
  return stub.close
}
