import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { defaultDeps } from '@/lib/recipe-import/default-deps'
import { DAILY_LIMIT, running, takeDailySlot } from '@/lib/recipe-import/import-gate'
import { ImportTimeoutError, importVideo, PaprikaImportError } from '@/lib/recipe-import/import-video'
import { isTaskId, queueTask, todoistClient } from '@/lib/recipe-import/todoist'
import { parseVideoId, VideoUnavailableError } from '@/lib/recipe-import/youtube'

/**
 * POST { url, dryRun?, force? } with the header x-import-key. Answers when the import is done.
 * POST { todoistTaskId } queues the import of the link in that task and answers at once with 202;
 * the outcome shows up in Todoist (see todoist.ts).
 *
 * Called by Make.com and the youtube-recipe-import skill, which have no login cookie, so
 * middleware.ts lets this one path through and the key is checked here. The key opens nothing else.
 */

const MAX_BODY_CHARS = 10_000

const fail = (status: number, code: string, error: string) => NextResponse.json({ code, error }, { status })

function sameKey(given: string, expected: string): boolean {
  const digest = (text: string) => createHash('sha256').update(text).digest()
  return timingSafeEqual(digest(given), digest(expected))
}

function queueTodoistTask({ todoistTaskId, ...others }: { todoistTaskId?: unknown }) {
  if (!isTaskId(todoistTaskId) || Object.keys(others).length) {
    return fail(400, 'BAD_REQUEST', 'todoistTaskId must be the id of a Todoist task, sent without other options')
  }
  const token = process.env.TODOIST_API_TOKEN
  if (!token) return fail(503, 'TODOIST_NOT_CONFIGURED', 'TODOIST_API_TOKEN is not set on the server')
  const status = queueTask(todoistTaskId, {
    todoist: todoistClient(token),
    importVideo: (videoId) => importVideo(videoId, {}, defaultDeps()),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  })
  if (status === 'full') return fail(429, 'QUEUE_FULL', 'Too many imports are waiting. Try again later')
  return NextResponse.json({ status }, { status: 202 })
}

export async function POST(request: Request) {
  const expected = process.env.IMPORT_API_KEY
  if (!expected) return fail(503, 'IMPORT_NOT_CONFIGURED', 'IMPORT_API_KEY is not set on the server')
  if (!sameKey(request.headers.get('x-import-key') ?? '', expected)) {
    return fail(401, 'IMPORT_KEY_INVALID', 'The import key is missing or wrong')
  }

  if (Number(request.headers.get('content-length')) > MAX_BODY_CHARS * 4) return fail(400, 'BAD_REQUEST', 'The request is too large')

  let body: { url?: unknown; dryRun?: unknown; force?: unknown; todoistTaskId?: unknown } | null = null
  try {
    const text = await request.text()
    if (text.length <= MAX_BODY_CHARS) body = JSON.parse(text)
  } catch {
    // reported below
  }
  // A misspelled or quoted option must not turn a preview into a real import
  const isFlag = (value: unknown) => value === undefined || typeof value === 'boolean'
  if (!body || typeof body !== 'object' || !isFlag(body.dryRun) || !isFlag(body.force)) {
    return fail(400, 'BAD_REQUEST', 'Send JSON such as {"url": "..."}; dryRun and force must be true or false')
  }
  if (body.todoistTaskId !== undefined) return queueTodoistTask(body)

  const videoId = typeof body.url === 'string' ? parseVideoId(body.url) : null
  if (!videoId) return fail(400, 'BAD_LINK', 'No YouTube link was found in "url"')

  if (running.has(videoId)) return fail(409, 'IMPORT_IN_PROGRESS', 'This video is already being imported')
  // Several writers at once can make Paprika throttle the app
  if (running.size) return fail(409, 'IMPORT_BUSY', 'Another video is being imported. Try again in a few minutes')
  if (!takeDailySlot()) return fail(429, 'DAILY_LIMIT', `Only ${DAILY_LIMIT} imports are allowed per day`)

  running.add(videoId)
  try {
    const result = await importVideo(videoId, { dryRun: body.dryRun === true, force: body.force === true }, defaultDeps())
    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof VideoUnavailableError) return fail(404, 'VIDEO_UNAVAILABLE', err.message)
    if (err instanceof PaprikaImportError) {
      console.error(`YouTube import ${videoId}: ${err.message}`)
      return fail(502, 'PAPRIKA_FAILED', err.message)
    }
    if (err instanceof ImportTimeoutError) return fail(504, 'IMPORT_TIMEOUT', err.message)
    // Only the type: messages from libraries can quote keys or addresses
    console.error(`YouTube import ${videoId} failed: ${err instanceof Error ? err.name : 'unknown error'}`)
    return fail(500, 'IMPORT_FAILED', 'The import failed. Check Paprika before sending the video again')
  } finally {
    running.delete(videoId)
  }
}
