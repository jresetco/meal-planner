/** What a trip keeps in `reviewState`: how its list was first resolved, and what was saved to the household from it. */
import { z } from 'zod'
import { normalizeItemName } from '@/lib/ai/grocery-generator'
import { tickLooseItems, type LooseItem } from '../loose-items'
import type { SourceHint } from '../parse-lines'
import type { ResolvedLine } from '../resolve'
import {
  LooseItemsSchema, readDraft, readExtraItems, readLooseItems, readOutcomeMemory, type Db, type TripWithLines,
} from './common'

const LineSchema = z.object({
  sourceLine: z.string(),
  kind: z.enum(['RECIPE', 'SIMPLE_MEAL', 'UNRESOLVED']),
  status: z.enum(['MATCHED', 'NEEDS_PICK', 'UNMATCHED']),
  confidence: z.number().nullable(),
  recipeId: z.string().nullable(),
  simpleMealId: z.string().nullable(),
  candidateRecipeIds: z.array(z.string()),
  draftSimpleMeal: z.unknown(),
  sourceHint: z.enum(['PAPRIKA', 'WEB']).nullable(),
  extraItems: z.array(z.string()),
})

const InitialSchema = z.object({
  label: z.string().nullable(),
  startDate: z.iso.datetime().nullable(),
  endDate: z.iso.datetime().nullable(),
  recurringItemIds: z.array(z.string()),
  looseItems: LooseItemsSchema,
  lines: z.array(LineSchema),
})

/** `updatedAt` is the row's right after it was saved: when it differs, the row was changed since and isn't undone. */
const Saved = { id: z.string(), updatedAt: z.string() }

const ReviewStateSchema = z.object({
  /** Missing on a trip made before this was stored. */
  initial: InitialSchema.optional(),
  /** Pantry staples saved from this trip. `before` is null for a new one. */
  staples: z.array(z.object({
    ...Saved,
    before: z.object({ isActive: z.boolean(), mode: z.enum(['ALWAYS_HAVE', 'CHECK_FIRST']) }).nullable(),
  })).default([]),
  /** Recurring buys saved from this trip. `before` is null for a new one, else the amount it had. */
  buys: z.array(z.object({
    ...Saved,
    before: z.object({ quantity: z.number().nullable(), unit: z.string().nullable() }).nullable(),
    /** The loose item it took over, with its choice before. */
    loose: z.object({ id: z.string(), disposition: z.enum(['RECURRING', 'UNIVERSAL', 'TRIP_ONLY']) }).nullable(),
  })).default([]),
})

export type SavedRow = z.infer<z.ZodObject<typeof Saved>>

/** What a trip keeps in `finishAdded`. */
export const readFinishAdded = (json: unknown): SavedRow[] => z.array(z.object(Saved)).safeParse(json).data ?? []

export type ReviewState = z.infer<typeof ReviewStateSchema>

export const readReviewState = (json: unknown): ReviewState =>
  ReviewStateSchema.safeParse(json ?? {}).data ?? { staples: [], buys: [] }

/** The entry for a row that this trip saved and nothing changed since. */
export const findSaved = <T extends { id: string; updatedAt: string }>(
  saved: T[],
  row: { id: string; updatedAt: Date }
): T | undefined => saved.find(entry => entry.id === row.id && entry.updatedAt === row.updatedAt.toISOString())

/** The state of a trip that has just been resolved. */
export function newReviewState(trip: {
  label: string | null
  startDate?: Date | null
  endDate?: Date | null
  recurringItemIds: string[]
  looseItems: LooseItem[]
  lines: ResolvedLine[]
}): z.input<typeof ReviewStateSchema> {
  return {
    initial: {
      ...trip,
      startDate: trip.startDate?.toISOString() ?? null,
      endDate: trip.endDate?.toISOString() ?? null,
    },
  }
}

// ───────────────────────── Discarding edits ─────────────────────────

export interface InitialTrip {
  label: string | null
  startDate: Date | null
  endDate: Date | null
  recurringItemIds: string[]
  looseItems: LooseItem[]
  lines: ResolvedLine[]
}

const sorted = (values: string[]) => [...values].sort()
const time = (date: Date | null) => date?.getTime() ?? null

/** What counts as a user's edit of a loose item. Its link to a recurring buy follows from the name. */
const looseState = ({ id, name, section, isSectionChosen, disposition, quantity, unit }: LooseItem) =>
  [id, name, section, isSectionChosen ?? false, disposition, quantity ?? null, unit ?? null]

type StoredLine = TripWithLines['recipes'][number]

function lineState(line: ResolvedLine, stored?: StoredLine) {
  const { chosen, ignoreExtras } = readOutcomeMemory(stored?.outcomeMemory)
  return [
    line.sourceLine, line.kind, line.status, line.recipeId, line.simpleMealId, line.candidateRecipeIds,
    line.sourceHint, line.extraItems, readDraft(line.draftSimpleMeal),
    stored?.servings ?? null, stored?.sourceUrl ?? null, stored?.saveSimpleMeal ?? true,
    sorted(stored?.excludedIngredients ?? []),
    // On a matched line the choice shows in what it is matched to.
    line.status === 'MATCHED' ? null : chosen ?? null,
    ignoreExtras ?? false,
  ]
}

const tripState = (trip: Omit<InitialTrip, 'lines'>, lines: unknown[]) => JSON.stringify([
  trip.label, time(trip.startDate), time(trip.endDate), sorted(trip.recurringItemIds), trip.looseItems.map(looseState), lines,
])

/**
 * The trip as it was first resolved, less what was deleted since, and whether
 * it differs from the trip now. Null when that wasn't stored.
 */
export async function loadInitial(
  db: Db,
  householdId: string,
  trip: TripWithLines
): Promise<{ initial: InitialTrip; isEdited: boolean } | null> {
  const { initial } = readReviewState(trip.reviewState)
  if (!initial) return null

  const inUse = new Set(trip.recipes.flatMap(line => [line.recipeId ?? [], line.candidateRecipeIds].flat()))
  const recipeIds = initial.lines.flatMap(line => [line.recipeId ?? [], line.candidateRecipeIds].flat())
  const mealIds = initial.lines.flatMap(line => line.simpleMealId ?? [])
  const [recipes, meals, buys] = await Promise.all([
    db.recipe.findMany({
      where: { householdId, id: { in: [...new Set([...recipeIds, ...inUse])] } }, select: { id: true, isActive: true },
    }),
    db.simpleMeal.findMany({ where: { householdId, id: { in: mealIds } }, select: { id: true } }),
    db.recurringGroceryItem.findMany({ where: { householdId, isActive: true }, select: { id: true, name: true } }),
  ])
  const stored = new Set(recipes.map(recipe => recipe.id))
  // A recipe the user deleted isn't brought back, but a line that still has it keeps it.
  const usable = new Set(recipes.filter(recipe => recipe.isActive || inUse.has(recipe.id)).map(recipe => recipe.id))
  const storedMeals = new Set(meals.map(meal => meal.id))
  const active = new Set(buys.map(buy => buy.id))

  const lines = initial.lines.map((line): ResolvedLine => {
    const draftSimpleMeal = readDraft(line.draftSimpleMeal)
    const recipeId = line.recipeId !== null && usable.has(line.recipeId) ? line.recipeId : null
    const simpleMealId = line.simpleMealId !== null && storedMeals.has(line.simpleMealId) ? line.simpleMealId : null
    const candidateRecipeIds = line.candidateRecipeIds.filter(id => usable.has(id))
    const next = { ...line, draftSimpleMeal, recipeId, simpleMealId, candidateRecipeIds }
    const isLeft = recipeId ?? simpleMealId ?? draftSimpleMeal ?? candidateRecipeIds.at(0)
    return isLeft ? next : { ...next, kind: 'UNRESOLVED', status: 'UNMATCHED', confidence: null }
  })
  const looseItems = initial.looseItems.map((item): LooseItem => {
    const buy = buys.find(({ id }) => id === item.recurringItemId) ??
      buys.find(({ name }) => normalizeItemName(name) === normalizeItemName(item.name))
    return { ...item, recurringItemId: buy?.id }
  })
  const start: InitialTrip = {
    label: initial.label,
    startDate: initial.startDate === null ? null : new Date(initial.startDate),
    endDate: initial.endDate === null ? null : new Date(initial.endDate),
    recurringItemIds: tickLooseItems(initial.recurringItemIds.filter(id => active.has(id)), looseItems),
    looseItems,
    lines,
  }

  const now = {
    label: trip.label,
    startDate: trip.startDate,
    endDate: trip.endDate,
    recurringItemIds: trip.recurringItemIds.filter(id => active.has(id)),
    looseItems: readLooseItems(trip.looseItems),
  }
  const linesNow = trip.recipes.map(line => lineState({
    ...line,
    sourceHint: line.sourceHint as SourceHint | null,
    candidateRecipeIds: line.candidateRecipeIds.filter(id => stored.has(id)),
    draftSimpleMeal: readDraft(line.draftSimpleMeal),
    extraItems: readExtraItems(line.extraItems),
  }, line))
  return { initial: start, isEdited: tripState(now, linesNow) !== tripState(start, lines.map(line => lineState(line))) }
}
