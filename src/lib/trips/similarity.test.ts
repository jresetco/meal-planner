import { describe, expect, it } from 'vitest'
import { nameSimilarity, normalizeName } from './similarity'

describe('normalizeName', () => {
  it.each([
    ['  Mac & Cheese! ', 'macaroni and cheese'],
    ['Jalapeño Crème Soup', 'jalapeno creme soup'],
    ['Roasted Veggies', 'roasted vegetable'],
    ["Shepherd's Pie", 'shepherd pie'],
    ['Tacos, Night', 'taco night'],
    ['constructor', 'constructor'],
    ['!!!', ''],
  ])('normalizes %j', (raw, expected) => expect(normalizeName(raw)).toBe(expected))
})

describe('nameSimilarity', () => {
  it.each([
    ['Chicken Tikka Masala', 'chicken tikka masala'],
    ['Mac and Cheese', 'Macaroni & Cheese'],
    ['Roasted veggies', 'Roasted Vegetables'],
    ['The Best Chili Recipe', 'best chili'],
    ['Beef and broccoli', 'Broccoli Beef'],
  ])('scores %j and %j as identical', (a, b) => expect(nameSimilarity(a, b)).toBe(1))

  it('uses the Dice coefficient over words', () => {
    expect(nameSimilarity('chicken tikka', 'chicken tikka masala')).toBeCloseTo(0.8)
  })

  it('tolerates a one-letter typo in a long word, but not in a short one', () => {
    expect(nameSimilarity('chiken tikka', 'chicken tikka')).toBeCloseTo(0.95)
    expect(nameSimilarity('beef', 'beet')).toBe(0)
  })

  it('is symmetric, and 0 for unrelated or empty names', () => {
    expect(nameSimilarity('beef stew', 'beef')).toBe(nameSimilarity('beef', 'beef stew'))
    expect(nameSimilarity('lasagna', 'pad thai')).toBe(0)
    expect(nameSimilarity('', 'tacos')).toBe(0)
    expect(nameSimilarity('!!', '??')).toBe(0)
  })

  it('counts repeated words once each', () => {
    expect(nameSimilarity('taco', 'taco taco')).toBeCloseTo(2 / 3)
  })
})
