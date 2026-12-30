import type { NormalizedIngredient } from './types'
import { writtenYieldFor, type YieldSource } from './yield'

/**
 * Scale ingredient amounts from a recipe's written yield to the chosen
 * servings. Without a known yield or chosen servings nothing is scaled.
 */
export function scaleIngredients(
  ingredients: NormalizedIngredient[],
  servings: number | null,
  writtenYield: number | null
): NormalizedIngredient[] {
  const factor = servings && writtenYield && servings > 0 && writtenYield > 0
    ? servings / writtenYield
    : 1
  if (factor === 1) return ingredients.map(ing => ({ ...ing }))
  return ingredients.map(ing => ({
    ...ing,
    // The recipe's own words give the amount before scaling.
    line: undefined,
    quantity: ing.quantity === null ? null : ing.quantity * factor,
  }))
}

/** Scale a recipe's ingredients, reading its written yield the right way for its source. */
export function scaleRecipe(
  ingredients: NormalizedIngredient[],
  servings: number | null,
  recipe: YieldSource
): NormalizedIngredient[] {
  return scaleIngredients(ingredients, servings, writtenYieldFor(recipe))
}
