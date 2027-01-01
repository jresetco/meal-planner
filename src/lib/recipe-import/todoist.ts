/**
 * Imports the YouTube link of a Todoist task, then updates Todoist: a review task when the recipe
 * needs checking, and the original task completed once its recipe is in Paprika. In every other
 * case the original stays open, with a comment that says why.
 *
 * Make.com only sends the task's id. It gets its answer at once and the work runs here afterwards,
 * so a slow or failed import cannot stop the Make scenario. The queue is in memory: when the app
 * restarts, waiting tasks are dropped and stay open in Todoist.
 */
import { DAILY_LIMIT, running, takeDailySlot } from './import-gate'
import { AI_FAILED, ImportTimeoutError, PaprikaImportError, type ImportResult } from './import-video'
import { parseVideoIds, VideoUnavailableError } from './youtube'

const API = 'https://api.todoist.com/api/v1'
const RECIPE_LABEL = 'recipe'
/** The meal-planner project, section New. Must not be the Inbox, which Make watches. */
const REVIEW_TASK = { project_id: '6gJ3xmr63mqwxpHp', section_id: '6gJ3xmqwhF8WQrGp', labels: ['epic:recipe-import'] }

/** Only ids wait in memory. No more than a day's imports could run anyway. */
const MAX_WAITING = DAILY_LIMIT
/** Paprika refuses requests that come too quickly. */
const PAUSE_MS = 60_000
const RETRY_AFTER_MS = 3 * 60_000
const BUSY_CHECKS = 10
const CALL_RETRIES_MS = [2_000, 15_000]

/** The message is safe to log. Other errors can quote the request, which holds the token. */
export class TodoistError extends Error {
  constructor(readonly status: number) {
    super(`Todoist returned HTTP ${status}`)
    this.name = 'TodoistError'
  }
}

export interface TodoistTask {
  content: string
  description: string
  labels: string[]
  checked: boolean
}

export interface TodoistClient {
  getTask(id: string): Promise<TodoistTask>
  addReviewTask(task: { title: string; description: string }): Promise<void>
  comment(taskId: string, text: string): Promise<void>
  complete(taskId: string): Promise<void>
}

export const isTaskId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9]{1,40}$/.test(value)

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function todoistClient(token: string, fetchImpl: typeof fetch = fetch, sleep = pause): TodoistClient {
  /** With `once`, a request that may have been carried out is not sent again. */
  async function call(path: string, body?: object, once = false): Promise<Response> {
    for (const wait of CALL_RETRIES_MS) {
      try {
        return await send(path, body)
      } catch (err) {
        const status = err instanceof TodoistError ? err.status : 0
        const passing = status === 429 || (!once && (status === 0 || status >= 500))
        if (!passing) throw err
        await sleep(wait)
      }
    }
    return send(path, body)
  }
  async function send(path: string, body?: object): Promise<Response> {
    const res = await fetchImpl(`${API}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new TodoistError(res.status)
    return res
  }
  return {
    async getTask(id) {
      const task = (await (await call(`/tasks/${id}`)).json()) as Partial<TodoistTask>
      return {
        content: task.content ?? '',
        description: task.description ?? '',
        labels: task.labels ?? [],
        checked: task.checked === true,
      }
    },
    addReviewTask: async ({ title, description }) => {
      await call('/tasks', { content: title, description, ...REVIEW_TASK }, true)
    },
    comment: async (taskId, text) => {
      await call('/comments', { task_id: taskId, content: text }, true)
    },
    complete: async (taskId) => {
      await call(`/tasks/${taskId}/close`, {})
    },
  }
}

export interface TaskImportDeps {
  todoist: TodoistClient
  importVideo(videoId: string): Promise<ImportResult>
  sleep(ms: number): Promise<void>
}

/** Whether a second try could go better, such as when Gemini was overloaded. */
const worthRetrying = (result: ImportResult) => result.status === 'no_recipe' && result.reviewReasons.includes(AI_FAILED)

async function importOnce(videoId: string, deps: TaskImportDeps): Promise<ImportResult | string> {
  for (let check = 0; running.size; check++) {
    if (check === BUSY_CHECKS) return 'Another import did not finish in time.'
    await deps.sleep(PAUSE_MS)
  }
  if (!takeDailySlot()) return "Today's import limit is used up."
  running.add(videoId)
  try {
    return await deps.importVideo(videoId)
  } catch (err) {
    if (err instanceof VideoUnavailableError || err instanceof PaprikaImportError || err instanceof ImportTimeoutError) return err.message
    console.error(`YouTube import ${videoId} failed: ${err instanceof Error ? err.name : 'unknown error'}`)
    return 'The import failed. Check Paprika before trying again.'
  } finally {
    running.delete(videoId)
  }
}

const inPaprika = (result: ImportResult) =>
  result.status === 'already_imported' ||
  ((result.status === 'imported' || result.status === 'updated') && result.paprika?.verified === true)

function whyOpen(result: ImportResult): string {
  if (result.status === 'previously_trashed') return 'This recipe was imported before and is in the Paprika trash. It was not added again.'
  if (result.status === 'no_recipe') return `No recipe was saved. ${result.reviewReasons.join(' ')}`.trim()
  return 'The recipe was sent to Paprika, but could not be confirmed there. Check it before completing this task.'
}

export async function importTask(taskId: string, deps: TaskImportDeps): Promise<void> {
  const { todoist } = deps
  const task = await todoist.getTask(taskId)
  if (task.checked || !task.labels.includes(RECIPE_LABEL)) return
  const videoIds = parseVideoIds(`${task.content}\n${task.description}`)
  if (!videoIds.length) {
    return todoist.comment(taskId, 'YouTube import: no link to a single video was found, so nothing was imported. Playlists, channels and clips do not work.')
  }
  if (videoIds.length > 1) {
    return todoist.comment(taskId, 'YouTube import: this task has more than one video, so nothing was imported. Add a task for each video.')
  }
  const [videoId] = videoIds

  let result = await importOnce(videoId, deps)
  if (typeof result !== 'string' && worthRetrying(result)) {
    await deps.sleep(RETRY_AFTER_MS)
    result = await importOnce(videoId, deps)
  }
  if (typeof result === 'string') return todoist.comment(taskId, `YouTube import: ${result}`)
  // The review task comes first: if it cannot be created, the original stays open and says so.
  // A video that was imported before already got its review task then.
  if (result.reviewTask && result.status !== 'already_imported') {
    try {
      await todoist.addReviewTask(result.reviewTask)
    } catch {
      const { title, description } = result.reviewTask
      return todoist.comment(taskId, `YouTube import: the review task could not be added.\n\n${title}\n${description}`)
    }
  }
  if (inPaprika(result)) await todoist.complete(taskId)
  else await todoist.comment(taskId, `YouTube import: ${whyOpen(result)}`)
}

const waiting = new Set<string>()
let queue: Promise<void> = Promise.resolve()

/** Puts a task in line and returns at once. 'full' means that too many are waiting. */
export function queueTask(taskId: string, deps: TaskImportDeps): 'queued' | 'already_queued' | 'full' {
  if (waiting.has(taskId)) return 'already_queued'
  if (waiting.size >= MAX_WAITING) return 'full'
  waiting.add(taskId)
  queue = queue.then(async () => {
    try {
      await importTask(taskId, deps)
    } catch (err) {
      // Todoist could not be reached, so the task is still open there
      const reason = err instanceof TodoistError ? err.message : err instanceof Error ? err.name : 'unknown error'
      console.error(`YouTube import for Todoist task ${taskId} failed: ${reason}`)
    }
    waiting.delete(taskId)
    await deps.sleep(PAUSE_MS)
  })
  return 'queued'
}

/** For tests: resolves when every queued task is done. */
export const queueDone = () => queue
