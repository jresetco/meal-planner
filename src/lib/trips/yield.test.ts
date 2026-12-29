import { describe, expect, it } from 'vitest'
import { parseYield, writtenYieldFor } from './yield'

describe('parseYield', () => {
  it.each([
    ['4', 4],
    ['Serves 4', 4],
    ['4 servings', 4],
    ['Makes 6-8', 6],
    ['Makes 6–8 servings', 6],
    ['4 to 6', 4],
    ['Yield: 24 cookies', 24],
    ['9x13 pan, serves 8', 8],
    ['30 minutes, serves 4', 4],
    ['1 (9-inch) pie, 8 servings', 8],
    ['Makes 1 pie, 8 servings', 8],
    ['4-6 servings', 4],
    ['4 large servings', 4],
    ['makes 6', 6],
    ['yield: 8', 8],
    ['Servings: 4', 4],
    ['Serves about 10', 10],
    ['Feeds 5 people', 5],
    ['1/2 batch, serves 3', 3],
  ])('reads %j as %d', (text, expected) => {
    expect(parseYield(text)).toBe(expected)
  })

  it.each([[''], ['   '], [null], [undefined], ['serves a crowd'], ['0'], ['1/2 cup'], ['1.5 cups'], ['2024'], ['8 x 8 pan'], ['One 9-inch pie, 8 slices'], ['30 minutes'], ['Makes 2 dozen'], ['Makes 1 1/2 cups']])(
    'returns null for %j',
    text => expect(parseYield(text)).toBeNull()
  )
})

describe('writtenYieldFor', () => {
  it('reads the yield text of Paprika recipes, ignoring the stored default', () => {
    expect(writtenYieldFor({ source: 'PAPRIKA', yieldText: 'Serves 6', servings: 2 })).toBe(6)
    expect(writtenYieldFor({ source: 'PAPRIKA', yieldText: null, servings: 2 })).toBeNull()
    expect(writtenYieldFor({ source: 'PAPRIKA', yieldText: 'a crowd', servings: 2 })).toBeNull()
  })

  it.each(['CUSTOM', 'AI_DISCOVERED', 'WEB_IMPORT'] as const)('uses the stored servings of %s recipes', source => {
    expect(writtenYieldFor({ source, yieldText: null, servings: 4 })).toBe(4)
  })
})
