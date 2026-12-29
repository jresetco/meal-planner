import { describe, expect, it } from 'vitest'
import { scaleIngredients, scaleRecipe } from './scale'
import type { NormalizedIngredient } from './types'

const ings: NormalizedIngredient[] = [
  { name: 'rice', quantity: 2, unit: 'cup', section: 'ASIAN_STORE', optional: false },
  { name: 'salt', quantity: null, unit: null, section: 'SPICES', optional: false },
]
const quantities = (servings: number | null, written: number | null) =>
  scaleIngredients(ings, servings, written).map(i => i.quantity)

describe('scaleIngredients', () => {
  it('scales by servings over the written yield, up and down', () => {
    expect(quantities(6, 4)).toEqual([3, null])
    expect(quantities(2, 4)).toEqual([1, null])
  })

  it('does not scale when the yield or the servings are unknown', () => {
    expect(quantities(6, null)).toEqual([2, null])
    expect(quantities(null, 4)).toEqual([2, null])
    expect(quantities(6, 0)).toEqual([2, null])
  })

  it('does not change its input', () => {
    scaleIngredients(ings, 8, 4)
    expect(ings[0].quantity).toBe(2)
  })
})

describe('scaleRecipe', () => {
  const scaled = (recipe: Parameters<typeof scaleRecipe>[2]) => scaleRecipe(ings, 8, recipe)[0].quantity

  it('scales from the written yield for the recipe source', () => {
    expect(scaled({ source: 'PAPRIKA', yieldText: 'Serves 4', servings: 2 })).toBe(4)
    expect(scaled({ source: 'CUSTOM', yieldText: null, servings: 4 })).toBe(4)
  })

  it('does not scale a Paprika recipe with an unknown yield', () => {
    expect(scaled({ source: 'PAPRIKA', yieldText: null, servings: 2 })).toBe(2)
  })
})
