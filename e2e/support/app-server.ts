/** Starts and stops the app under test. */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { connect as connectSocket } from 'node:net'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { APP_PORT, BASE_URL, IS_DEV_SERVER } from './env'

const START_TIMEOUT_MS = 90_000
const BUILD_ID = '.next/BUILD_ID'

/** Fail early instead of testing whatever already runs on the port. */
export async function assertPortFree(port: number): Promise<void> {
  const isUsed = await new Promise<boolean>(resolve => {
    const socket = connectSocket({ port, host: 'localhost' })
    socket.once('connect', () => { socket.destroy(); resolve(true) })
    socket.once('error', () => resolve(false))
  })
  if (isUsed) throw new Error(`Port ${port} is in use. Stop that process, or set E2E_PORT and E2E_AI_PORT.`)
}

function checkBuild(): void {
  if (!existsSync(BUILD_ID)) throw new Error('There is no production build. Run `npm run e2e`, which makes one.')
  const builtAt = statSync(BUILD_ID).mtimeMs
  const newer = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter(file => /\.(?:tsx?|css)$/.test(file) && !file.includes('.test.'))
    .find(file => statSync(path.join('src', file)).mtimeMs > builtAt)
  if (newer) console.warn(`The production build is older than src/${newer}. \`npm run e2e\` makes a new one.`)
}

/** Start the app and wait until it answers and reaches its database. */
export async function startApp(env: NodeJS.ProcessEnv): Promise<{ stop: () => Promise<void> }> {
  if (!IS_DEV_SERVER) checkBuild()
  mkdirSync('test-results', { recursive: true })
  const logFile = path.resolve('test-results', `app-${APP_PORT}.log`)
  const log = openSync(logFile, 'w')
  const app = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', IS_DEV_SERVER ? 'dev' : 'start', '-p', String(APP_PORT), '-H', 'localhost'],
    // Its own process group, so that stopping it also stops the processes it started.
    { env, stdio: ['ignore', log, log], detached: true }
  )
  try {
    await waitUntilHealthy(app)
  } catch (error) {
    await stopApp(app)
    const output = readFileSync(logFile, 'utf8').split('\n').slice(-20).join('\n')
    throw new Error(`The app did not start (log: ${logFile}):\n${output}`, { cause: error })
  }
  return { stop: () => stopApp(app) }
}

async function waitUntilHealthy(app: ChildProcess): Promise<void> {
  const deadline = Date.now() + START_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (app.exitCode !== null) throw new Error(`The app exited with code ${app.exitCode}`)
    const health = await fetch(`${BASE_URL}/api/health`).then(r => r.json(), () => null) as { db?: boolean } | null
    if (health?.db) return
    await sleep(250)
  }
  throw new Error(`The app was not healthy after ${START_TIMEOUT_MS / 1000} seconds`)
}

async function stopApp(app: ChildProcess): Promise<void> {
  if (app.pid === undefined || app.exitCode !== null) return
  const exited = new Promise(resolve => app.once('exit', resolve))
  process.kill(-app.pid, 'SIGTERM')
  await Promise.race([exited, sleep(5_000)])
  if (app.exitCode === null && app.signalCode === null) process.kill(-app.pid, 'SIGKILL')
}
