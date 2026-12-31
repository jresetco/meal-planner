import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({
  paprikaRecipeCache: { findMany: vi.fn(), upsert: vi.fn() },
  recipe: { findMany: vi.fn(), update: vi.fn(), create: vi.fn() },
  mealSettings: { update: vi.fn() },
}))
vi.mock('@/lib/db', () => ({ default: db }))

import { PaprikaClient, PaprikaHttpError, type PaprikaRecipe } from './client'
import { runPaprikaSync, type PaprikaSyncProgress } from './sync'

const PLANNER = 'cat-planner'
const OTHER = 'cat-other'

function recipe(uid: string, cat: string): PaprikaRecipe {
  return {
    uid, name: `Recipe ${uid}`, ingredients: '1 egg', directions: 'Mix', servings: '2', rating: 4,
    difficulty: '', prep_time: '', cook_time: '', total_time: '', source: '', source_url: '',
    image_url: '', photo: '', photo_large: '', categories: [cat], created: '', hash: `h-${uid}`,
    on_favorites: false, in_trash: false,
  }
}

/** Paprika library: a (in DB), b (cached, filtered out last time, now recategorized), c (new). */
function fakeClient(library: Record<string, PaprikaRecipe>) {
  const client = new PaprikaClient()
  const fetched: string[] = []
  vi.spyOn(client, 'getRecipeManifest').mockResolvedValue(
    Object.values(library).map((r) => ({ uid: r.uid, hash: r.hash }))
  )
  vi.spyOn(client, 'getCategories').mockResolvedValue({ [PLANNER]: '*Add to Meal Planner App', [OTHER]: 'Desserts' })
  vi.spyOn(client, 'getRecipe').mockImplementation(async (uid) => {
    fetched.push(uid)
    return library[uid]
  })
  return { client, fetched }
}

describe('runPaprikaSync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    db.paprikaRecipeCache.findMany.mockResolvedValue([
      { paprikaId: 'a', paprikaHash: 'h-a' },
      { paprikaId: 'b', paprikaHash: 'h-b' },
    ])
    db.recipe.findMany.mockImplementation(async (args: { select: Record<string, boolean> }) =>
      args.select.id
        ? [{ id: 'db-a', paprikaId: 'a' }]
        : [{ paprikaId: 'a', paprikaHash: 'h-a', name: 'Recipe a' }]
    )
  })

  it('stores Paprika\'s yield text and reads servings from it, also for recipes already in the app', async () => {
    const { client } = fakeClient({
      a: { ...recipe('a', PLANNER), servings: ' Serves 6 ' },
      c: { ...recipe('c', PLANNER), servings: '8 slices' },
      d: { ...recipe('d', PLANNER), servings: '' },
    })

    await runPaprikaSync({
      householdId: 'hh',
      paprika: client,
      settings: { paprikaCategories: ['*Add to Meal Planner App'], paprikaMinRating: null },
      onProgress: () => {},
    })

    expect(db.recipe.update.mock.calls[0][0].data).toMatchObject({ yieldText: 'Serves 6', servings: 6 })
    const created = db.recipe.create.mock.calls.map((c) => c[0].data)
    expect(created.find((d) => d.name === 'Recipe c')).toMatchObject({ yieldText: '8 slices', servings: 8 })
    expect(created.find((d) => d.name === 'Recipe d')).toMatchObject({ yieldText: null, servings: 2 })
  })

  it('refetches same-hash recipes so category-only moves are picked up, and reports progress', async () => {
    const { client, fetched } = fakeClient({
      a: recipe('a', PLANNER),
      b: recipe('b', PLANNER), // hash unchanged, but now in the planner category
      c: recipe('c', OTHER),
    })
    const progress: PaprikaSyncProgress[] = []

    const result = await runPaprikaSync({
      householdId: 'hh',
      paprika: client,
      settings: { paprikaCategories: ['*Add to Meal Planner App'], paprikaMinRating: null },
      onProgress: (p) => progress.push(p),
    })

    expect(fetched.sort()).toEqual(['a', 'b', 'c'])
    expect(client.getRecipeManifest).toHaveBeenCalledTimes(1) // manifest reused, not refetched
    expect(result.updatedRecipes.map((r) => r.paprikaId)).toEqual(['a'])
    expect(result.createdRecipes.map((r) => r.paprikaId)).toEqual(['b'])
    expect(result.debug).toMatchObject({ manifestCount: 3, fetchedFromApi: 3, afterFilters: 2 })
    expect(db.paprikaRecipeCache.upsert).toHaveBeenCalledTimes(3)
    expect(db.mealSettings.update).toHaveBeenCalledTimes(1)

    const downloads = progress.filter((p) => p.toFetchCount !== undefined)
    expect(downloads.at(0)).toMatchObject({ fetchedCount: 0, toFetchCount: 3 })
    expect(downloads.at(-1)).toMatchObject({ fetchedCount: 3, toFetchCount: 3 })
    expect(progress.at(-1)?.phase).toBe('Saving recipes')
  })

  it('without a category filter, skips unchanged recipes that are not in the DB', async () => {
    const { client, fetched } = fakeClient({ a: recipe('a', PLANNER), b: recipe('b', OTHER) })

    await runPaprikaSync({
      householdId: 'hh',
      paprika: client,
      settings: { paprikaCategories: [], paprikaMinRating: null },
    })

    expect(fetched).toEqual(['a'])
  })

  it('a failed download leaves that recipe and its cache hash alone, and the run is partial', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client } = fakeClient({ a: recipe('a', PLANNER), b: recipe('b', PLANNER), c: recipe('c', OTHER) })
    const realGetRecipe = vi.mocked(client.getRecipe).getMockImplementation()!
    vi.mocked(client.getRecipe).mockImplementation(async (uid) => {
      if (uid === 'a') throw new PaprikaHttpError('Failed to fetch recipe a from Paprika: 404', 404) // not retried
      return realGetRecipe(uid)
    })

    const result = await runPaprikaSync({
      householdId: 'hh',
      paprika: client,
      settings: { paprikaCategories: ['*Add to Meal Planner App'], paprikaMinRating: null },
    })

    expect(result.outcome).toBe('partial')
    expect(result.failedCount).toBe(1)
    expect(result.failedRecipes).toEqual([{ paprikaId: 'a', name: 'Recipe a', kind: 'not_found', status: 404 }])
    expect(result.failedRecipesTruncated).toBe(false)
    expect(result.message).toContain('(1 failed to download)')
    expect(result.diagnostics.failureSample).toMatchObject([{ uid: 'a', kind: 'not_found', status: 404 }])

    // Recipe 'a' (already in the app) is not overwritten, and its cache hash is not touched,
    // so the next sync fetches it again.
    expect(db.recipe.update).not.toHaveBeenCalled()
    const cachedUids = db.paprikaRecipeCache.upsert.mock.calls.map(
      (call) => (call[0] as { where: { householdId_paprikaId: { paprikaId: string } } }).where.householdId_paprikaId.paprikaId
    )
    expect(cachedUids.sort()).toEqual(['b', 'c'])
    expect(result.createdRecipes.map((r) => r.paprikaId)).toEqual(['b'])
  })

  it('a clean run is complete with no failures', async () => {
    const { client } = fakeClient({ a: recipe('a', PLANNER) })
    const result = await runPaprikaSync({
      householdId: 'hh',
      paprika: client,
      settings: { paprikaCategories: [], paprikaMinRating: null },
    })
    expect(result).toMatchObject({ outcome: 'complete', failedCount: 0, failedRecipes: [] })
  })

  it('lets errors propagate so the caller can mark the run FAILED', async () => {
    const { client } = fakeClient({ a: recipe('a', PLANNER) })
    vi.mocked(client.getRecipeManifest).mockRejectedValue(new Error('Authentication token expired. Please sync again.'))

    await expect(
      runPaprikaSync({ householdId: 'hh', paprika: client, settings: { paprikaCategories: [], paprikaMinRating: null } })
    ).rejects.toThrow('Authentication token expired')
    expect(db.mealSettings.update).not.toHaveBeenCalled()
  })
})
