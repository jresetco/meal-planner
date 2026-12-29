import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV3 } from 'ai/test'
import { CALL_TIMEOUT_MS, createAiBudget, MAX_AT_ONCE, REQUEST_BUDGET_MS } from './ai-budget'
import { createIngredientNormalizer } from './ai-normalize'
import { createStructurer } from './ai-structure'
import { createClassifier } from './classify'
import { normalizeIngredients } from './ingredients'
import { parseOutline, readOutline } from './parse-lines'

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.useRealTimers())

const never = () => new Promise<never>(() => {})
const outcome = (promise: Promise<unknown>) => {
  const seen = { settled: false }
  promise.then(() => { seen.settled = true }, () => { seen.settled = true })
  return seen
}

describe('createAiBudget', () => {
  it('ends a call that never answers after its limit, and aborts it', async () => {
    const { run, hasFailed } = createAiBudget()
    let signal: AbortSignal | undefined
    const seen = outcome(run(({ abortSignal }) => {
      signal = abortSignal
      return never()
    }))
    await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS - 1)
    expect([seen.settled, signal?.aborted, hasFailed()]).toEqual([false, false, false])
    await vi.advanceTimersByTimeAsync(1)
    expect([seen.settled, signal?.aborted, hasFailed()]).toEqual([true, true, true])
  })

  it('ends every call when the budget of the request is used up, and starts none after that', async () => {
    const { run } = createAiBudget()
    const calls = Array.from({ length: MAX_AT_ONCE * 5 }, () => outcome(run(never)))
    await vi.advanceTimersByTimeAsync(REQUEST_BUDGET_MS)
    expect(calls.every(call => call.settled)).toBe(true)

    const late = vi.fn(never)
    await expect(run(late)).rejects.toThrow()
    expect(late).not.toHaveBeenCalled()
  })

  it('runs calls at the same time, up to a limit', async () => {
    const { run, hasFailed } = createAiBudget()
    let running = 0
    let most = 0
    await Promise.all([
      ...Array.from({ length: MAX_AT_ONCE * 2 + 1 }, () => run(async () => {
        most = Math.max(most, ++running)
        await new Promise(resolve => setTimeout(resolve, 1000))
        running--
      })),
      vi.advanceTimersByTimeAsync(3000),
    ])
    expect(most).toBe(MAX_AT_ONCE)
    expect(hasFailed()).toBe(false)
  })
})

describe('with a model that never answers', () => {
  const model = () => new MockLanguageModelV3({ doGenerate: never })

  it('a paste is read by the parser, ingredients too, and a line stays unresolved', async () => {
    const pasted = 'Tacos\n\tground beef'
    const outline = readOutline(pasted, createStructurer(model()))
    const ingredients = normalizeIngredients([{ name: '2 lb beef' }], { aiNormalize: createIngredientNormalizer(model()) })
    const meal = expect(createClassifier(model())('Tacos')).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS)
    expect(await outline).toEqual(parseOutline(pasted))
    expect(await ingredients).toMatchObject({ source: 'parser', ingredients: [{ name: 'beef' }] })
    await meal
  })
})

it('an unusable answer counts as a failure', async () => {
  const { run, hasFailed } = createAiBudget()
  const model = new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [{ type: 'text', text: '{"lines":[]}' }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  })
  await readOutline('Tacos', createStructurer(model, run))
  expect(hasFailed()).toBe(true)
})
