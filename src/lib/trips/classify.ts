import { generateObject, type LanguageModel } from 'ai'
import { z } from 'zod'
import { suggestSection } from '@/lib/ai/grocery-generator'
import { createAiBudget, type RunAi } from './ai-budget'
import type { ClassifyLine } from './resolve'
import { canonicalizeUnit } from './units'

const DEFAULT_SERVINGS = 2

// Every field is required (nullable where it may be missing) because OpenAI's
// structured outputs reject optional properties.
const ClassificationSchema = z.object({
  kind: z.enum(['SIMPLE_MEAL', 'UNRESOLVED']),
  name: z.string().nullable().describe('Short meal name; null when UNRESOLVED'),
  servings: z.number().nullable().describe('Servings the amounts are for; null when UNRESOLVED'),
  ingredients: z.array(z.object({
    name: z.string().describe('Ingredient to buy, without amount or preparation'),
    quantity: z.number().nullable(),
    unit: z.string().nullable().describe('Unit such as lb, cup, tbsp; null for countable items'),
    optional: z.boolean(),
  })).describe('Ingredients to buy; empty when UNRESOLVED'),
})

function buildPrompt(line: string): string {
  return `A household pasted this line into their weekly meal list: ${JSON.stringify(line)}

It matches none of their saved recipes. Decide what it is:
- SIMPLE_MEAL: a plain meal made without a written recipe, such as "salmon, rice, broccoli" or "taco night".
- UNRESOLVED: the name of a specific recipe they would need to look up, or anything that is not a meal.

For a SIMPLE_MEAL, list the ingredients to buy for ${DEFAULT_SERVINGS} servings. Leave out salt, pepper, and cooking oil.
For UNRESOLVED, return null for name and servings and no ingredients.`
}

/** Build the AI-backed classifier for lines that match nothing in the catalog. */
export function createClassifier(model: LanguageModel, run: RunAi = createAiBudget().run): ClassifyLine {
  return line => run(async options => {
    const { object } = await generateObject({
      ...options,
      model,
      schema: ClassificationSchema,
      prompt: buildPrompt(line),
      temperature: 0.3,
    })
    const ingredients = object.ingredients
      .map(ing => ({ ...ing, name: ing.name.trim() }))
      .filter(ing => ing.name)
    // A simple meal with nothing to buy would silently add nothing to the list.
    if (object.kind !== 'SIMPLE_MEAL' || ingredients.length === 0) return { kind: 'UNRESOLVED' }

    const servings = Math.round(object.servings ?? DEFAULT_SERVINGS)
    return {
      kind: 'SIMPLE_MEAL',
      name: object.name?.trim() || line,
      servings: servings >= 1 ? servings : DEFAULT_SERVINGS,
      ingredients: ingredients.map(ing => ({
        name: ing.name,
        quantity: ing.quantity !== null && ing.quantity > 0 ? ing.quantity : null,
        unit: canonicalizeUnit(ing.unit),
        section: suggestSection(ing.name),
        optional: ing.optional,
      })),
    }
  })
}
