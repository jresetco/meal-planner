/** Creates throwaway databases on a local Postgres. Nothing here drops or resets a database. */
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { promisify } from 'node:util'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { Client } from 'pg'

const SERVER_URL = process.env.E2E_PG_URL ?? 'postgresql://mp_test@127.0.0.1:5433/postgres'
const TEST_DATABASE = /^mp_(?:e2e|int)_\d{14}_[0-9a-f]{4}$/

/** Throws unless the URL is a database made by `createTestDatabase` on this machine. */
export function assertTestDatabase(url: string | undefined): string {
  const target = url ? URL.parse(url) : null
  if (
    !url || !target ||
    !['127.0.0.1', 'localhost'].includes(target.hostname) ||
    !TEST_DATABASE.test(target.pathname.slice(1))
  ) {
    throw new Error('Refusing to use a database that was not created for this test run')
  }
  return url
}

/** Create an empty database named after the current time and apply the Prisma schema. Returns its URL. */
export async function createTestDatabase(kind: 'e2e' | 'int'): Promise<string> {
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
  const name = `mp_${kind}_${stamp}_${randomBytes(2).toString('hex')}`
  const target = new URL(SERVER_URL)
  target.pathname = `/${name}`
  const url = assertTestDatabase(target.toString())

  const server = new Client({ connectionString: SERVER_URL, connectionTimeoutMillis: 5_000 })
  try {
    await server.connect()
  } catch (error) {
    throw new Error(`No test Postgres at ${target.host}. Start one there, or set E2E_PG_URL.`, { cause: error })
  }
  try {
    await server.query(`CREATE DATABASE "${name}"`)
  } finally {
    await server.end()
  }

  const prismaCli = path.join(process.cwd(), 'node_modules/prisma/build/index.js')
  await promisify(execFile)(process.execPath, [prismaCli, 'db', 'push'], {
    env: { ...process.env, DATABASE_URL: url },
  })
  return url
}

/** A Prisma client for a test database. */
export function connect(databaseUrl: string | undefined): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: assertTestDatabase(databaseUrl), max: 2 }) })
}
