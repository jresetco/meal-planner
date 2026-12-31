/**
 * Paprika 3 API Client
 * Based on unofficial API documentation:
 * - https://gist.github.com/mattdsteele/7386ec363badfdeaad05a418b9a1f30a
 * - https://github.com/Syfaro/paprika-rs
 */

import { gzipSync } from 'node:zlib'
import type { PaprikaRecipePayload } from './recipe-payload'
import {
  fetchRecipesResilient,
  parseRetryAfter,
  PaprikaHttpError,
  PaprikaInvalidResponseError,
  type FetchProgress,
  type RecipeFetchFailure,
  type RecipeFetchStats,
  type RetryPolicy,
} from './recipe-fetcher'

export { PaprikaAuthExpiredError, PaprikaHttpError } from './recipe-fetcher'

export interface PaprikaRecipe {
  uid: string
  name: string
  ingredients: string
  directions: string
  servings: string
  rating: number
  difficulty: string
  prep_time: string
  cook_time: string
  total_time: string
  source: string
  source_url: string
  image_url: string
  photo: string // Base64 encoded image
  photo_large: string
  categories: string[]
  created: string
  hash: string
  on_favorites: boolean
  in_trash: boolean
}

interface PaprikaAuthResponse {
  result: {
    token: string
  }
}

interface PaprikaRecipesResponse {
  result: PaprikaRecipe[]
}

/** Recipe list endpoint returns only uid+hash; full details come from /sync/recipe/{uid}/ */
export interface PaprikaRecipeManifest {
  uid: string
  hash: string
  in_trash?: boolean
}

/** Paprika answered with an error, so nothing was stored. The message is Paprika's own. */
export class PaprikaRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaprikaRefusedError'
  }
}

/** Shorter than for downloads: an import has to finish within Railway's 5-minute limit. */
const RECIPE_WRITE_TIMEOUT_MS = 40_000

/** Per-request timeout for a single recipe download. */
const RECIPE_REQUEST_TIMEOUT_MS = 90_000

export interface GetRecipesOptions {
  /** Max parallel recipe requests (default 8). Lowered automatically when Paprika throttles. */
  concurrency?: number
  /** Map of paprikaId -> hash; skip fetch if hash matches (incremental sync). */
  existingHashes?: Record<string, string>
  /**
   * Manifest uids to fetch even when hash is unchanged. Use when Paprika does not bump
   * the hash on category-only edits (so the planner category filter can pick up moves).
   */
  alwaysRefetchUids?: ReadonlySet<string>
  /** Already-fetched manifest; avoids a second /sync/recipes/ call. */
  manifest?: PaprikaRecipeManifest[]
  onProgress?: (p: FetchProgress) => void
  retry?: RetryPolicy
}

function redactPaprikaResult(result: unknown): unknown {
  if (result && typeof result === 'object' && 'token' in (result as object)) {
    return { ...(result as object), token: '[redacted]' }
  }
  if (typeof result === 'string' && (result as string).length > 8) {
    return '[redacted]'
  }
  return result
}

export class PaprikaClient {
  private baseUrl = 'https://www.paprikaapp.com/api/v2'
  private token: string | null = null

  /**
   * Authenticate with Paprika
   * Note: Paprika requires an iOS User-Agent for login requests to be accepted
   */
  async login(email: string, password: string): Promise<void> {
    // Trim and validate inputs (keep original case for email as Paprika may be case-sensitive)
    const cleanEmail = email.trim()
    const cleanPassword = password.trim()
    
    if (!cleanEmail || !cleanPassword) {
      throw new Error('Email and password are required')
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(cleanEmail)) {
      throw new Error('Invalid email address format')
    }
    
    if (process.env.NODE_ENV !== 'production') {
      console.log('Attempting Paprika login for:', cleanEmail)
    }
    
    // Paprika requires an iOS User-Agent for login requests
    // Using a realistic iOS User-Agent string
    const iosUserAgent = 'Paprika/3.8.0 (iPhone; iOS 17.0; Scale/3.00)'
    
    try {
      const response = await fetch(`${this.baseUrl}/account/login/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': iosUserAgent,
          'Accept': 'application/json',
        },
        body: new URLSearchParams({
          email: cleanEmail,
          password: cleanPassword,
        }).toString(),
      })

      // Try to parse response as JSON, but handle non-JSON responses
      let data: any
      const contentType = response.headers.get('content-type')
      
      if (contentType && contentType.includes('application/json')) {
        data = await response.json()
      } else {
        const text = await response.text()
        console.error('Non-JSON response from Paprika:', text)
        throw new Error(`Paprika API returned non-JSON response: ${response.status} ${text.substring(0, 200)}`)
      }
      
      if (process.env.NODE_ENV !== 'production') {
        console.log('Paprika API response status:', response.status)
        const redacted =
          typeof data === 'object' && data !== null
            ? JSON.stringify(
                { ...data, token: data.token ? '[redacted]' : undefined, result: redactPaprikaResult(data.result) },
                null,
                2
              )
            : String(data)
        console.log('Paprika API response data (redacted):', redacted)
      }
      
      // Check for error response first
      if (data.error) {
        const errorMsg = data.error.message || data.error || JSON.stringify(data.error)
        if (errorMsg.toLowerCase().includes('email') || errorMsg.toLowerCase().includes('invalid')) {
          throw new Error(`Invalid email address or password. Please verify your Paprika Cloud Sync credentials are correct and that Cloud Sync is enabled in your Paprika app.`)
        }
        throw new Error(`Paprika API error: ${errorMsg}`)
      }
      
      if (!response.ok) {
        // Provide more specific error messages based on status code
        if (response.status === 401 || response.status === 403) {
          throw new Error('Invalid email address or password. Please check your Paprika Cloud Sync credentials.')
        } else if (response.status === 404) {
          throw new Error('Paprika API endpoint not found. The API may have changed.')
        } else if (response.status >= 500) {
          throw new Error('Paprika server error. Please try again later.')
        }
        throw new Error(`Paprika authentication failed: ${response.status} ${JSON.stringify(data)}`)
      }
      
      // Handle different possible success response structures
      if (data.token) {
        this.token = data.token
      } else if (data.result && data.result.token) {
        this.token = data.result.token
      } else if (data.result && typeof data.result === 'string') {
        // Some versions return token directly in result
        this.token = data.result
      } else {
        throw new Error(`Unexpected Paprika API response structure. Expected token but got: ${JSON.stringify(data)}`)
      }
      
      if (!this.token) {
        throw new Error('Authentication succeeded but no token was returned')
      }
      
      if (process.env.NODE_ENV !== 'production') {
        console.log('Paprika authentication successful')
      }
    } catch (error) {
      // Re-throw if it's already our custom error
      if (error instanceof Error) {
        throw error
      }
      // Handle network errors
      throw new Error(`Network error connecting to Paprika: ${error}`)
    }
  }

  /**
   * Get categories (uid -> name mapping). Recipe categories are UUIDs; we need this to filter by name.
   */
  async getCategories(): Promise<Record<string, string>> {
    if (!this.token) {
      throw new Error('Not authenticated. Call login() first.')
    }

    const response = await fetch(`${this.baseUrl}/sync/categories/`, {
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/json',
      },
    })

    if (!response.ok) {
      // Categories endpoint may not exist in all API versions; return empty map
      if (response.status === 404) {
        return {}
      }
      const errorText = await response.text()
      throw new Error(`Failed to fetch categories from Paprika: ${response.status} ${errorText.substring(0, 200)}`)
    }

    const data = await response.json()
    const raw = data?.result ?? data
    const list = Array.isArray(raw) ? raw : []

    const map: Record<string, string> = {}
    for (const cat of list) {
      const uid = cat?.uid ?? cat?.id
      const name = cat?.name ?? ''
      if (uid && name) {
        map[uid] = name
      }
    }
    return map
  }

  /**
   * Get Paprika's per-type change counters (recipes, categories, photos, ...).
   * One cheap request; a counter goes up when that type of data changes.
   */
  async getSyncStatus(): Promise<Record<string, number>> {
    if (!this.token) {
      throw new Error('Not authenticated. Call login() first.')
    }

    const response = await fetch(`${this.baseUrl}/sync/status/`, {
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/json',
      },
    })

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      throw new PaprikaHttpError(
        `Failed to fetch sync status from Paprika: ${response.status} ${errorText.substring(0, 200)}`,
        response.status,
        parseRetryAfter(response.headers.get('retry-after'))
      )
    }

    const data = await response.json()
    const raw = data?.result ?? data
    const counters: Record<string, number> = {}
    if (raw && typeof raw === 'object') {
      for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof value === 'number') counters[key] = value
      }
    }
    return counters
  }

  /**
   * Get recipe manifest (uid + hash only). The /sync/recipes/ endpoint returns minimal data.
   * Used for incremental sync: compare hashes to skip unchanged recipes.
   */
  async getRecipeManifest(): Promise<PaprikaRecipeManifest[]> {
    if (!this.token) {
      throw new Error('Not authenticated. Call login() first.')
    }

    const response = await fetch(`${this.baseUrl}/sync/recipes/`, {
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/json',
      },
    })

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error('Authentication token expired. Please sync again.')
      }
      const errorText = await response.text()
      throw new Error(`Failed to fetch recipes from Paprika: ${response.status} ${errorText.substring(0, 200)}`)
    }

    const data = await response.json()
    const result = data?.result ?? data
    const list = Array.isArray(result) ? result : []

    return list.filter((r: PaprikaRecipeManifest) => !r.in_trash)
  }

  /**
   * Get recipes with full details. The list endpoint returns only uid+hash;
   * we fetch each recipe individually to get name, categories, ingredients, etc.
   * Returns only the recipes; see getRecipesDetailed for failures and diagnostics.
   */
  async getRecipes(options: GetRecipesOptions = {}): Promise<PaprikaRecipe[]> {
    return (await this.getRecipesDetailed(options)).recipes
  }

  /**
   * Like getRecipes, but also returns the recipes that could not be downloaded (with the
   * reason) and fetch statistics. See recipe-fetcher.ts for the retry and throttling behavior.
   * Throws PaprikaAuthExpiredError if the token stops working mid-way.
   */
  async getRecipesDetailed(options: GetRecipesOptions = {}): Promise<{
    recipes: PaprikaRecipe[]
    failures: RecipeFetchFailure[]
    stats: RecipeFetchStats
  }> {
    const { concurrency = 8, existingHashes = {}, alwaysRefetchUids = new Set<string>() } = options
    const manifest = options.manifest ?? (await this.getRecipeManifest())

    // Fetch when hash changed, or when caller needs fresh details (categories, etc.)
    const toFetch = manifest.filter(
      (m) => existingHashes[m.uid] !== m.hash || alwaysRefetchUids.has(m.uid)
    )

    const { recipes, failures, stats } = await fetchRecipesResilient({
      uids: toFetch.map((m) => m.uid),
      fetchOne: (uid) => this.getRecipe(uid),
      concurrency,
      retry: options.retry,
      onProgress: options.onProgress,
    })

    // Keep manifest order
    return {
      recipes: toFetch
        .map((m) => recipes.get(m.uid))
        .filter((r): r is PaprikaRecipe => Boolean(r && !r.in_trash)),
      failures,
      stats,
    }
  }

  /**
   * Get a single recipe with full details
   */
  async getRecipe(uid: string): Promise<PaprikaRecipe> {
    if (!this.token) {
      throw new Error('Not authenticated. Call login() first.')
    }

    const response = await fetch(`${this.baseUrl}/sync/recipe/${uid}/`, {
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Accept': 'application/json',
      },
      signal: AbortSignal.timeout(RECIPE_REQUEST_TIMEOUT_MS),
    })

    if (!response.ok) {
      const retryAfterMs = parseRetryAfter(response.headers.get('retry-after'))
      if (response.status === 401 || response.status === 403) {
        throw new PaprikaHttpError('Authentication token expired. Please sync again.', response.status, retryAfterMs)
      }
      const errorText = await response.text().catch(() => '')
      throw new PaprikaHttpError(
        `Failed to fetch recipe ${uid} from Paprika: ${response.status} ${errorText.substring(0, 200)}`,
        response.status,
        retryAfterMs
      )
    }

    const data = await response.json()

    if (!data.result) {
      throw new PaprikaInvalidResponseError(`Invalid response format for recipe ${uid}`)
    }

    return data.result
  }

  /**
   * Look up one recipe before writing it. Reads the full list, trashed recipes included. Throws
   * if Paprika cannot be read, so a failed lookup is never mistaken for "absent".
   */
  async findRecipe(uid: string): Promise<{ state: 'absent' | 'trashed' } | { state: 'found'; recipe: PaprikaRecipe }> {
    if (!this.token) {
      throw new Error('Not authenticated. Call login() first.')
    }

    const response = await fetch(`${this.baseUrl}/sync/recipes/`, {
      headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(RECIPE_REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) {
      throw new PaprikaHttpError(
        `Failed to read the recipe list from Paprika: ${response.status}`,
        response.status,
        parseRetryAfter(response.headers.get('retry-after'))
      )
    }
    const data = await response.json().catch(() => null)
    if (!Array.isArray(data?.result)) {
      throw new PaprikaInvalidResponseError('Invalid response format for the recipe list')
    }

    // An empty list is more likely a fault than an empty account, and a wrong "absent" could overwrite
    if (!data.result.length) throw new PaprikaInvalidResponseError('Paprika sent an empty recipe list')

    const entry = (data.result as PaprikaRecipeManifest[]).find((r) => r.uid?.toUpperCase() === uid.toUpperCase())
    if (!entry) return { state: 'absent' }
    if (entry.in_trash) return { state: 'trashed' }
    const recipe = await this.getRecipe(entry.uid)
    return recipe.in_trash ? { state: 'trashed' } : { state: 'found', recipe }
  }

  /**
   * Create or overwrite one recipe. `payload` must hold Paprika's full field set
   * (see recipe-payload.ts); the API stores exactly what it is sent.
   * Paprika takes the recipe as gzipped JSON in a multipart field named "data". A photo goes in the
   * same request as "photo_upload", under the filename stored in payload.photo. This format comes
   * from community notes, which disagree about photos, and has not been tried on a live account.
   * One attempt only: retrying writes could trip Paprika's throttling for the regular sync.
   */
  async saveRecipe(payload: PaprikaRecipePayload, photo?: Uint8Array): Promise<void> {
    if (!this.token) {
      throw new Error('Not authenticated. Call login() first.')
    }

    const form = new FormData()
    form.append('data', new Blob([new Uint8Array(gzipSync(JSON.stringify(payload)))]), 'data')
    if (photo) {
      if (!payload.photo) throw new Error('payload.photo must name the photo being uploaded')
      form.append('photo_upload', new Blob([new Uint8Array(photo)], { type: 'image/jpeg' }), payload.photo)
    }

    const response = await fetch(`${this.baseUrl}/sync/recipe/${payload.uid}/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/json' },
      body: form,
      signal: AbortSignal.timeout(RECIPE_WRITE_TIMEOUT_MS),
    })

    const text = await response.text().catch(() => '')
    if (!response.ok) {
      throw new PaprikaHttpError(
        `Paprika rejected the recipe: ${response.status} ${text.substring(0, 200)}`,
        response.status,
        parseRetryAfter(response.headers.get('retry-after'))
      )
    }

    // Paprika reports some failures as HTTP 200 with an "error" object; success is {"result": true}.
    let data: { result?: unknown; error?: { message?: string } | string } | null = null
    try {
      data = JSON.parse(text)
    } catch {
      // handled below
    }
    if (data?.result !== true) {
      if (data?.error) {
        const reason = typeof data.error === 'string' ? data.error : data.error.message
        throw new PaprikaRefusedError(`Paprika did not accept the recipe: ${(reason ?? 'no reason given').substring(0, 200)}`)
      }
      // Neither yes nor no: the recipe may have been stored
      throw new PaprikaInvalidResponseError('Paprika sent an unclear answer to the save')
    }
  }

  /** Ask Paprika to tell signed-in devices to sync now. */
  async notifyDevices(): Promise<void> {
    if (!this.token) {
      throw new Error('Not authenticated. Call login() first.')
    }
    const response = await fetch(`${this.baseUrl}/sync/notify/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) throw new PaprikaHttpError(`Paprika notify failed: ${response.status}`, response.status)
  }

  /**
   * Filter recipes by rating and categories.
   * - Recipe categories from Paprika API are UUIDs, not names. Pass categoryMap (uid->name) to filter by name.
   * - Filter category "*" means "all" - skip category filter when present.
   * - Empty categories filter = include all (no category filter applied).
   */
  filterRecipes(
    recipes: PaprikaRecipe[],
    options: {
      minRating?: number
      categories?: string[]
      categoryMap?: Record<string, string> // uid -> name, for mapping recipe category UUIDs
    } = {}
  ): PaprikaRecipe[] {
    let filtered = recipes

    // Filter by minimum rating
    if (options.minRating !== undefined) {
      filtered = filtered.filter((recipe) => (recipe.rating ?? 0) >= options.minRating!)
    }

    // Filter by categories. "*" is part of the category name (Paprika uses it for sorting), not a wildcard.
    const filterCats = (options.categories ?? [])
      .map((c) => (c ?? '').trim())
      .filter(Boolean)

    if (filterCats.length > 0 && options.categoryMap) {
      // Recipe categories are UUIDs; map to names for matching
      const catMap = options.categoryMap
      filtered = filtered.filter((recipe) => {
        const recipeCats = recipe.categories ?? []
        const recipeNames = recipeCats
          .map((uid) => catMap[uid] ?? '')
          .filter(Boolean)
        const matches = recipeNames.some((name) =>
          filterCats.some((fc) =>
            name.toLowerCase().includes(fc.toLowerCase())
          )
        )
        return matches
      })
    } else if (filterCats.length > 0 && !options.categoryMap) {
      // Category filter set but no map - recipes may have UUIDs. Include recipes with any category.
      // Fallback: if recipe.categories contains string that looks like a name (not UUID), match it
      const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s)
      filtered = filtered.filter((recipe) => {
        const recipeCats = recipe.categories ?? []
        return recipeCats.some((cat) => {
          if (isUuid(cat)) return false // Can't match UUID to name
          return filterCats.some((fc) => cat.toLowerCase().includes(fc.toLowerCase()))
        })
      })
    }

    return filtered
  }

  /**
   * Parse ingredients string into array
   */
  parseIngredients(ingredientsString: string): Array<{ name: string; quantity?: string; unit?: string }> {
    if (!ingredientsString) return []

    return ingredientsString
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => {
        // Simple parsing - just store as name for now
        // More sophisticated parsing could extract quantity/unit
        return { name: line.trim() }
      })
  }
}

/**
 * Create and authenticate a Paprika client
 */
export async function createPaprikaClient(email: string, password: string): Promise<PaprikaClient> {
  const client = new PaprikaClient()
  await client.login(email, password)
  return client
}
