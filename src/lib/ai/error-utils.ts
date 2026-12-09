/**
 * Classifies an AI SDK / provider error into a stable code + a user-safe message.
 *
 * Why this exists: the meal-plan generation route used to collapse every failure
 * into a generic "Failed to generate plan", which hid an OpenAI `insufficient_quota`
 * (HTTP 429 — the account ran out of credits/billing) behind a message that looked
 * like a code or data bug. This walks the error graph the AI SDK produces
 * (RetryError -> lastError -> APICallError, plus `cause` and `errors[]`) and
 * surfaces the real category so the operator can act on it.
 *
 * Secret-safe: every returned `message` is a static string. Provider response
 * bodies are only INSPECTED to classify; they are never echoed to the client.
 */

export type ProviderErrorCode =
  | 'AI_QUOTA_EXCEEDED'
  | 'AI_RATE_LIMITED'
  | 'AI_AUTH'
  | 'AI_PERMISSION'
  | 'AI_BAD_MODEL'
  | 'AI_UNKNOWN'

export interface ProviderErrorInfo {
  code: ProviderErrorCode
  /** Safe to show to the end user. Contains no secrets. */
  message: string
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null
}

interface ErrorSignals {
  statusCode?: number
  text: string
}

// Walk `cause`, `lastError`, and `errors[]` to gather status codes + text blobs
// from every error-like object the AI SDK nests inside the top-level throw.
function collectSignals(error: unknown): ErrorSignals {
  const seen = new Set<unknown>()
  const queue: unknown[] = [error]
  let statusCode: number | undefined
  const textParts: string[] = []

  while (queue.length > 0) {
    const rec = asRecord(queue.shift())
    if (!rec || seen.has(rec)) continue
    seen.add(rec)

    if (statusCode === undefined && typeof rec.statusCode === 'number') {
      statusCode = rec.statusCode
    }
    for (const key of ['message', 'responseBody', 'name'] as const) {
      if (typeof rec[key] === 'string') textParts.push(rec[key] as string)
    }
    if (rec.data !== undefined) {
      try {
        textParts.push(JSON.stringify(rec.data))
      } catch {
        /* ignore unstringifiable data */
      }
    }
    for (const key of ['cause', 'lastError'] as const) {
      if (rec[key] !== undefined) queue.push(rec[key])
    }
    if (Array.isArray(rec.errors)) {
      for (const nested of rec.errors) queue.push(nested)
    }
  }

  return { statusCode, text: textParts.join(' ').toLowerCase() }
}

export function describeProviderError(error: unknown): ProviderErrorInfo {
  const { statusCode, text } = collectSignals(error)

  // Quota / billing: OpenAI returns 429 `insufficient_quota` when the account is
  // out of credits; Anthropic says "credit balance is too low". This is distinct
  // from ordinary rate limiting and needs a billing action, not a retry.
  const looksLikeQuota =
    text.includes('insufficient_quota') ||
    text.includes('exceeded your current quota') ||
    text.includes('credit balance is too low') ||
    (statusCode === 429 && text.includes('billing'))
  if (looksLikeQuota) {
    return {
      code: 'AI_QUOTA_EXCEEDED',
      message:
        'The AI provider account is out of quota. Add credits or check the provider plan/billing, then try again.',
    }
  }

  if (statusCode === 429) {
    return {
      code: 'AI_RATE_LIMITED',
      message:
        'The AI provider is temporarily rate-limiting requests. Wait a moment and try again.',
    }
  }
  if (statusCode === 401) {
    return {
      code: 'AI_AUTH',
      message:
        'AI provider authentication failed. The API key may be missing, invalid, or revoked.',
    }
  }
  if (statusCode === 403) {
    return {
      code: 'AI_PERMISSION',
      message:
        'The AI provider denied access. The API key may lack permission for the configured model.',
    }
  }
  if (
    statusCode === 404 ||
    text.includes('model_not_found') ||
    text.includes('does not exist')
  ) {
    return {
      code: 'AI_BAD_MODEL',
      message:
        'The configured AI model is unavailable. Check the model name set for this provider.',
    }
  }

  return {
    code: 'AI_UNKNOWN',
    message: 'The AI service could not generate a plan right now. Please try again.',
  }
}
