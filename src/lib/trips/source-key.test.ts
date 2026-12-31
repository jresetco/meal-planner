import { describe, expect, it } from 'vitest'
import { foodSourceKey, rowFoods, sourceKeyName } from './source-key'

const none = new Map<string, string>()
const foods = (name: string, sourceKey: string | null, synonyms = none, unit: string | null = null) =>
  rowFoods({ name, sourceKey, unit }, synonyms)

describe('rowFoods', () => {
  it.each([
    ['garlic minced|count:clove', ['garlic']],
    ['garlic|count:none', ['garlic']],
    ['fresh lime wedge|count:none', ['lime']],
    ['salt and pepper|count:none', ['salt', 'black pepper']],
    ['garlic|food', ['garlic']],
  ])('reads %s as %j', (sourceKey, expected) => expect(foods('any name', sourceKey)).toEqual(expected))

  it('goes by the name of a row added by hand, and its unit', () => {
    expect(foods('Minced garlic', null)).toEqual(['garlic'])
    expect(foods('diced tomatoes', null, none, 'can')).toEqual(foods('canned diced tomatoes', null))
  })

  it('follows what the household merged', () => {
    const synonyms = new Map([['yellow onion', 'onion']])
    expect(foods('yellow onions', 'yellow onion|food', synonyms)).toEqual(['onion'])
    expect(foods('yellow onions', 'yellow onion|count:none', synonyms)).toEqual(['onion'])
  })
})

it('gives back the food of a key', () => expect(sourceKeyName(foodSourceKey('half | half'))).toBe('half | half'))
