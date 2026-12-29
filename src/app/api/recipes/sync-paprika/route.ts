import { NextResponse } from 'next/server'
import type { PaprikaSyncRun } from '@prisma/client'
import { auth } from '@/lib/auth'
import prisma from '@/lib/db'
import { createPaprikaClient } from '@/lib/paprika/client'
import { runPaprikaSync, type PaprikaSyncProgress } from '@/lib/paprika/sync'
import { decrypt, isEncrypted } from '@/lib/crypto'

/**
 * A full sync re-downloads every recipe one request at a time and can outlast Railway's
 * 5-minute HTTP request limit, so the work runs in the background in this server process:
 *   POST starts a run (or returns the one already running) with 202.
 *   GET returns the latest run; the client polls it until status is SUCCEEDED, PARTIAL or FAILED.
 * PARTIAL means the run saved everything it downloaded but some recipes failed to download
 * (see result.failedRecipes and diagnostics); those keep their existing data and are retried
 * by the next sync. It is a separate status, not SUCCEEDED plus a flag, so anything that only
 * reads the status (the UI, a future scheduled sync or alert) can't mistake it for a clean run.
 */

/** A RUNNING row whose heartbeat is older than this was orphaned (e.g. a redeploy killed the process). */
const STALE_AFTER_MS = 10 * 60 * 1000
/** Throttle progress writes to the DB. */
const PROGRESS_WRITE_INTERVAL_MS = 2000

function serializeRun(run: PaprikaSyncRun) {
  return {
    id: run.id,
    status: run.status,
    phase: run.phase,
    fetchedCount: run.fetchedCount,
    toFetchCount: run.toFetchCount,
    failedCount: run.failedCount,
    result: run.result,
    diagnostics: run.diagnostics,
    error: run.error,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
  }
}

/** Mark an orphaned RUNNING row as FAILED so the UI stops waiting and a new sync can start. */
async function failIfStale(run: PaprikaSyncRun): Promise<PaprikaSyncRun> {
  if (run.status !== 'RUNNING') return run
  if (Date.now() - run.heartbeatAt.getTime() < STALE_AFTER_MS) return run
  return prisma.paprikaSyncRun.update({
    where: { id: run.id },
    data: {
      status: 'FAILED',
      error: 'Sync was interrupted (the server restarted or stopped responding). Please sync again.',
      finishedAt: new Date(),
    },
  })
}

async function getLatestRun(householdId: string) {
  const run = await prisma.paprikaSyncRun.findFirst({
    where: { householdId },
    orderBy: { startedAt: 'desc' },
  })
  return run ? failIfStale(run) : null
}

function statusForError(message: string): number {
  const m = message.toLowerCase()
  if (m.includes('invalid email') || m.includes('invalid password') || m.includes('authentication')) return 401
  if (m.includes('not configured') || m.includes('required')) return 400
  if (m.includes('not found') || m.includes('404')) return 404
  if (m.includes('network') || m.includes('connection')) return 503
  return 500
}

// GET /api/recipes/sync-paprika - Latest sync run (poll this after POST)
export async function GET() {
  const session = await auth()
  if (!session?.user?.householdId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const run = await getLatestRun(session.user.householdId)
  return NextResponse.json({ run: run ? serializeRun(run) : null })
}

// POST /api/recipes/sync-paprika - Start a background sync from Paprika
export async function POST() {
  const session = await auth()
  if (!session?.user?.householdId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const householdId = session.user.householdId

  try {
    const latest = await getLatestRun(householdId)
    if (latest?.status === 'RUNNING') {
      return NextResponse.json({ run: serializeRun(latest) }, { status: 202 })
    }

    const settings = await prisma.mealSettings.findUnique({ where: { householdId } })
    if (!settings?.paprikaEmail || !settings?.paprikaPassword) {
      return NextResponse.json(
        { error: 'Paprika credentials not configured. Please add them in Settings.' },
        { status: 400 }
      )
    }

    const email = settings.paprikaEmail.trim()
    const password = isEncrypted(settings.paprikaPassword)
      ? decrypt(settings.paprikaPassword)
      : settings.paprikaPassword

    // Log in before returning so bad credentials fail fast with a clear error.
    const paprika = await createPaprikaClient(email, password)

    const run = await prisma.paprikaSyncRun.create({
      data: { householdId, phase: 'Starting' },
    })

    // Not awaited: the run outlives this request. `next start` is a long-lived Node
    // process on Railway, so the promise keeps running after the 202 is sent.
    void executeRun(run.id, householdId, paprika, settings)

    return NextResponse.json({ run: serializeRun(run) }, { status: 202 })
  } catch (error) {
    console.error('Paprika sync start error:', error)
    const message = error instanceof Error ? error.message : 'Failed to sync recipes from Paprika'
    return NextResponse.json({ error: message }, { status: statusForError(message) })
  }
}

async function executeRun(
  runId: string,
  householdId: string,
  paprika: Awaited<ReturnType<typeof createPaprikaClient>>,
  settings: { paprikaCategories: string[]; paprikaMinRating: number | null }
) {
  // Serialize progress writes so they land in order and never race the final update.
  let writeChain: Promise<unknown> = Promise.resolve()
  let lastWriteAt = 0
  let lastPhase: string | null = null

  const queueWrite = (data: Parameters<typeof prisma.paprikaSyncRun.update>[0]['data']) => {
    writeChain = writeChain
      .then(() => prisma.paprikaSyncRun.update({ where: { id: runId }, data }))
      .catch((err) => console.warn('Paprika sync progress write failed:', err))
  }

  const onProgress = (p: PaprikaSyncProgress) => {
    const now = Date.now()
    const phaseChanged = p.phase !== lastPhase
    const finishedFetching = p.toFetchCount !== undefined && p.fetchedCount === p.toFetchCount
    if (!phaseChanged && !finishedFetching && now - lastWriteAt < PROGRESS_WRITE_INTERVAL_MS) return
    lastWriteAt = now
    lastPhase = p.phase
    queueWrite({
      phase: p.phase,
      heartbeatAt: new Date(now),
      ...(p.fetchedCount !== undefined ? { fetchedCount: p.fetchedCount } : {}),
      ...(p.toFetchCount !== undefined ? { toFetchCount: p.toFetchCount } : {}),
      ...(p.failedCount !== undefined ? { failedCount: p.failedCount } : {}),
    })
  }

  try {
    const { diagnostics, ...result } = await runPaprikaSync({ householdId, paprika, settings, onProgress })
    await writeChain
    await prisma.paprikaSyncRun.update({
      where: { id: runId },
      data: {
        status: result.outcome === 'partial' ? 'PARTIAL' : 'SUCCEEDED',
        phase: 'Done',
        failedCount: result.failedCount,
        result: JSON.parse(JSON.stringify(result)),
        diagnostics: JSON.parse(JSON.stringify(diagnostics)),
        heartbeatAt: new Date(),
        finishedAt: new Date(),
      },
    })
  } catch (error) {
    console.error('Paprika sync error:', error)
    await writeChain
    await prisma.paprikaSyncRun
      .update({
        where: { id: runId },
        data: {
          status: 'FAILED',
          error: error instanceof Error ? error.message : 'Failed to sync recipes from Paprika',
          heartbeatAt: new Date(),
          finishedAt: new Date(),
        },
      })
      .catch((err) => console.error('Failed to record Paprika sync failure:', err))
  }
}
