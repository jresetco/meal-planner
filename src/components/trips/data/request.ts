/**
 * Every call to the server goes through `request`, and expected failures are
 * returned instead of thrown.
 *
 * Changes to list items that get no answer are kept and sent again by
 * `offline/outbox.ts`. Without a connection all other calls fail.
 */

import { noteAnswer, noteRequest, noteWell } from './connection'

export type ApiFailure =
  | { ok: false; reason: 'not_found' | 'validation' | 'wrong_status' | 'reopen_refused' | 'changed_elsewhere'; message: string }
  /** Load the trip again and ask again what becomes of its unbought items. */
  | { ok: false; reason: 'leftovers_changed'; message: string }
  /** `lineIds` are the lines to fix. */
  | { ok: false; reason: 'not_buildable'; message: string; lineIds: string[] }
  /** Ask, then build again with `confirmFinishActive`. */
  | { ok: false; reason: 'needs_confirmation'; message: string; activeTrip: { id: string; label: string | null } }
  /** The session ended. */
  | { ok: false; reason: 'unauthorized'; message: string }
  /** No answer: offline, or it took too long. */
  | { ok: false; reason: 'network'; message: string }
  /** The server failed, or its answer made no sense. Trying again later can help. */
  | { ok: false; reason: 'server'; message: string }

export type ApiResult<T> = { ok: true; data: T } | ApiFailure

export type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

// Matching and building wait for the AI, which can take a while.
const TIMEOUT_MS = 120_000
/** For what the server does at once. A phone in a store often holds a dead connection. */
export const QUICK = { timeoutMs: 10_000 }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Those say to come back later. */
const LATER = [408, 425, 429]

/** The failure for an error response. Older endpoints send no `reason`, so the status decides. */
export function readFailure(status: number, body: unknown): ApiFailure {
  const details = isObject(body) ? body : {}
  const message = typeof details.error === 'string' ? details.error : 'Something went wrong'
  const { reason } = details

  if (reason === 'not_buildable' && Array.isArray(details.lineIds)) {
    return { ok: false, reason, message, lineIds: details.lineIds.map(String) }
  }
  if (reason === 'needs_confirmation' && isObject(details.activeTrip)) {
    const { id, label } = details.activeTrip
    return { ok: false, reason, message, activeTrip: { id: String(id), label: typeof label === 'string' ? label : null } }
  }
  if (
    reason === 'not_found' || reason === 'validation' || reason === 'wrong_status' || reason === 'reopen_refused' ||
    reason === 'changed_elsewhere' || reason === 'leftovers_changed'
  ) {
    return { ok: false, reason, message }
  }
  if (status === 401) return { ok: false, reason: 'unauthorized', message: 'You are signed out. Sign in again to continue.' }
  if (LATER.includes(status)) return { ok: false, reason: 'server', message }
  if (status === 404) return { ok: false, reason: 'not_found', message }
  if (status === 400) return { ok: false, reason: 'validation', message }
  return { ok: false, reason: 'server', message }
}

export async function request<T>(
  method: Method,
  path: string,
  body?: unknown,
  { signal, timeoutMs = TIMEOUT_MS }: {
    /** Ends the request early; it then counts as unanswered. Replaces the time limit. */
    signal?: AbortSignal
    timeoutMs?: number
  } = {}
): Promise<ApiResult<T>> {
  // The poller, which brings its own signal, does its own counting of lost answers.
  if (!signal) noteRequest()
  let response: Response
  let text: string
  try {
    response = await fetch(path, {
      method,
      cache: 'no-store',
      signal: signal ?? AbortSignal.timeout(timeoutMs),
      ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    text = await response.text()
    noteAnswer()
  } catch {
    return { ok: false, reason: 'network', message: "Couldn't reach the server. Check your connection and try again." }
  }

  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    // Not from this app, which always answers with JSON: a proxy, or the sign-in page of a store's wifi.
    return readFailure(500, null)
  }
  if (response.status < 500) noteWell()
  return response.ok ? { ok: true, data: json as T } : readFailure(response.status, json)
}
