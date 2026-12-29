/** Runs before each integration test file, and so before the app's modules read their settings. */
import { inject } from 'vitest'
import { assertTestDatabase } from './database'

process.env.DATABASE_URL = assertTestDatabase(inject('databaseUrl'))
process.env.AI_PROVIDER = 'openai'
process.env.OPENAI_API_KEY = 'test-key'
process.env.OPENAI_BASE_URL = `${inject('aiStubUrl')}/v1`
