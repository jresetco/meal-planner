import { describe, expect, it } from 'vitest'
import { formatAmount, formatQuantity, parseAmount } from './amounts'

describe('formatQuantity', () => {
  it.each([
    [1, '1'], [1.5, '1½'], [0.5, '½'], [0.33, '⅓'], [0.67, '⅔'], [2.25, '2¼'], [0.13, '⅛'], [2.995, '3'],
    [1 / 3, '⅓'], [1.1, '1.1'], [1.432109, '1.43'], [0.05, '0.05'], [0.01, '0.01'], [120, '120'],
  ])('%s is %s', (quantity, text) => {
    expect(formatQuantity(quantity)).toBe(text)
  })
})

describe('formatAmount', () => {
  it.each<[number | null, string | null, string]>([
    [1.5, 'cup', '1½ cups'], [1, 'cup', '1 cup'], [0.5, 'cup', '½ cup'], [2, 'can', '2 cans'],
    [2, 'bunch', '2 bunches'], [2, 'loaf', '2 loaves'], [2, 'box', '2 boxes'], [2, 'pinch', '2 pinches'],
    [1.5, 'lb', '1½ lb'], [1.5, 'kg', '1.5 kg'], [250, 'g', '250 g'], [3, null, '3'],
    [2, 'dozen', '2 dozen'], [3, 'large', '3 large'], [null, 'a few', 'a few'], [null, null, ''],
  ])('%s %s is "%s"', (quantity, unit, text) => {
    expect(formatAmount(quantity, unit)).toBe(text)
  })
})

describe('parseAmount', () => {
  it.each<[string, number | null, string | null]>([
    ['', null, null], ['  ', null, null], ['2', 2, null], ['2 cans', 2, 'can'], ['1.5 lbs', 1.5, 'lb'],
    ['1 1/2 cups', 1.5, 'cup'], ['1/2 cup', 0.5, 'cup'], ['1½ cups', 1.5, 'cup'], ['1 ½ cups', 1.5, 'cup'],
    ['½', 0.5, null], ['500g', 500, 'g'], ['.5 cup', 0.5, 'cup'], ['2 dozen', 2, 'dozen'], ['a few', null, 'a few'],
  ])('reads "%s"', (text, quantity, unit) => {
    expect(parseAmount(text)).toEqual({ quantity, unit })
  })

  it.each(['0', '0 cups', '-2', '2-3', '1/0', '1,000', '1.2.3'])('refuses "%s"', text => {
    expect(parseAmount(text)).toBeNull()
  })

  it.each(['⅓ cup', '1½ cups', '2¾ lb', '3', '2 loaves', '⅔ cup'])('keeps "%s" when it is shown and read again', text => {
    const amount = parseAmount(text)
    expect(amount && formatAmount(amount.quantity, amount.unit)).toBe(text)
  })
})
