import { describe, expect, it } from 'vitest'
import { checkAgainstSource } from './grounding'
import type { ParsedRecipe } from './types'

const SOURCE = `Serves 4, 10min prep time
-400g firm tofu, pat dried
-2 tbsp olive oil
-1½ cups rice
-1 tsp salt
Fry the tofu in oil for 12 minutes until crispy.`

const recipe = (ingredients: string[], extra: Partial<ParsedRecipe> = {}): ParsedRecipe => ({
  name: 'Tofu', ingredients, directions: [], servings: '', prepTime: '', cookTime: '', totalTime: '', description: '', nutrition: '', imageUrl: null, ...extra,
})
const GOOD = ['400 g firm tofu', '2 tablespoons olive oil', '1 1/2 cups rice']
const doubtsOf = (extra: string) => checkAgainstSource(recipe([...GOOD, extra]), SOURCE)?.doubts

describe('checkAgainstSource', () => {
  it('accepts lines that only differ in how units and fractions are written', () => {
    expect(checkAgainstSource(recipe(GOOD), SOURCE)?.doubts).toEqual([])
  })

  it.each([
    ['a changed unit', '2 tsp olive oil'],
    ['another food with a shared word', '2 tbsp sesame oil'],
    ['an amount from another line', '1 tsp olive oil'],
    ['part of a larger amount', '1/2 cups rice'],
    ['an invented line', '3 cloves garlic'],
  ])('doubts %s', (_label, line) => {
    expect(doubtsOf(line)).toEqual([expect.stringContaining(line)])
  })

  it('reads group names from the source, not from the AI', () => {
    const source = 'Best salad ever\n\nIngredients (1 serving)\n\nChicken\n- 150g chicken\n- 1 tsp salt\n\nDRESSING:\n- 2 tsp soy sauce\n- 20ml water\n\nInstructions\n1. Cook the chicken.'
    const result = checkAgainstSource(recipe(['Made up:', '150g chicken', '1 tsp salt', '2 tsp soy sauce', '20ml water']), source)!
    expect(result.recipe.ingredients).toEqual(['Chicken:', '150g chicken', '1 tsp salt', 'Dressing:', '2 tsp soy sauce', '20ml water'])
    expect(result.doubts).toEqual([])
  })

  it('does not take a title or a sentence for a group name', () => {
    const list = ['150g chicken', '1 tsp salt']
    expect(checkAgainstSource(recipe(list), 'My salad\n150g chicken\n1 tsp salt')!.recipe.ingredients).toEqual(list)
    expect(checkAgainstSource(recipe(list), '150g chicken\nFry it well.\n1 tsp salt')!.recipe.ingredients).toEqual(list)
  })

  it('doubts an ingredient that is no longer optional', () => {
    const source = `${SOURCE}\n-optionally hot sauce`
    expect(checkAgainstSource(recipe([...GOOD, 'hot sauce']), source)!.doubts).toEqual([expect.stringContaining('hot sauce')])
    expect(checkAgainstSource(recipe([...GOOD, 'optionally hot sauce']), source)!.doubts).toEqual([])
  })

  it('returns null when most lines are invented', () => {
    expect(checkAgainstSource(recipe(['1 lime', '3 cloves garlic', '1 tsp salt']), SOURCE)).toBeNull()
  })

  it('doubts invented steps and blanks unknown servings and times', () => {
    const directions = ['Fry the tofu in oil for 12 minutes until crispy.', 'Bake at 350 degrees.', 'Garnish with toasted sesame seeds and cilantro.']
    const result = checkAgainstSource(recipe(GOOD, { directions, servings: '4', prepTime: '10 min', cookTime: '45 min' }), SOURCE)!
    expect(result.doubts).toHaveLength(2)
    expect(result.recipe).toMatchObject({ servings: '4', prepTime: '10 min', cookTime: '' })
  })
})
