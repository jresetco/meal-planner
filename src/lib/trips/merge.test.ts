import { describe, expect, it } from 'vitest'
import { mergeContributions, recurringContribution, type MergeOptions } from './merge'
import type { NormalizedIngredient } from './types'

const ing = (name: string, quantity: number | null, unit: string | null = null, extra: Partial<NormalizedIngredient> = {}): NormalizedIngredient =>
  ({ name, quantity, unit, section: 'OTHER', optional: false, ...extra })

const merge = (recipes: Record<string, NormalizedIngredient[]>, opts: Partial<MergeOptions> = {}) =>
  mergeContributions(
    Object.entries(recipes).map(([recipeName, ingredients]) => ({ recipeName, origin: 'RECIPE' as const, ingredients })),
    { synonyms: new Map(), sectionOverrides: new Map(), ...opts }
  )

describe('mergeContributions', () => {
  it('adds the same ingredient across recipes, ignoring case and plurals', () => {
    expect(merge({ Soup: [ing('Carrots', 2)], Stew: [ing('carrot', 3)] })).toEqual([{
      origin: 'RECIPE',
      sourceKey: 'carrot|count:none', name: 'Carrots', quantity: 5, unit: null,
      section: 'OTHER', mealNames: ['Soup', 'Stew'], isOptional: false,
    }])
  })

  it('converts units within a family before adding', () => {
    expect(merge({ A: [ing('beef', 8, 'oz')], B: [ing('beef', 1, 'lb')] }))
      .toMatchObject([{ sourceKey: 'beef|weight', quantity: 1.5, unit: 'lb' }])
    expect(merge({ A: [ing('milk', 0.25, 'cup')], B: [ing('milk', 4, 'tbsp')] }))
      .toMatchObject([{ sourceKey: 'milk|volume', quantity: 0.5, unit: 'cup' }])
  })

  it('rounds counted totals up after adding, but not volumes or weights', () => {
    expect(merge({ A: [ing('beans', 1.5, 'can')], B: [ing('beans', 1.75, 'can')] })).toMatchObject([{ quantity: 4, unit: 'can' }])
    expect(merge({ A: [ing('lemon', 0.5)], B: [ing('lemon', 0.5)] })).toMatchObject([{ quantity: 1 }])
    expect(merge({ A: [ing('lemon', 0.5)] })).toMatchObject([{ quantity: 1, unit: null }])
    expect(merge({ A: [ing('rice', 1.5, 'cup'), ing('flour', 62.5, 'g')] }).map(i => i.quantity)).toEqual([1.5, 62.5])
  })

  it('keeps different unit families as separate items', () => {
    const items = merge({
      A: [ing('spinach', 2, 'cup')],
      B: [ing('spinach', 1, 'bunch')],
      C: [ing('spinach', 8, 'oz')],
      D: [ing('spinach', 1, 'bag')],
      E: [ing('spinach', 1)],
    })
    expect(items.map(i => i.sourceKey)).toEqual([
      'spinach|volume', 'spinach|count:bunch', 'spinach|weight', 'spinach|count:bag', 'spinach|count:none',
    ])
  })

  it('keeps different ingredients separate', () => {
    expect(merge({ A: [ing('red onion', 1), ing('green onion', 1)] })).toHaveLength(2)
  })

  it('merges repeats within one recipe and lists the recipe once', () => {
    expect(merge({ A: [ing('butter', 1, 'tbsp'), ing('butter', 1, 'tbsp')] }))
      .toMatchObject([{ quantity: 2, unit: 'tbsp', mealNames: ['A'] }])
  })

  it('handles unknown amounts', () => {
    expect(merge({ A: [ing('salt', null)], B: [ing('salt', null)] })).toMatchObject([{ quantity: null }])
    expect(merge({ A: [ing('lime', null)], B: [ing('lime', 2)] })).toMatchObject([{ quantity: 2 }])
  })

  it('folds an ingredient without an amount into the item of the same name', () => {
    expect(merge({ A: [ing('olive oil', null)], B: [ing('Olive oil', 2, 'tbsp')] })).toMatchObject([
      { sourceKey: 'olive oil|volume', quantity: 2, unit: 'tbsp', mealNames: ['B', 'A'] },
    ])
    expect(merge({ A: [ing('salt', 1, 'tsp')], B: [ing('salt', null)] })).toMatchObject([
      { sourceKey: 'salt|volume', quantity: 1, unit: 'tsp', mealNames: ['A', 'B'] },
    ])
  })

  it('does not fold a counted ingredient or a different name', () => {
    expect(merge({ A: [ing('spinach', 1)], B: [ing('spinach', 2, 'cup')] })).toHaveLength(2)
    expect(merge({ A: [ing('oil', null)], B: [ing('olive oil', 2, 'tbsp')] })).toHaveLength(2)
  })

  it('is optional only when every use is optional', () => {
    const optional = { optional: true }
    expect(merge({ A: [ing('basil', 1, null, optional)], B: [ing('basil', 1, null, optional)] })[0].isOptional).toBe(true)
    expect(merge({ A: [ing('basil', 1, null, optional)], B: [ing('basil', 1)] })[0].isOptional).toBe(false)
  })

  it('applies synonyms before merging and re-derives the section', () => {
    const synonyms = new Map([['scallion', 'green onions']])
    expect(merge({ A: [ing('Scallions', 2)], B: [ing('green onions', 1, null, { section: 'PRODUCE' })] }, { synonyms }))
      .toMatchObject([{ sourceKey: 'green onion|count:none', name: 'green onions', quantity: 3, section: 'PRODUCE' }])
  })

  it('lets a section override win', () => {
    const sectionOverrides = new Map([['carrot', 'FROZEN' as const]])
    expect(merge({ A: [ing('Carrots', 1, null, { section: 'PRODUCE' })] }, { sectionOverrides })[0].section).toBe('FROZEN')
  })

  it('prefers a known section over OTHER', () => {
    expect(merge({ A: [ing('dill', 1)], B: [ing('dill', 1, null, { section: 'PRODUCE' })] })[0].section).toBe('PRODUCE')
  })

  it('gives the same key when a scaled amount changes the display unit', () => {
    const [small] = merge({ A: [ing('beef', 8, 'oz')] })
    const [large] = merge({ A: [ing('beef', 32, 'oz')] })
    expect([small.unit, large.unit]).toEqual(['oz', 'lb'])
    expect(small.sourceKey).toBe(large.sourceKey)
  })

  it('skips nameless ingredients and does not change its input', () => {
    const input = ing('Scallions', 2)
    expect(merge({ A: [ing('  ', 1), input] }, { synonyms: new Map([['scallion', 'green onions']]) })).toHaveLength(1)
    expect(input).toEqual(ing('Scallions', 2))
  })
})

describe('recurring buys in the merge', () => {
  const opts: MergeOptions = { synonyms: new Map(), sectionOverrides: new Map() }
  const quiche = { recipeName: 'Quiche', origin: 'RECIPE' as const, ingredients: [ing('Eggs', 4, null, { optional: true })] }
  const eggs = recurringContribution([{ name: 'egg', quantity: 18, unit: null, section: 'EGGS_DAIRY' }])

  it('adds to a recipe item, which stays RECIPE and becomes required', () => {
    expect(mergeContributions([quiche, eggs], opts)).toMatchObject([
      { origin: 'RECIPE', sourceKey: 'egg|count:none', quantity: 22, mealNames: ['Quiche', 'Recurring'], isOptional: false },
    ])
  })

  it('is its own RECURRING item, with the same key, when no recipe needs it', () => {
    expect(mergeContributions([eggs], opts)).toMatchObject([
      { origin: 'RECURRING', sourceKey: 'egg|count:none', quantity: 18, mealNames: ['Recurring'] },
    ])
  })

  it('stays separate when the units are incompatible', () => {
    const carton = recurringContribution([{ name: 'eggs', quantity: 1, unit: 'carton', section: 'EGGS_DAIRY' }])
    expect(mergeContributions([quiche, carton], opts).map(i => i.origin)).toEqual(['RECIPE', 'RECURRING'])
  })

  it('puts a buy from another store there, even when a recipe needs it too', () => {
    const buy = recurringContribution([{ name: 'eggs', quantity: 1, unit: null, section: 'COSTCO' }])
    const cake = { ...quiche, ingredients: [ing('eggs', 2, null, { section: 'EGGS_DAIRY' })] }
    expect(mergeContributions([cake, buy], opts)[0]).toMatchObject({ quantity: 3, section: 'COSTCO' })
  })

  it('keeps its own section through a synonym, unless there is an override', () => {
    const buy = recurringContribution([{ name: 'scallions', quantity: 1, unit: null, section: 'ASIAN_STORE' }])
    const synonyms = new Map([['scallion', 'green onions']])
    expect(mergeContributions([buy], { ...opts, synonyms })[0]).toMatchObject({ name: 'green onions', section: 'ASIAN_STORE' })
    const sectionOverrides = new Map([['green onion', 'PRODUCE' as const]])
    expect(mergeContributions([buy], { synonyms, sectionOverrides })[0].section).toBe('PRODUCE')
  })
})
