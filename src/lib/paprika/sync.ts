import prisma from '@/lib/db'
import type { PaprikaClient } from '@/lib/paprika/client'

export interface PaprikaSyncSettings {
  paprikaCategories: string[] | null
  paprikaMinRating: number | null
}

export interface PaprikaSyncProgress {
  phase: string
  fetchedCount?: number
  toFetchCount?: number
}

export interface PaprikaSyncResult {
  success: true
  total: number
  created: number
  updated: number
  skipped: number
  createdRecipes: { name: string; paprikaId: string }[]
  updatedRecipes: { name: string; paprikaId: string }[]
  debug: {
    manifestCount: number
    fetchedFromApi: number
    refetchedDespiteSameHash: number
    skippedUnchanged: number
    afterFilters: number
    minRatingUsed: number
    categoryFilterUsed: string[] | null
  }
  message: string
}

const RECIPE_FETCH_CONCURRENCY = 8
const WRITE_BATCH_SIZE = 25

/**
 * Pull recipes from Paprika and upsert them into the Recipe table.
 * Can take several minutes for a large library, so callers run it in the background
 * (see /api/recipes/sync-paprika) rather than inside a single HTTP request.
 */
export async function runPaprikaSync(params: {
  householdId: string
  paprika: PaprikaClient
  settings: PaprikaSyncSettings
  onProgress?: (progress: PaprikaSyncProgress) => void
}): Promise<PaprikaSyncResult> {
  const { householdId, paprika, settings, onProgress } = params

  onProgress?.({ phase: 'Fetching recipe list from Paprika' })

  // Fetch manifest + categories. Build existingHashes from cache + Recipe table.
  // Cache stores hashes for all recipes we've ever fetched (including filtered-out).
  // Recipe table has hashes for synced recipes. Merge both so we skip unchanged recipes.
  const [manifest, categoryMap, cacheEntries, recipesWithPaprikaId] = await Promise.all([
    paprika.getRecipeManifest(),
    paprika.getCategories(),
    prisma.paprikaRecipeCache.findMany({
      where: { householdId },
      select: { paprikaId: true, paprikaHash: true },
    }),
    prisma.recipe.findMany({
      where: { householdId, paprikaId: { not: null } },
      select: { paprikaId: true, paprikaHash: true },
    }),
  ])

  const existingHashes: Record<string, string> = {}
  for (const r of recipesWithPaprikaId) {
    if (r.paprikaId && r.paprikaHash) existingHashes[r.paprikaId] = r.paprikaHash
  }
  for (const c of cacheEntries) {
    existingHashes[c.paprikaId] = c.paprikaHash
  }

  // "*" is part of the category name (e.g. "*Add to Meal Planner App"), not a wildcard
  const categoryFilter = settings.paprikaCategories?.length
    ? settings.paprikaCategories.filter((c) => c?.trim())
    : undefined
  const categoryFilterActive = Boolean(categoryFilter?.length)

  /** Paprika often keeps the same manifest hash when only categories change — refetch so filters stay accurate. */
  const alwaysRefetchUids = new Set<string>()
  for (const r of recipesWithPaprikaId) {
    if (r.paprikaId) alwaysRefetchUids.add(r.paprikaId)
  }
  if (categoryFilterActive) {
    const inDb = new Set(
      recipesWithPaprikaId.map((r) => r.paprikaId).filter((id): id is string => Boolean(id))
    )
    for (const c of cacheEntries) {
      if (!inDb.has(c.paprikaId)) alwaysRefetchUids.add(c.paprikaId)
    }
  }

  const needToFetch = manifest.filter(
    (m) => existingHashes[m.uid] !== m.hash || alwaysRefetchUids.has(m.uid)
  )

  const allRecipes = await paprika.getRecipes({
    manifest,
    existingHashes,
    concurrency: RECIPE_FETCH_CONCURRENCY,
    alwaysRefetchUids,
    onProgress: (done, total) =>
      onProgress?.({
        phase: 'Downloading recipes from Paprika',
        fetchedCount: done,
        toFetchCount: total,
      }),
  })

  onProgress?.({ phase: 'Saving recipes' })

  // Update cache for all fetched recipes (including those filtered out by category).
  // Parallel batches rather than one transaction (hundreds of upserts exceed the 5s default).
  for (let i = 0; i < allRecipes.length; i += WRITE_BATCH_SIZE) {
    const batch = allRecipes.slice(i, i + WRITE_BATCH_SIZE)
    await Promise.all(
      batch.map((r) =>
        prisma.paprikaRecipeCache.upsert({
          where: { householdId_paprikaId: { householdId, paprikaId: r.uid } },
          create: { householdId, paprikaId: r.uid, paprikaHash: r.hash || '' },
          update: { paprikaHash: r.hash || '' },
        })
      )
    )
  }

  // Only apply category filter if we have a category map (recipe categories are UUIDs)
  const hasCategoryMap = Object.keys(categoryMap).length > 0
  const minRating = settings.paprikaMinRating ?? 0

  const filteredRecipes = paprika.filterRecipes(allRecipes, {
    minRating: minRating > 0 ? minRating : undefined,
    categories: categoryFilter?.length && hasCategoryMap ? categoryFilter : undefined,
    categoryMap: hasCategoryMap ? categoryMap : undefined,
  })

  const syncResults = { total: filteredRecipes.length, created: 0, updated: 0, skipped: 0 }
  const createdRecipes: { name: string; paprikaId: string }[] = []
  const updatedRecipes: { name: string; paprikaId: string }[] = []

  // Preload existing recipes by paprikaId in one query
  const filteredUids = filteredRecipes.map((r) => r.uid)
  const existingByPaprikaId = new Map<string, string>()
  if (filteredUids.length > 0) {
    const existing = await prisma.recipe.findMany({
      where: { householdId, paprikaId: { in: filteredUids } },
      select: { id: true, paprikaId: true },
    })
    for (const r of existing) {
      if (r.paprikaId) existingByPaprikaId.set(r.paprikaId, r.id)
    }
  }

  const buildRecipeData = (paprikaRecipe: (typeof filteredRecipes)[number]) => {
    const categoryNames = (paprikaRecipe.categories || [])
      .map((uid) => categoryMap[uid] ?? uid)
      .filter(Boolean)
    return {
      name: paprikaRecipe.name,
      description: paprikaRecipe.source || null,
      ingredients: paprika.parseIngredients(paprikaRecipe.ingredients),
      instructions: paprikaRecipe.directions || null,
      servings: parseInt(paprikaRecipe.servings) || 2,
      rating: paprikaRecipe.rating || null,
      prepTime: paprikaRecipe.prep_time ? parseInt(paprikaRecipe.prep_time) || null : null,
      cookTime: paprikaRecipe.cook_time ? parseInt(paprikaRecipe.cook_time) || null : null,
      totalTime: paprikaRecipe.total_time
        ? parseInt(paprikaRecipe.total_time) || null
        : (paprikaRecipe.prep_time || paprikaRecipe.cook_time)
          ? ((parseInt(paprikaRecipe.prep_time) || 0) + (parseInt(paprikaRecipe.cook_time) || 0)) || null
          : null,
      imageUrl: paprikaRecipe.image_url || null,
      categories: categoryNames,
      sourceUrl: paprikaRecipe.source_url || null,
      source: 'PAPRIKA' as const,
      paprikaHash: paprikaRecipe.hash || null,
    }
  }

  const toUpdate = filteredRecipes.filter((r) => existingByPaprikaId.has(r.uid))
  const toCreate = filteredRecipes.filter((r) => !existingByPaprikaId.has(r.uid))

  for (let i = 0; i < toUpdate.length; i += WRITE_BATCH_SIZE) {
    const batch = toUpdate.slice(i, i + WRITE_BATCH_SIZE)
    await Promise.all(
      batch.map((paprikaRecipe) =>
        prisma.recipe.update({
          where: { id: existingByPaprikaId.get(paprikaRecipe.uid)! },
          data: buildRecipeData(paprikaRecipe),
        })
      )
    )
    for (const r of batch) {
      syncResults.updated++
      updatedRecipes.push({ name: r.name, paprikaId: r.uid })
    }
  }

  for (let i = 0; i < toCreate.length; i += WRITE_BATCH_SIZE) {
    const batch = toCreate.slice(i, i + WRITE_BATCH_SIZE)
    await Promise.all(
      batch.map((paprikaRecipe) =>
        prisma.recipe.create({
          data: {
            ...buildRecipeData(paprikaRecipe),
            householdId,
            paprikaId: paprikaRecipe.uid,
          },
        })
      )
    )
    for (const r of batch) {
      syncResults.created++
      createdRecipes.push({ name: r.name, paprikaId: r.uid })
    }
  }

  await prisma.mealSettings.update({
    where: { householdId },
    data: { paprikaLastSync: new Date() },
  })

  return {
    success: true,
    ...syncResults,
    createdRecipes,
    updatedRecipes,
    debug: {
      manifestCount: manifest.length,
      fetchedFromApi: allRecipes.length,
      refetchedDespiteSameHash: alwaysRefetchUids.size,
      skippedUnchanged: manifest.length - needToFetch.length,
      afterFilters: filteredRecipes.length,
      minRatingUsed: minRating,
      categoryFilterUsed: categoryFilter?.length ? categoryFilter : null,
    },
    message: `Synced ${syncResults.total} recipes: ${syncResults.created} created, ${syncResults.updated} updated`,
  }
}
