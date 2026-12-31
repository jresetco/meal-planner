/** What the trip API routes share: responses, body parsing and the AI helpers. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getSimpleModel } from '@/lib/ai/provider'
import { logger, logValidationFailure } from '@/lib/logger'
import { createAiBudget } from './ai-budget'
import { createIngredientNormalizer } from './ai-normalize'
import { createStructurer } from './ai-structure'
import { createClassifier } from './classify'
import { LEFTOVER_CHOICES } from './leftovers'
import type { AiHelpers, Failure, Result } from './service/common'

const FAILURE_STATUS: Record<Failure['reason'], number> = {
  not_found: 404,
  validation: 400,
  wrong_status: 409,
  reopen_refused: 409,
  not_buildable: 422,
  needs_confirmation: 409,
  changed_elsewhere: 409,
  leftovers_changed: 409,
}

const ItemAmountSchema = {
  quantity: z.number().nullable(),
  unit: z.string().max(50).nullable(),
}

/** The choices for the unbought items of a trip that is being finished. */
export const LeftoversSchema = z.array(z.strictObject({
  itemId: z.string().min(1).max(100),
  choice: z.enum(LEFTOVER_CHOICES),
  // As the user saw them. Not used to change the item.
  name: z.string().max(1000),
  ...ItemAmountSchema,
  shown: z.strictObject(ItemAmountSchema).optional(),
})).max(1000)

/** Made by the device; see `Settlement`. */
export const FinishIdSchema = z.string().min(1).max(100).optional()

export const unauthorized =() => NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

export const invalidInput = () => NextResponse.json({ error: 'Invalid input' }, { status: 400 })

export function failureResponse(failure: Failure) {
  const { message, ...details } = failure
  // `details` is the reason plus, where there is one, `lineIds` or `activeTrip`.
  return NextResponse.json(
    { error: message, ...details, ok: undefined },
    { status: FAILURE_STATUS[failure.reason] }
  )
}

/** A service result as a response. Results without data answer `{ success: true }`. */
export function resultResponse<T>(result: Result<T>, status = 200) {
  if (!result.ok) return failureResponse(result)
  return NextResponse.json(result.data ?? { success: true }, { status })
}

/** A trip as a response, with `aiFailed: true` when the AI couldn't help with this request. */
export function tripResponse<T extends object>(result: Result<T>, ai: AiHelpers, status = 200) {
  if (!result.ok || !ai.hasFailed?.()) return resultResponse(result, status)
  return NextResponse.json({ ...result.data, aiFailed: true }, { status })
}

export function serverError(route: string, error: unknown) {
  logger.error('api_error', { route, err: error })
  return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
}

/** The request's JSON body checked against `schema`, or the 400 to answer with. */
export async function readBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  route: string
): Promise<{ data: T; response?: never } | { data?: never; response: NextResponse }> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    logger.warn('validation_failed', { route, issues: [{ message: 'Body is not JSON' }] })
    return { response: invalidInput() }
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    logValidationFailure(route, parsed.error)
    return { response: invalidInput() }
  }
  return { data: parsed.data }
}

/**
 * AI helpers for one request, which share its time for AI calls: create them
 * when the request arrives. Without them the service uses its deterministic paths.
 */
export function createAiHelpers(): AiHelpers {
  try {
    const model = getSimpleModel()
    const { run, hasFailed } = createAiBudget()
    return {
      classify: createClassifier(model, run),
      aiNormalize: createIngredientNormalizer(model, run),
      aiStructure: createStructurer(model, run),
      hasFailed,
    }
  } catch (error) {
    logger.warn('ai_unavailable', { err: error })
    return { hasFailed: () => true }
  }
}
