// The AI calls as the installed SDK makes them, answered by the local stub. Shows
// that the stub's answers pass the app's schemas and what happens without a key.
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest'
import { createOpenAI } from '@ai-sdk/openai'
import { CORRECTIONS } from '../../../e2e/support/ai-answers'
import { aiStubClient, startAiStub, type AiStub, type AiStubClient } from '../../../e2e/support/ai-stub'
import { createIngredientNormalizer } from './ai-normalize'
import { createStructurer } from './ai-structure'
import { createClassifier } from './classify'
import { REAL_LIST } from './fixture'
import { createAiHelpers } from './http'
import { parseIngredientLine } from './ingredients'
import { outlineFromRoles, parseOutline, readOutline, splitLines } from './parse-lines'

let stub: AiStub
let client: AiStubClient
const model = () => createOpenAI({ baseURL: `${stub.url}/v1`, apiKey: 'test-key' })('gpt-4o-mini')

beforeAll(async () => {
  stub = await startAiStub(0)
  client = aiStubClient(stub.url)
})
beforeEach(() => client.reset())
afterAll(() => stub.close())

describe('the AI stub', () => {
  it('drafts simple meals it knows and leaves other lines unresolved', async () => {
    const classify = createClassifier(model())
    expect(await classify('Taco night')).toMatchObject({ kind: 'SIMPLE_MEAL', name: 'Taco Night', servings: 2 })
    expect(await classify('salmon, rice, broccoli')).toMatchObject({
      kind: 'SIMPLE_MEAL', ingredients: [{ name: 'salmon' }, { name: 'rice' }, { name: 'broccoli' }],
    })
    expect(await classify('Mystery Dish')).toEqual({ kind: 'UNRESOLVED' })
    expect((await client.requests()).map(r => [r.call, r.model, r.status])).toEqual(
      Array(3).fill(['classify', 'gpt-4o-mini', 200])
    )
  })

  it('normalizes ingredient lines one to one', async () => {
    const lines = ['2 lb boneless, skinless Chicken Breasts', '3 cloves garlic, minced', '1 bunch cilantro (optional)']
    const result = await createIngredientNormalizer(model())(lines)
    expect(result).toEqual(lines.map(line => {
      const parsed = parseIngredientLine(line)!
      return { ...parsed, name: parsed.name.toLowerCase() }
    }))
  })

  it('structures the real list like the parser does, with spelling corrected', async () => {
    const lines = splitLines(REAL_LIST)
    const corrected = Object.entries(CORRECTIONS).reduce(
      (json, [wrong, right]) => json.replaceAll(JSON.stringify(wrong), JSON.stringify(right)),
      JSON.stringify(parseOutline(REAL_LIST))
    )
    expect(outlineFromRoles(lines, await createStructurer(model())(lines))).toEqual(JSON.parse(corrected))
  })

  it('structures inline items, bullets and groups like the parser does', async () => {
    const pasted = 'Tacos: beef, salsa\nSoup\n- carrots\n- Paprika recipe\n\nExtras: soap, foil\nCostco\nmilk\n\nPad Thai'
    const lines = splitLines(pasted)
    expect(outlineFromRoles(lines, await createStructurer(model())(lines))).toEqual(parseOutline(pasted))
  })

  it('refuses calls it does not know', async () => {
    const response = await fetch(`${stub.url}/v1/responses`, {
      method: 'POST', headers: { authorization: 'Bearer test-key' }, body: '{}',
    })
    expect(response.status).toBe(400)
    expect(await client.requests()).toMatchObject([{ call: 'unknown', status: 400 }])
  })
})

describe('without a valid key', () => {
  it('a paste falls back to the parser', async () => {
    await client.setMode('no_key')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await readOutline(REAL_LIST, createStructurer(model()))).toEqual(parseOutline(REAL_LIST))
    expect(log).toHaveBeenCalledOnce()
    log.mockRestore()
    // Refused once, not retried.
    expect(await client.requests()).toMatchObject([{ call: 'structure', status: 401 }])
  })

  it('an empty key is refused too', async () => {
    const noKey = createOpenAI({ baseURL: `${stub.url}/v1`, apiKey: '' })('gpt-4o-mini')
    await expect(createClassifier(noKey)('Taco night')).rejects.toThrow('Incorrect API key')
  })
})

it('the helpers the routes use reach the stub of this run', async () => {
  const { classify } = createAiHelpers()
  expect(await classify!('Grilled cheese')).toMatchObject({ kind: 'SIMPLE_MEAL' })
  expect(inject('aiStubUrl')).toContain('127.0.0.1')
})
