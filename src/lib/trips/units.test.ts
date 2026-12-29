import { describe, expect, it } from 'vitest'
import { canonicalizeUnit, convertQuantity, isMore, roundUpCount, sumAmounts, unitFamily } from './units'

const sum = (...amounts: [number | null, string | null][]) => {
  const { quantity, unit } = sumAmounts(amounts.map(([quantity, unit]) => ({ quantity, unit })))
  return [quantity, unit]
}

describe('canonicalizeUnit', () => {
  it.each([
    ['Tablespoons', 'tbsp'], ['tbsp.', 'tbsp'], ['T', 'tbsp'], ['t', 'tsp'], ['C', 'cup'], ['lbs', 'lb'],
    ['fl. oz.', 'fl oz'], ['Fluid Ounces', 'fl oz'], ['litre', 'l'], ['Cloves', 'clove'], ['pkg', 'package'],
    ['Wedge', 'wedge'], ['constructor', 'constructor'], ['', null], ['count', null], ['each', null], [null, null],
  ])('maps %j to %j', (raw, expected) => expect(canonicalizeUnit(raw)).toBe(expected))
})

describe('unitFamily', () => {
  it.each([
    ['cup', 'volume'], ['ml', 'volume'], ['fl oz', 'volume'], ['oz', 'weight'], ['kg', 'weight'],
    ['bunches', 'count:bunch'], ['wedge', 'count:wedge'], [null, 'count:none'],
  ])('puts %j in %s', (unit, family) => expect(unitFamily(unit)).toBe(family))
})

describe('convertQuantity', () => {
  it('converts within volume and within weight', () => {
    expect(convertQuantity(1, 'cup', 'tbsp')).toBeCloseTo(16)
    expect(convertQuantity(2, 'lb', 'oz')).toBeCloseTo(32)
    expect(convertQuantity(1, 'l', 'ml')).toBe(1000)
    expect(convertQuantity(1, 'lb', 'g')).toBeCloseTo(453.59, 1)
    expect(convertQuantity(3, 'cloves', 'clove')).toBe(3)
  })

  it('never converts between families', () => {
    expect(convertQuantity(8, 'oz', 'cup')).toBeNull()
    expect(convertQuantity(1, 'fl oz', 'oz')).toBeNull()
    expect(convertQuantity(1, 'can', 'jar')).toBeNull()
    expect(convertQuantity(1, null, 'cup')).toBeNull()
  })
})

describe('roundUpCount', () => {
  it.each([
    [3.25, 'can', 4], [0.5, null, 1], [2, 'bunch', 2], [1.1, 'wedge', 2], [0.01, 'pinch', 1], [2.01, 'can', 2],
    [0.33, 'cup', 0.33], [120.5, 'g', 120.5], [null, null, null],
  ])('turns %j %j into %j', (quantity, unit, expected) =>
    expect(roundUpCount({ quantity, unit })).toEqual({ quantity: expected, unit }))
})

describe('isMore', () => {
  const more = (q1: number | null, u1: string | null, q2: number | null, u2: string | null) =>
    isMore({ quantity: q1, unit: u1 }, { quantity: q2, unit: u2 })

  it('compares within a unit family', () => {
    expect([more(2, null, 1, null), more(24, 'oz', 1, 'lb'), more(101, 'g', 100, 'g')]).toEqual([true, true, true])
    expect([more(1, null, 1, null), more(8, 'oz', 1, 'lb')]).toEqual([false, false])
  })

  it('is false for unknown or incomparable amounts and for rounding differences', () => {
    expect([more(1, null, null, null), more(null, null, 1, null), more(2, 'cup', 1, 'can')]).toEqual([false, false, false])
    expect(more(16, 'tsp', 0.33, 'cup')).toBe(false)
  })
})

describe('sumAmounts', () => {
  it('moves to the largest unit that reads naturally', () => {
    expect(sum([8, 'oz'], [1, 'lb'])).toEqual([1.5, 'lb'])
    expect(sum([0.25, 'cup'], [4, 'tbsp'])).toEqual([0.5, 'cup'])
    expect(sum([3, 'tsp'])).toEqual([1, 'tbsp'])
    expect(sum([1, 'tsp'], [1, 'tsp'])).toEqual([2, 'tsp'])
    expect(sum([1, 'tbsp'], [1, 'tbsp'])).toEqual([2, 'tbsp'])
    expect(sum([750, 'g'], [750, 'g'])).toEqual([1.5, 'kg'])
    expect(sum([500, 'ml'], [250, 'ml'])).toEqual([750, 'ml'])
  })

  it('stays in the smaller unit when the larger one reads badly', () => {
    expect(sum([5, 'tbsp'])).toEqual([5, 'tbsp'])
    expect(sum([0.25, 'cup'], [1, 'tbsp'])).toEqual([5, 'tbsp'])
    expect(sum([18, 'oz'])).toEqual([18, 'oz'])
    expect(sum([4, 'tsp'])).toEqual([4, 'tsp'])
    expect(sum([600, 'g'], [600, 'g'])).toEqual([1200, 'g'])
  })

  it('converts up to common fractions', () => {
    expect(sum([4, 'tbsp'])).toEqual([0.25, 'cup'])
    expect(sum([16, 'tsp'])).toEqual([0.33, 'cup'])
    expect(sum([20, 'oz'])).toEqual([1.25, 'lb'])
  })

  it('does not convert down from a whole amount of a unit a recipe used', () => {
    expect(sum([1, 'cup'], [2, 'tbsp'])).toEqual([1.13, 'cup'])
    expect(sum([2.2, 'lb'])).toEqual([2.2, 'lb'])
  })

  it('uses US units when metric and US amounts are mixed', () => {
    expect(sum([453.59237, 'g'], [1, 'lb'])).toEqual([2, 'lb'])
  })

  it('uses pints and quarts only when a recipe did', () => {
    expect(sum([2, 'cup'], [2, 'cup'])).toEqual([4, 'cup'])
    expect(sum([1, 'pint'])).toEqual([1, 'pint'])
  })

  it('adds counts and rounds to two decimals', () => {
    expect(sum([1, 'can'], [2, 'cans'])).toEqual([3, 'can'])
    expect(sum([1 / 3, null], [1, null])).toEqual([1.33, null])
    expect(sum([0.1, null], [0.2, null])).toEqual([0.3, null])
  })

  it('never rounds a small amount down to zero', () => {
    expect(sum([0.001, 'tsp'])).toEqual([0.01, 'tsp'])
  })

  it('ignores unknown quantities unless all are unknown', () => {
    expect(sum([null, null], [2, null])).toEqual([2, null])
    expect(sum([null, 'cups'], [null, 'tbsp'])).toEqual([null, 'cup'])
  })
})
