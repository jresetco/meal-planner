import type { RecipeSource } from '@/types'

// Larger numbers are years, weights, or typos rather than servings.
const MAX_SENSIBLE_YIELD = 200

// A whole number that isn't part of a fraction, decimal, thousands ("1/2",
// "1 1/2", "1.5", "1,000"), a pan size ("9x13", "9-inch"), or a dozen.
const COUNT = String.raw`(?<![\d./,])(\d+)(?!\d|[./,]\d|\s+\d+\/|\s*x\s*\d|[\s-]*(?:inch|in\.|cm\b|"|dozen))`
const RANGE_END = String.raw`(?:\s*(?:-|–|—|\bto\b|\bor\b)\s*\d+)?`
const ABOUT = String.raw`(?:about|approximately|approx\.?|around|up to|~)?\s*`

// Most reliable first: "Makes 1 pie, 8 servings" is 8.
const YIELD_PATTERNS = [
  String.raw`${COUNT}${RANGE_END}[\s-]*(?:(?:large|small|generous|hearty)\s+)?(?:servings?|portions?|people|persons?)\b`,
  String.raw`\b(?:serves|servings?|feeds|portions?)\s*:?\s*${ABOUT}${COUNT}`,
  String.raw`\b(?:makes|yields?)\s*:?\s*${ABOUT}${COUNT}`,
  // Without a serving word, only a bare number or range counts.
  String.raw`^\s*${ABOUT}${COUNT}${RANGE_END}\s*$`,
].map(pattern => new RegExp(pattern, 'gi'))

/**
 * Read the number of servings from a recipe's yield text ("4", "Serves 4",
 * "Makes 6-8" -> 6). Returns null when the text is blank or no number clearly
 * means servings, which callers treat as "yield unknown".
 */
export function parseYield(yieldText: string | null | undefined): number | null {
  if (!yieldText) return null
  for (const pattern of YIELD_PATTERNS) {
    for (const match of yieldText.matchAll(pattern)) {
      const n = Number(match[1])
      if (n >= 1 && n <= MAX_SENSIBLE_YIELD) return n
    }
  }
  return null
}

export interface YieldSource {
  source: RecipeSource
  yieldText: string | null
  servings: number
}

/**
 * The servings a recipe's amounts were written for, or null when unknown.
 * Paprika recipes go by their yield text, because their stored `servings` is a
 * default of 2 when the text is unreadable. Other recipes store a real value.
 */
export function writtenYieldFor(recipe: YieldSource): number | null {
  return recipe.source === 'PAPRIKA' ? parseYield(recipe.yieldText) : recipe.servings
}
