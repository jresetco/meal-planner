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
      sourceKey: 'carrot|food', name: 'Carrots', quantity: 5, unit: null,
      section: 'OTHER', mealNames: ['Soup', 'Stew'], isOptional: false,
      sources: [
        { recipe: 'Soup', name: 'Carrots', quantity: 2, unit: null }, { recipe: 'Stew', name: 'carrot', quantity: 3, unit: null },
      ],
    }])
  })

  it('converts units within a family before adding', () => {
    expect(merge({ A: [ing('beef', 8, 'oz')], B: [ing('beef', 1, 'lb')] }))
      .toMatchObject([{ sourceKey: 'beef|food', quantity: 1.5, unit: 'lb' }])
    expect(merge({ A: [ing('milk', 0.25, 'cup')], B: [ing('milk', 4, 'tbsp')] }))
      .toMatchObject([{ sourceKey: 'milk|food', quantity: 0.5, unit: 'cup' }])
  })

  it('rounds counted totals up after adding, but not volumes or weights', () => {
    expect(merge({ A: [ing('black beans', 1.5, 'can')], B: [ing('black beans', 1.75, 'can')] })).toMatchObject([{ quantity: 4, unit: 'can' }])
    expect(merge({ A: [ing('lemon', 0.5)], B: [ing('lemon', 0.5)] })).toMatchObject([{ quantity: 1 }])
    expect(merge({ A: [ing('lemon', 0.5)] })).toMatchObject([{ quantity: 1, unit: null }])
    expect(merge({ A: [ing('rice', 1.5, 'cup'), ing('flour', 62.5, 'g')] }).map(i => i.quantity)).toEqual([1.5, 62.5])
  })

  it('makes one item of amounts in different kinds of unit, and keeps them all', () => {
    const items = merge({
      A: [ing('spinach', 2, 'cup')],
      B: [ing('spinach', 1, 'bunch')],
      C: [ing('spinach', 8, 'oz')],
      D: [ing('spinach', 1, 'cup')],
      E: [ing('spinach', null)],
    })
    expect(items).toMatchObject([{ sourceKey: 'spinach|food', quantity: 3, unit: 'cup', mealNames: ['A', 'B', 'C', 'D', 'E'] }])
    expect(items[0].sources.map(({ quantity, unit }) => [quantity, unit]))
      .toEqual([[2, 'cup'], [1, 'bunch'], [8, 'oz'], [1, 'cup'], [null, null]])
  })

  it.each<[string, [string, number | null, string | null][]]>([
    ['garlic', [['garlic', 2, 'clove'], ['garlic minced', 1, 'tbsp']]],
    ['avocado', [['1 large avocado - diced', null, null], ['avocado', 1, null], ['Sliced Avocado', null, null]]],
    ['lime', [['Juice of 1 lime', null, null], ['Fresh lime wedges', null, null]]],
    ['cucumber', [['~2 cups diced cucumbers', null, null], ['Cucumbers', null, null]]],
    ['cilantro', [['1 cup finely chopped cilantro', null, null], ['chopped fresh cilantro', null, null]]],
  ])('makes one item of the reported wordings for %s', (key, names) => {
    const items = merge(Object.fromEntries(names.map(([name, quantity, unit], i) => [`Recipe ${i}`, [ing(name, quantity, unit)]])))
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ sourceKey: `${key}|food` })
    expect(items[0].name.toLowerCase().replace(/s$/, '')).toBe(key)
  })

  it('takes an amount that is part of the name', () => {
    expect(merge({ A: [ing('Juice of 1 lime', null)], B: [ing('limes', 2)] })).toMatchObject([{ name: 'lime', quantity: 3, unit: null }])
    expect(merge({ A: [ing('garlic cloves', 3)] })).toMatchObject([{ quantity: 3, unit: 'clove' }])
  })

  it('keeps words about quality only when every recipe has them', () => {
    const thighs = ing('boneless skinless chicken thighs', 1, 'lb')
    expect(merge({ A: [thighs], B: [thighs] })[0].name).toBe('boneless skinless chicken thighs')
    expect(merge({ A: [thighs], B: [ing('chicken thighs', 1, 'lb')] })).toMatchObject([{ name: 'chicken thighs', quantity: 2 }])
  })

  it('splits salt and pepper, and leaves out water', () => {
    expect(merge({ A: [ing('Salt and pepper', null), ing('water', 2, 'cup')], B: [ing('salt', 1, 'tsp')] })
      .map(item => [item.sourceKey, item.mealNames])).toEqual([['salt|food', ['A', 'B']], ['black pepper|food', ['A']]])
  })

  it('follows a synonym of a name to itself: the household buys it as such', () => {
    const recipes = { A: [ing('lemon juice', 2, 'tbsp')], B: [ing('lemons', 1)] }
    expect(merge(recipes)).toHaveLength(1)
    expect(merge(recipes, { synonyms: new Map([['lemon juice', 'lemon juice']]) }).map(item => item.sourceKey))
      .toEqual(['lemon juice|food', 'lemon|food'])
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
      { sourceKey: 'olive oil|food', quantity: 2, unit: 'tbsp', mealNames: ['A', 'B'] },
    ])
    expect(merge({ A: [ing('salt', 1, 'tsp')], B: [ing('salt', null)] })).toMatchObject([
      { sourceKey: 'salt|food', quantity: 1, unit: 'tsp', mealNames: ['A', 'B'] },
    ])
  })

  it('does not fold a different name', () => {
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
      .toMatchObject([{ sourceKey: 'green onion|food', name: 'green onions', quantity: 3, section: 'PRODUCE' }])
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
      { origin: 'RECIPE', sourceKey: 'egg|food', quantity: 22, mealNames: ['Quiche', 'Recurring'], isOptional: false },
    ])
  })

  it('is its own RECURRING item, with the same key, when no recipe needs it', () => {
    expect(mergeContributions([eggs], opts)).toMatchObject([
      { origin: 'RECURRING', sourceKey: 'egg|food', quantity: 18, mealNames: ['Recurring'] },
    ])
  })

  it('joins the recipes also when its unit cannot be added to theirs', () => {
    const carton = recurringContribution([{ name: 'eggs', quantity: 1, unit: 'carton', section: 'EGGS_DAIRY' }])
    expect(mergeContributions([quiche, carton], opts)).toMatchObject([{ origin: 'RECIPE', mealNames: ['Quiche', 'Recurring'] }])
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
