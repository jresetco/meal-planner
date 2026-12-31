import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { defaultDeps } from '@/lib/recipe-import/default-deps'
import { ImportTimeoutError, importVideo, PaprikaImportError } from '@/lib/recipe-import/import-video'
import { parseVideoId, VideoUnavailableError } from '@/lib/recipe-import/youtube'

/**
 * POST { url, dryRun?, force? } with the header x-import-key.
 *
 * Called by Make.com and the youtube-recipe-import skill, which have no login cookie, so
 * middleware.ts lets this one path through and the key is checked here. The key opens nothing else.
 */

const MAX_BODY_CHARS = 10_000

/** Videos being imported now. The app runs as one process, so memory is enough. */
const running = new Set<string>()

/** Limits what a leaked key could cost. Starts over when the app restarts. */
const DAILY_LIMIT = 100
let today = { date: '', count: 0 }

const fail = (status: number, code: string, error: string) => NextResponse.json({ code, error }, { status })

function sameKey(given: string, expected: string): boolean {
  const digest = (text: string) => createHash('sha256').update(text).digest()
  return timingSafeEqual(digest(given), digest(expected))
}

export async function POST(request: Request) {
  const expected = process.env.IMPORT_API_KEY
  if (!expected) return fail(503, 'IMPORT_NOT_CONFIGURED', 'IMPORT_API_KEY is not set on the server')
  if (!sameKey(request.headers.get('x-import-key') ?? '', expected)) {
    return fail(401, 'IMPORT_KEY_INVALID', 'The import key is missing or wrong')
  }

  if (Number(request.headers.get('content-length')) > MAX_BODY_CHARS * 4) return fail(400, 'BAD_REQUEST', 'The request is too large')

  let body: { url?: unknown; dryRun?: unknown; force?: unknown } | null = null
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
  const videoId = typeof body.url === 'string' ? parseVideoId(body.url) : null
  if (!videoId) return fail(400, 'BAD_LINK', 'No YouTube link was found in "url"')

  if (running.has(videoId)) return fail(409, 'IMPORT_IN_PROGRESS', 'This video is already being imported')
  // Several writers at once can make Paprika throttle the app
  if (running.size) return fail(409, 'IMPORT_BUSY', 'Another video is being imported. Try again in a few minutes')
  const date = new Date().toISOString().slice(0, 10)
  if (today.date !== date) today = { date, count: 0 }
  if (++today.count > DAILY_LIMIT) return fail(429, 'DAILY_LIMIT', `Only ${DAILY_LIMIT} imports are allowed per day`)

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
