import { describe, expect, it } from 'vitest'
import { addLooseItems, readAmount } from './loose-items'

describe('readAmount', () => {
  it.each<[string, string, number, string | null]>([
    ['2 gallons milk', 'milk', 2, 'gallon'],
    ['Eggs (2 dozen)', 'Eggs', 24, null],
    ['Limes (6)', 'Limes', 6, null],
    ['Butter (1 lb)', 'Butter', 1, 'lb'],
    ['1½ lbs salmon', 'salmon', 1.5, 'lb'],
    ['500g flour', 'flour', 500, 'g'],
    ['2-3 avocados', 'avocados', 3, null],
    ['2 lb 80/20 ground beef', '80/20 ground beef', 2, 'lb'],
    ['2 bottles 7 Up', '7 Up', 2, 'bottle'],
    ['5 lemons', 'lemons', 5, null],
    // What describes the item stays, in a form that still matches the plain name.
    ['2 gallons milk (1%)', 'milk (1%)', 2, 'gallon'],
    ['3 cans beans, black', 'beans (black)', 3, 'can'],
  ])('reads "%s"', (text, name, quantity, unit) => {
    expect(readAmount(text)).toEqual({ name, quantity, unit })
  })

  it.each([
    'Eggs', 'Milk (1%)', '2% milk', '7up', '5-hour energy', '80/20 ground beef', 'Yogurt, plain', 'Tofu (firm)',
    '7 Up', '00 flour', '5 spice powder', '2 percent milk',
    'Frozen pizza (12 inch)', '5 lb bag potatoes', 'Potatoes (5 lb bag)', '2 (28 oz) cans tomatoes',
  ])('leaves "%s" as typed', text => {
    expect(readAmount(text)).toEqual({ name: text, quantity: null, unit: null })
  })
})

it('an amount is kept beside the name, which finds the recurring buy', () => {
  const milk = { id: 'buy', name: 'Milk', section: 'EGGS_DAIRY' as const }
  const looseItems = [{ name: '2 gallons milk', group: 'Misc' }, { name: 'Foil', group: 'Misc' }]
  const [first, foil] = addLooseItems([], { looseItems, storeItems: [] }, [milk], new Map())
  expect(first).toMatchObject({ name: 'milk', quantity: 2, unit: 'gallon', recurringItemId: 'buy' })
  expect(foil).not.toHaveProperty('quantity')

  // Listed again, the entry takes an amount it didn't have and keeps the one it has.
  const again = [{ name: 'Foil (2)', group: 'Misc' }, { name: '3 milk', group: 'Misc' }]
  expect(addLooseItems([first, foil], { looseItems: again, storeItems: [] }, [milk], new Map())).toMatchObject([
    { id: first.id, quantity: 2, unit: 'gallon' }, { id: foil.id, name: 'Foil', quantity: 2 },
  ])
})
