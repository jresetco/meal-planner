import { describe, expect, it } from 'vitest'
import { MockLanguageModelV3 } from 'ai/test'
import { createClassifier } from './classify'

function fakeModel(answer: unknown) {
  return new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [{ type: 'text', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  })
}

const salmon = { name: ' Salmon ', quantity: 1, unit: 'Pounds', optional: false }

describe('createClassifier', () => {
  it('maps a simple meal, with canonical units and store sections', async () => {
    const model = fakeModel({
      kind: 'SIMPLE_MEAL', name: 'Salmon and broccoli', servings: 2,
      ingredients: [salmon, { name: 'broccoli', quantity: 0, unit: null, optional: true }],
    })
    expect(await createClassifier(model)('salmon, broccoli')).toEqual({
      kind: 'SIMPLE_MEAL', name: 'Salmon and broccoli', servings: 2,
      ingredients: [
        { name: 'Salmon', quantity: 1, unit: 'lb', section: 'FROZEN_FISH', optional: false },
        { name: 'broccoli', quantity: null, unit: null, section: 'PRODUCE', optional: true },
      ],
    })
    expect(JSON.stringify(model.doGenerateCalls[0].prompt)).toContain('salmon, broccoli')
  })

  it('falls back to the pasted line and two servings', async () => {
    const model = fakeModel({ kind: 'SIMPLE_MEAL', name: null, servings: null, ingredients: [salmon] })
    expect(await createClassifier(model)('salmon night')).toMatchObject({ name: 'salmon night', servings: 2 })
  })

  it('returns UNRESOLVED for a real recipe, or a meal without ingredients', async () => {
    const none = { name: null, servings: null, ingredients: [] }
    expect(await createClassifier(fakeModel({ kind: 'UNRESOLVED', ...none }))('Beef Wellington')).toEqual({ kind: 'UNRESOLVED' })
    expect(await createClassifier(fakeModel({ kind: 'SIMPLE_MEAL', ...none }))('dinner')).toEqual({ kind: 'UNRESOLVED' })
  })

  it('rejects when the model returns something unusable', async () => {
    await expect(createClassifier(fakeModel('not json'))('tacos')).rejects.toThrow()
  })
})
