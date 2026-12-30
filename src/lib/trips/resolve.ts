import { suggestSection } from '@/lib/ai/grocery-generator'
import { hasPackageSize, parseIngredientLine } from './ingredients'
import { startsWithOtherNumber } from './loose-items'
import { stripMarkers, type MealLine, type SourceHint } from './parse-lines'
import { containsName, nameSimilarity, normalizeName } from './similarity'
import type { NormalizedIngredient, TripRecipeKind, TripRecipeStatus } from './types'

/** Lowest score at which the best candidate is accepted without asking. */
export const MATCH_THRESHOLD = 0.85
/** How far ahead of the runner-up an accepted match must be. */
export const MATCH_MARGIN = 0.1
/**
 * Lowest score at which a name counts as a candidate. A name containing every
 * word of the line is a candidate at any score.
 */
export const CANDIDATE_THRESHOLD = 0.6
export const MAX_CANDIDATES = 5

// Absorbs floating-point error, so 0.95 vs 0.85 counts as a 0.10 lead.
const EPSILON = 1e-9

export interface CatalogEntry {
  id: string
  name: string
}

export interface Catalog {
  recipes: CatalogEntry[]
  simpleMeals: CatalogEntry[]
}

export interface SimpleMealDraft {
  name: string
  ingredients: NormalizedIngredient[]
  servings: number
}

export type Classification = ({ kind: 'SIMPLE_MEAL' } & SimpleMealDraft) | { kind: 'UNRESOLVED' }

/** Decides what a line with no candidate is. */
export type ClassifyLine = (line: string) => Promise<Classification>

export interface ResolvedLine {
  sourceLine: string
  kind: TripRecipeKind
  status: TripRecipeStatus
  confidence: number | null
  recipeId: string | null
  /** When NEEDS_PICK: the best simple-meal candidate, if any, as a suggestion. */
  simpleMealId: string | null
  /** Recipe candidates for NEEDS_PICK, best first. */
  candidateRecipeIds: string[]
  /** A newly drafted simple meal that isn't saved yet. */
  draftSimpleMeal: SimpleMealDraft | null
  sourceHint: SourceHint | null
  /** Items listed with the meal, as typed. They come on top of a recipe's ingredients. */
  extraItems: string[]
}

type Match = Omit<ResolvedLine, 'sourceLine' | 'sourceHint' | 'extraItems'>

export const DEFAULT_SERVINGS = 2

function parseItem(text: string): NormalizedIngredient | null {
  const item = text.trim()
  // The number belongs to the name: "2% milk", "7up".
  if (startsWithOtherNumber(item) && !hasPackageSize(item)) {
    return { name: item, quantity: null, unit: null, section: suggestSection(item), optional: false }
  }
  return parseIngredientLine(item)
}

/** Listed items as ingredients. */
export function parseItems(items: string[]): NormalizedIngredient[] {
  return items.flatMap(item => parseItem(item) ?? [])
}

interface Candidate {
  kind: 'RECIPE' | 'SIMPLE_MEAL'
  id: string
  score: number
}

function matched({ kind, id, score }: Candidate): Match {
  return {
    kind,
    status: 'MATCHED',
    confidence: score,
    recipeId: kind === 'RECIPE' ? id : null,
    simpleMealId: kind === 'SIMPLE_MEAL' ? id : null,
    candidateRecipeIds: [],
    draftSimpleMeal: null,
  }
}

const UNMATCHED: Match = {
  kind: 'UNRESOLVED',
  status: 'UNMATCHED',
  confidence: null,
  recipeId: null,
  simpleMealId: null,
  candidateRecipeIds: [],
  draftSimpleMeal: null,
}

async function resolveMeal(
  { name: text, hint, items }: MealLine,
  catalog: Catalog,
  classify?: ClassifyLine
): Promise<Match> {
  const normalized = normalizeName(text)
  const saved = hint === 'PAPRIKA'
    ? undefined
    : catalog.simpleMeals.find(m => normalized && normalizeName(m.name) === normalized)
  // The items listed now are what the meal consists of, also when it was saved before.
  const listed: Match = {
    ...UNMATCHED,
    kind: 'SIMPLE_MEAL',
    status: 'MATCHED',
    simpleMealId: saved?.id ?? null,
    draftSimpleMeal: { name: saved?.name ?? text, ingredients: parseItems(items), servings: DEFAULT_SERVINGS },
  }
  if (saved) return items.length > 0 ? listed : matched({ kind: 'SIMPLE_MEAL', id: saved.id, score: 1 })

  const findCandidates = (kind: Candidate['kind'], entries: CatalogEntry[]): Candidate[] =>
    entries
      .map(({ id, name }) => ({ kind, id, name, score: nameSimilarity(text, name) }))
      .filter(c => c.score >= CANDIDATE_THRESHOLD - EPSILON || containsName(c.name, text))

  const candidates = [
    ...findCandidates('RECIPE', catalog.recipes),
    ...(hint === 'PAPRIKA' || items.length > 0 ? [] : findCandidates('SIMPLE_MEAL', catalog.simpleMeals)),
  ]
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_CANDIDATES)

  if (candidates.length > 0) {
    const [best, runnerUp] = candidates
    const isClear = !runnerUp || best.score - runnerUp.score >= MATCH_MARGIN - EPSILON
    if (best.score >= MATCH_THRESHOLD - EPSILON && isClear) return matched(best)
    return {
      kind: best.kind,
      status: 'NEEDS_PICK',
      confidence: best.score,
      recipeId: null,
      simpleMealId: candidates.find(c => c.kind === 'SIMPLE_MEAL')?.id ?? null,
      candidateRecipeIds: candidates.filter(c => c.kind === 'RECIPE').map(c => c.id),
      draftSimpleMeal: null,
    }
  }

  if (hint === 'PAPRIKA') return UNMATCHED
  if (items.length > 0) return listed
  // A recipe on the web needs its address, not a guess.
  if (hint === 'WEB' || !classify) return UNMATCHED
  try {
    const result = await classify(text)
    if (result.kind !== 'SIMPLE_MEAL') return UNMATCHED
    const { name, ingredients, servings } = result
    return { ...UNMATCHED, kind: 'SIMPLE_MEAL', status: 'MATCHED', draftSimpleMeal: { name, ingredients, servings } }
  } catch (error) {
    console.error('Trip line classification failed:', error)
    return UNMATCHED
  }
}

/**
 * A line whose items may really be part of a recipe's name, as in the recipe
 * "Salmon - garlic, butter": use the whole line when a recipe is called that.
 */
function preferWholeName(line: MealLine, catalog: Catalog): MealLine {
  if (line.items.length === 0 || !line.items.every(item => line.sourceLine.includes(item))) return line
  const whole = stripMarkers(line.sourceLine)
  const normalized = normalizeName(whole)
  const isRecipe = catalog.recipes.some(recipe => normalizeName(recipe.name) === normalized)
  return isRecipe ? { ...line, name: whole, items: [] } : line
}

/** Resolve each pasted meal to a recipe or simple meal, in the order given. */
export function resolveLines(
  lines: MealLine[],
  catalog: Catalog,
  opts: { classify?: ClassifyLine } = {}
): Promise<ResolvedLine[]> {
  return Promise.all(
    lines.map(async pasted => {
      const line = preferWholeName(pasted, catalog)
      return {
        sourceLine: line.sourceLine,
        sourceHint: line.hint,
        extraItems: line.items,
        ...(await resolveMeal(line, catalog, opts.classify)),
      }
    })
  )
}
