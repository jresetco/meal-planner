/**
 * Browser-side helper for the background Paprika sync.
 * POST /api/recipes/sync-paprika starts a run (202); GET polls it until it finishes.
 */
import type { PaprikaSyncResult as FullSyncResult } from '@/lib/paprika/sync'

/** The run's result as the API returns it (diagnostics are stored separately on the run). */
export type PaprikaSyncResult = Omit<FullSyncResult, 'diagnostics'>

export interface PaprikaSyncRunView {
  id: string
  status: 'RUNNING' | 'SUCCEEDED' | 'PARTIAL' | 'FAILED'
  phase: string | null
  fetchedCount: number
  toFetchCount: number
  failedCount: number
  result: PaprikaSyncResult | null
  error: string | null
  startedAt: string
  finishedAt: string | null
}

const POLL_INTERVAL_MS = 3000
/** Give up polling after this long; the run itself may still finish on the server. */
const MAX_WAIT_MS = 30 * 60 * 1000

export function describeSyncProgress(run: PaprikaSyncRunView | null): string {
  if (!run || run.status !== 'RUNNING') return 'Syncing...'
  if (run.toFetchCount > 0) {
    const verb = run.phase?.startsWith('Retrying') ? 'Retrying' : 'Syncing'
    const failed = run.failedCount > 0 ? ` (${run.failedCount} failed)` : ''
    return `${verb} ${run.fetchedCount}/${run.toFetchCount}${failed}...`
  }
  return run.phase ? `${run.phase}...` : 'Syncing...'
}

async function readError(response: Response, fallback: string): Promise<string> {
  try {
    const data = await response.json()
    return data?.error || fallback
  } catch {
    return `${fallback} (HTTP ${response.status})`
  }
}

export async function getLatestPaprikaSyncRun(): Promise<PaprikaSyncRunView | null> {
  const response = await fetch('/api/recipes/sync-paprika', { cache: 'no-store' })
  if (!response.ok) throw new Error(await readError(response, 'Failed to check sync status'))
  const data = await response.json()
  return data.run ?? null
}

/** Poll an already-started run until it finishes. Resolves with the result or throws with the run's error. */
export async function waitForPaprikaSync(
  onProgress?: (run: PaprikaSyncRunView) => void
): Promise<PaprikaSyncResult> {
  const deadline = Date.now() + MAX_WAIT_MS
  while (Date.now() < deadline) {
    const run = await getLatestPaprikaSyncRun()
    if (!run) throw new Error('Sync run not found')
    onProgress?.(run)
    if ((run.status === 'SUCCEEDED' || run.status === 'PARTIAL') && run.result) return run.result
    if (run.status === 'FAILED') throw new Error(run.error || 'Failed to sync recipes')
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
  }
  throw new Error('Sync is taking longer than expected. It may still finish; check back in a few minutes.')
}

/** Start a sync (or join the one already running) and wait for it to finish. */
export async function startPaprikaSync(
  onProgress?: (run: PaprikaSyncRunView) => void
): Promise<PaprikaSyncResult> {
  const response = await fetch('/api/recipes/sync-paprika', { method: 'POST' })
  if (!response.ok) throw new Error(await readError(response, 'Failed to sync recipes'))
  const data = await response.json()
  if (data.run) onProgress?.(data.run)
  return waitForPaprikaSync(onProgress)
}

const FAILURE_REASON: Record<string, string> = {
  throttled: 'Paprika rate limit',
  timeout: 'timed out',
  not_found: 'not found in Paprika',
  server_error: 'Paprika server error',
  network: 'network error',
  client_error: 'rejected by Paprika',
  invalid_response: 'bad response',
  unknown: 'unknown error',
}

/** Lines describing recipes that failed to download, for the sync result alert. Empty when none failed. */
export function describeSyncFailures(result: PaprikaSyncResult): string {
  if (!result.failedCount) return ''
  const lines = result.failedRecipes.map((r) => {
    const reason = FAILURE_REASON[r.kind] ?? r.kind
    const status = r.status ? ` ${r.status}` : ''
    return `• ${r.name ?? `Recipe not in the app yet (Paprika id ${r.paprikaId})`}: ${reason}${status}`
  })
  if (result.failedRecipesTruncated) {
    lines.push(`• …and ${result.failedCount - result.failedRecipes.length} more`)
  }
  return (
    `Couldn't download ${result.failedCount} recipe(s) from Paprika. They were left unchanged. ` +
    `Run the sync again to retry them.\n${lines.join('\n')}`
  )
}
