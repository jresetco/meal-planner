import type { RecipeSource } from '@prisma/client'
import prisma from '@/lib/db'
import { normalizeIngredients } from '../ingredients'
import { searchScore } from '../similarity'
import { writtenYieldFor } from '../yield'

export const MAX_SEARCH_RESULTS = 25

export interface RecipeSearchResult {
  id: string
  name: string
  source: RecipeSource
  /** Servings the recipe was written for; null = unknown. */
  writtenYield: number | null
  ingredientCount: number
}

/** The household's active recipes that match any word of the query, best first. */
export async function searchRecipes(householdId: string, query: string, limit = 8): Promise<RecipeSearchResult[]> {
  if (!query.trim()) return []
  const names = await prisma.recipe.findMany({
    where: { householdId, isActive: true },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  })
  const ids = names
    .map(({ id, name }) => ({ id, score: searchScore(name, query) }))
    .filter(match => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(Math.max(limit, 1), MAX_SEARCH_RESULTS))
    .map(match => match.id)

  const recipes = await prisma.recipe.findMany({ where: { householdId, id: { in: ids } } })
  const results = await Promise.all(recipes.map(async (recipe): Promise<RecipeSearchResult> => ({
    id: recipe.id,
    name: recipe.name,
    source: recipe.source,
    writtenYield: writtenYieldFor(recipe),
    ingredientCount: (await normalizeIngredients(recipe.ingredients)).ingredients.length,
  })))
  return results.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
}
