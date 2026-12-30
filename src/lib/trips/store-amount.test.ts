import { describe, expect, it } from 'vitest'
import { foodKey } from './food'
import { itemAmounts, needsMoreThan, type AmountPart } from './store-amount'
import { cookAmount } from './units'
import { formatAmount } from './format-amount'

type Given = [quantity: number | null, unit: string | null, name: string, packageOz?: number]
const part = ([quantity, unit, name, packageOz]: Given): AmountPart => ({ quantity, unit, name, packageOz })
const amounts = (...parts: Given[]) => itemAmounts(foodKey(parts[0][2], parts[0][1]), parts.map(part))

describe('what to buy', () => {
  it.each<[string, string, Given[]]>([
    // produce and herbs
    ['2 medium', '2 cups', [[2, 'cup', 'diced cucumbers'], [null, null, 'cucumbers']]],
    ['1 bunch', '1 cup', [[1, 'cup', 'finely chopped cilantro'], [null, null, 'cilantro']]],
    ['1 head', '5 cloves', [[3, 'clove', 'garlic'], [2, 'clove', 'garlic, minced']]],
    ['2 heads', '14 cloves', [[14, 'clove', 'garlic']]],
    ['1 medium', '2 tbsp juice', [[2, 'tbsp', 'lime juice']]],
    ['3 medium', '½ cup juice', [[0.5, 'cup', 'lemon juice']]],
    ['1 medium', '1 + 1 tsp zest', [[1, null, 'lemon'], [1, 'tsp', 'lemon zest']]],
    ['1 medium', '1 wedge', [[1, 'wedge', 'lime']]],
    ['2 bunches', '12', [[12, null, 'green onions']]],
    ['1 pint (10 oz)', '1 cup', [[1, 'cup', 'cherry tomatoes']]],
    ['1 lb', '4 cups', [[4, 'cup', 'green beans']]],
    ['1 bunch', '1 package', [[1, 'package', 'fresh thyme']]],
    // packages
    ['2 packages (12 oz)', '14 slices', [[8, 'strip', 'bacon'], [6, 'slice', 'bacon']]],
    ['1 container (26 oz)', '2 tsp', [[2, 'tsp', 'salt']]],
    ['1 carton (32 oz)', '3 cups', [[3, 'cup', 'chicken broth']]],
    ['2 cartons (32 oz)', '5 cups', [[5, 'cup', 'chicken broth']]],
    ['2 cans (15 oz)', '2 cups', [[2, 'cup', 'black beans']]],
    ['1 dozen', '3', [[3, null, 'eggs']]],
    ['1 jar', '2 tsp', [[2, 'tsp', 'ground cumin']]],
    ['1 bag (2 lb)', '3 cups', [[3, 'cup', 'cooked white rice']]],
    // meat
    ['1 lb', '4', [[4, null, 'chicken thighs']]],
  ])('%s for %s', (buy, recipes, parts) => {
    expect(amounts(...parts)).toEqual({ buy, recipes, isConverted: true })
  })

  it.each<[string, string, Given[]]>([
    ['2 cans (15 oz)', '2 cans', [[2, 'can', 'black beans', 15]]],
    ['1 can (28 oz)', '1 can', [[1, 'can', 'diced tomatoes', 28]]],
    ['2 cans (14.5 oz)', '2 cans', [[2, 'can', 'diced tomatoes', 14.5]]],
  ])('%s are the %s of the recipe', (buy, recipes, parts) => {
    expect(amounts(...parts)).toEqual({ buy, recipes, isConverted: false })
  })

  it.each<[string, Given[]]>([
    ['3', [[1, null, 'avocado'], [2, null, 'avocados']]],
    ['1½ lb', [[1.5, 'lb', 'ground beef']]],
    ['1½ lb', [[8, 'oz', 'salmon'], [1, 'lb', 'salmon']]],
    ['2 cups', [[2, 'cup', 'birdseed']]],
    ['', [[null, null, 'cilantro']]],
    ['1 bunch', [[1, 'bunch', 'cilantro']]],
  ])('%s, as the recipes have it', (buy, parts) => {
    expect(amounts(...parts)).toEqual({ buy, recipes: buy, isConverted: false })
  })

  it('does not buy another one for a little more', () => {
    expect(amounts([1.55, 'cup', 'cucumber']).buy).toBe('1 medium')
    expect(amounts([1.8, 'cup', 'cucumber']).buy).toBe('2 medium')
    expect(amounts([1.7, 'cup', 'chopped cilantro']).buy).toBe('1 bunch')
  })

  it('shows what the size says nothing about beside it', () => {
    expect(amounts([1, 'bunch', 'cilantro'], [2, 'roll', 'cilantro']).buy).toBe('1 bunch + 2 roll')
    expect(amounts([2, 'cup', 'birdseed'], [1, 'bag', 'birdseed']).buy).toBe('2 cups + 1 bag')
  })
})

it('keeps the size of a bag of something sold loose', () => {
  expect(amounts([1, 'bag', 'Brussels sprouts', 9])).toEqual({ buy: '1 bag (9 oz)', recipes: '1 bag', isConverted: false })
})

describe('needsMoreThan', () => {
  const more = (key: string, next: Given[], previous: Given[]) => needsMoreThan(key, next.map(part), previous.map(part))
  it('counts store amounts where the size is known', () => {
    expect(more('cilantro', [[0.5, 'cup', 'cilantro']], [[0.25, 'cup', 'cilantro']])).toBe(false)
    expect(more('cilantro', [[3, 'cup', 'cilantro']], [[0.25, 'cup', 'cilantro']])).toBe(true)
    expect(more('garlic', [[2, 'clove', 'garlic'], [1, 'tbsp', 'garlic']], [[2, 'clove', 'garlic']])).toBe(false)
  })
  it('compares other foods by kind of unit', () => {
    expect(more('birdseed', [[2, 'cup', 'birdseed']], [[1, 'cup', 'birdseed']])).toBe(true)
    expect(more('birdseed', [[1, 'cup', 'birdseed']], [[2, 'cup', 'birdseed']])).toBe(false)
    expect(more('birdseed', [[1, 'cup', 'birdseed'], [1, 'bag', 'birdseed']], [[1, 'cup', 'birdseed']])).toBe(true)
    expect(more('birdseed', [[1, 'cup', 'birdseed']], [[null, null, 'birdseed']])).toBe(false)
  })
})

describe('cookAmount', () => {
  const cook = (quantity: number | null, unit: string | null) => {
    const amount = cookAmount({ quantity, unit })
    return formatAmount(amount.quantity, amount.unit)
  }
  it.each<[number, string | null, string]>([
    // The reported ones.
    [28, 'tsp', '⅔ cup'], [0.51, 'cup', '½ cup'], [2.01, 'clove', '2 cloves'], [0.5 * 7 / 6, 'cup', '⅔ cup'], [7 / 6, 'bunch', '1 bunch'], [7 / 3, 'can', '2½ cans'],
    [1.17, 'tsp', '1¼ tsp'], [3.5, 'tbsp', '3½ tbsp'], [5.83, 'tbsp', '⅓ cup'], [1.17, 'cup', '1¼ cups'], [4.67, 'cup', '4⅔ cups'], [4.85, 'cup', '5 cups'],
    [3.5, 'clove', '4 cloves'], [0.29, 'tsp', '¼ tsp'], [0.06, 'tsp', '⅛ tsp'],
    [1.17, 'lb', '1¼ lb'], [0.58, 'lb', '9½ oz'], [32.67, 'oz', '2 lb'], [262.5, 'g', '260 g'], [1.1667, null, '1'], [0.6, null, '⅔'],
  ])('%s %s is %s', (quantity, unit, text) => {
    expect(cook(quantity, unit)).toBe(text)
  })
  it.each<[number | null, string | null, string]>([
    [0.33, 'cup', '⅓ cup'], [0.67, 'cup', '⅔ cup'], [225, 'g', '225 g'], [14.5, 'oz', '14½ oz'], [6, 'tbsp', '6 tbsp'], [0.125, 'tsp', '⅛ tsp'],
    [2, 'can', '2 cans'], [0.5, null, '½'], [null, 'a few', 'a few'], [1.5, 'kg', '1.5 kg'], [12, 'cup', '12 cups'], [1.25, 'lb', '1¼ lb'],
  ])('leaves %s %s as %s', (quantity, unit, text) => {
    expect(cook(quantity, unit)).toBe(text)
  })
})

it('reads an amount typed as the list shows it', () => {
  const typed: AmountPart = { name: 'cucumbers', quantity: 2, unit: 'medium' }
  expect(needsMoreThan('cucumber', [{ name: 'diced cucumbers', quantity: 3, unit: 'cup' }], [typed])).toBe(false)
  expect(needsMoreThan('cucumber', [{ name: 'diced cucumbers', quantity: 6, unit: 'cup' }], [typed])).toBe(true)
})

describe('a recipe that gives no number', () => {
  const part = (recipe: string, quantity: number | null, name: string, unit: string | null = null): AmountPart => ({ recipe, name, quantity, unit })
  const buy = (key: string, ...parts: AmountPart[]) => itemAmounts(key, parts).buy

  it('gets one of its own where whole ones are counted', () => {
    expect(buy('avocado', part('Tacos', 1, 'avocado'), part('Bowl', null, 'sliced avocado'))).toBe('2')
    expect(buy('lime', part('Tacos', 1, 'juice of lime'), part('Tacos', null, 'lime wedges'))).toBe('1')
    expect(needsMoreThan('avocado', [part('Tacos', 1, 'avocado'), part('Bowl', null, 'avocado')], [part('', 1, 'avocado')])).toBe(true)
  })

  it('adds nothing to measured amounts or bunches, or when no recipe has a number', () => {
    expect(buy('cucumber', part('Bowl', 2, 'diced cucumbers', 'cup'), part('Gyros', null, 'cucumbers'))).toBe('2 medium')
    expect(buy('cilantro', part('Bowl', 1, 'cilantro', 'bunch'), part('Tacos', null, 'cilantro'))).toBe('1 bunch')
    expect(buy('avocado', part('Tacos', null, 'avocado'), part('Bowl', null, 'sliced avocado'))).toBe('')
  })
})
