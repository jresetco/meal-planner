import { describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV3 } from 'ai/test'
import { createStructurer } from './ai-structure'
import { parseOutline, readOutline } from './parse-lines'

function fakeModel(answer: unknown) {
  return new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [{ type: 'text', text: JSON.stringify(answer) }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  })
}

const tacos = { line: 1, kind: 'MEAL', parent: null, name: 'Tacos', hint: null, items: [] }
const beef = { line: 2, kind: 'ITEM', parent: 1, name: 'Ground beef', hint: null, items: [] }

describe('createStructurer', () => {
  it('sends the numbered lines and returns their roles', async () => {
    const model = fakeModel({ lines: [tacos, beef] })
    expect(await createStructurer(model)(['Tacos', '\tGruond beef', ''])).toEqual([tacos, beef])
    const prompt = JSON.stringify(model.doGenerateCalls[0].prompt)
    expect(prompt).toContain('Gruond beef')
    expect(prompt).toContain('(blank line)')
  })

  it('feeds readOutline, which uses the parser when lines are missing or the answer is unusable', async () => {
    const pasted = 'Tacos\n\tGruond beef'
    expect((await readOutline(pasted, createStructurer(fakeModel({ lines: [tacos, beef] })))).meals[0].items)
      .toEqual(['Ground beef'])
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const answer of [{ lines: [tacos] }, { nope: true }]) {
      expect(await readOutline(pasted, createStructurer(fakeModel(answer)))).toEqual(parseOutline(pasted))
    }
  })
})
