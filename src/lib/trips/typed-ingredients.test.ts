import { describe, expect, it } from 'vitest'
import { readTypedIngredient } from './typed-ingredients'

const read = (line: string) => {
  const found = readTypedIngredient(line)
  return found && [found.name, found.quantity, found.unit]
}

describe('readTypedIngredient', () => {
  it.each([
    ['2 lb chicken thighs', 'chicken thighs', 2, 'lb'],
    ['1½ cups rice', 'rice', 1.5, 'cup'],
    ['3 limes', 'limes', 3, null],
    ['Limes (6)', 'Limes', 6, null],
    ['a pinch of salt', 'salt', 1, 'pinch'],
    ['2 (14 oz) cans black beans, drained', 'black beans (drained)', 2, 'can'],
    ['lettuce', 'lettuce', null, null],
  ])('reads the amount of %s', (line, name, quantity, unit) => {
    expect(read(line)).toEqual([name, quantity, unit])
  })

  it.each([
    '7 Up', '7up', '2% milk', '2 percent milk', '00 flour', '5 spice powder', '3 bean salad', '80/20 ground beef',
  ])('leaves the number in %s', line => {
    expect(read(line)).toEqual([line, null, null])
  })

  it('reads an amount in front of such a name', () => {
    expect(read('2 cups 00 flour')).toEqual(['00 flour', 2, 'cup'])
    expect(read('6 cans 7 Up')).toEqual(['7 Up', 6, 'can'])
  })

  it('keeps what follows the name', () => {
    expect(read('1 cucumber, diced')).toEqual(['cucumber (diced)', 1, null])
    expect(read('milk (1%)')).toEqual(['milk (1%)', null, null])
    expect(read('lettuce, shredded')).toEqual(['lettuce (shredded)', null, null])
  })

  it('notes what is optional', () => {
    expect(readTypedIngredient('1 avocado (optional)')).toEqual({ name: 'avocado', quantity: 1, unit: null, optional: true })
  })

  it('finds no ingredient in a heading or a blank line', () => {
    for (const line of ['Sauce:', 'For the marinade', ' ', '-']) expect(readTypedIngredient(line)).toBeNull()
  })
})
