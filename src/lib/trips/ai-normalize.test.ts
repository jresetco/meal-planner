import { describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV3 } from 'ai/test'
import { createIngredientNormalizer } from './ai-normalize'
import { normalizeIngredients } from './ingredients'

function fakeModel(items: unknown[]) {
  return new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [{ type: 'text', text: JSON.stringify({ items }) }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  })
}

const salmon = { line: 1, name: ' salmon ', quantity: 1, unit: 'Pounds', optional: false, section: 'FROZEN_FISH' }
const broccoli = { line: 2, name: 'broccoli', quantity: 0, unit: null, optional: true, section: 'OTHER' }

describe('createIngredientNormalizer', () => {
  it('returns one entry per line in line order, with canonical units and sections', async () => {
    const model = fakeModel([broccoli, salmon])
    expect(await createIngredientNormalizer(model)(['1 pound salmon', 'broccoli (optional)'])).toEqual([
      { name: 'salmon', quantity: 1, unit: 'lb', section: 'FROZEN_FISH', optional: false },
      { name: 'broccoli', quantity: null, unit: null, section: 'PRODUCE', optional: true },
    ])
    expect(JSON.stringify(model.doGenerateCalls[0].prompt)).toContain('1 pound salmon')
  })

  it('puts canned food with the cans, and the fresh kind with the produce', async () => {
    const tomatoes = { ...broccoli, name: 'diced tomatoes', quantity: 2, optional: false }
    const model = fakeModel([{ ...tomatoes, line: 1, unit: 'cans' }, { ...tomatoes, line: 2, unit: 'cups' }])
    expect((await createIngredientNormalizer(model)(['2 cans diced tomatoes', '2 cups diced tomatoes'])).map(({ section }) => section))
      .toEqual(['PASTA_CANNED', 'PRODUCE'])
  })

  it('does not call the model without lines', async () => {
    const model = fakeModel([])
    expect(await createIngredientNormalizer(model)([])).toEqual([])
    expect(model.doGenerateCalls).toHaveLength(0)
  })

  it.each([
    ['a missing line', [salmon]],
    ['an extra entry', [salmon, broccoli, { ...salmon, line: 3 }]],
    ['a repeated line', [salmon, { ...broccoli, line: 1 }]],
    ['an empty name', [salmon, { ...broccoli, name: ' ' }]],
  ])('rejects %s, so the parser is used', async (_case, items) => {
    const aiNormalize = createIngredientNormalizer(fakeModel(items))
    await expect(aiNormalize(['1 pound salmon', 'broccoli'])).rejects.toThrow()

    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    const raw = [{ name: '1 pound salmon' }, { name: 'broccoli' }]
    expect(await normalizeIngredients(raw, { aiNormalize })).toMatchObject({ source: 'parser', cacheable: false })
  })
})
