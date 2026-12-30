import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { normalizeItemName } from '@/lib/ai/grocery-generator'
import prisma from '@/lib/db'
import { tickLooseItems, type LooseItem } from '../loose-items'
import { parseOutline, readOutline, type MealLine, type SourceHint } from '../parse-lines'
import {
  DEFAULT_SERVINGS, parseItems, resolveLines, type ClassifyLine, type ResolvedLine, type SimpleMealDraft,
} from '../resolve'
import { normalizeName } from '../similarity'
import type { TripRecipeKind, TripRecipeStatus } from '../types'
import {
  changeHousehold, checkDates, findTrip, invalid, isReady, LineMealSchema, notFound, readDraft, readExtraItems,
  readIngredients, readLooseItems, readOutcomeMemory, toJson, wrongStatus,
  type AiHelpers, type Db, type Failure, type LineMealInput, type LineOutcome, type OutcomeMemory, type Result,
  type TripWithLines,
} from './common'
import { changeExtras } from './extras'
import { knownIngredients, loadRecipeIngredients, writeDerivedItems } from './list'
import { addTripOnlyItems, collectLooseItems, saveLooseItems } from './loose'
import { getTrip, type TripDetail } from './read'
import { loadInitial, newReviewState } from './review-state'

const NO_LINES = 'Paste at least one recipe name'
const WebAddress = z.url({ protocol: /^https?$/ })

/** Resolve lines against the household's recipes and saved simple meals. May wait for the AI. */
async function resolveForHousehold(
  householdId: string,
  lines: MealLine[],
  { classify }: AiHelpers
): Promise<ResolvedLine[]> {
  const [recipes, simpleMeals] = await Promise.all([
    prisma.recipe.findMany({ where: { householdId, isActive: true }, select: { id: true, name: true } }),
    prisma.simpleMeal.findMany({ where: { householdId }, select: { id: true, name: true, servings: true } }),
  ])
  const resolved = await resolveLines(lines, { recipes, simpleMeals }, { classify })
  return resolved.map((line): ResolvedLine => {
    const { draftSimpleMeal: draft } = line
    if (!draft) return line
    const name = normalizeName(draft.name)
    const saved = simpleMeals.find(meal => normalizeName(meal.name) === name)
    // A draft that can't be saved later must not count as a match.
    if (!name || !readDraft(draft)?.ingredients.length) {
      return { ...line, kind: 'UNRESOLVED', status: 'UNMATCHED', simpleMealId: null, draftSimpleMeal: null }
    }
    // Listed items replace a saved meal's ingredients when the trip is built.
    if (line.extraItems.length > 0) {
      return { ...line, draftSimpleMeal: { ...draft, servings: saved?.servings ?? draft.servings } }
    }
    // Building saves drafts by name, so use a saved meal of that name instead of overwriting it.
    return saved ? { ...line, simpleMealId: saved.id, draftSimpleMeal: null } : line
  })
}

/** The name a line's drafted meal is saved under, or null without a draft. */
function draftName(line: { draftSimpleMeal: unknown }): string | null {
  const draft = readDraft(line.draftSimpleMeal)
  return draft && normalizeName(draft.name)
}

/** Give lines that drafted a meal of the same name one draft: the trip's own, else the first. */
function shareDrafts(lines: ResolvedLine[], existing: TripWithLines['recipes'] = []): ResolvedLine[] {
  const drafts = new Map<string, SimpleMealDraft>()
  for (const line of [...existing, ...lines]) {
    const name = draftName(line)
    const draft = readDraft(line.draftSimpleMeal)
    if (name && draft && !drafts.has(name)) drafts.set(name, draft)
  }
  return lines.map(line => {
    const name = draftName(line)
    return name ? { ...line, draftSimpleMeal: drafts.get(name) ?? line.draftSimpleMeal } : line
  })
}

function matchData(line: ResolvedLine) {
  const { kind, status, confidence, recipeId, simpleMealId, candidateRecipeIds, draftSimpleMeal } = line
  return {
    kind, status, confidence, recipeId, simpleMealId, candidateRecipeIds,
    sourceHint: line.sourceHint,
    extraItems: line.extraItems.length > 0 ? line.extraItems : Prisma.DbNull,
    draftSimpleMeal: draftSimpleMeal ? toJson(draftSimpleMeal) : Prisma.DbNull,
  }
}

const newLines = (tripId: string, lines: ResolvedLine[], firstPosition: number) =>
  lines.map((line, i) => ({
    tripId, position: firstPosition + i, sourceLine: line.sourceLine, ...matchData(line),
  }))

/**
 * Change a trip's lines and, when the trip is active, update its list in the
 * same transaction. `newRecipeIds` are recipes the change brings in.
 */
export async function changeLines(
  householdId: string,
  tripId: string,
  ai: AiHelpers,
  newRecipeIds: (string | null)[],
  change: (tx: Db, trip: TripWithLines) => Promise<Failure | void>
): Promise<Result<TripDetail>> {
  const before = await findTrip(prisma, householdId, tripId)
  if (!before) return notFound('Trip')
  const prepared = before.status === 'ACTIVE'
    ? await loadRecipeIngredients(householdId, before.recipes, newRecipeIds, ai.aiNormalize)
    : new Map()

  const failure = await changeHousehold(householdId, async tx => {
    const trip = await findTrip(tx, householdId, tripId)
    if (!trip) return notFound('Trip')
    if (trip.status === 'FINISHED') return wrongStatus('A finished trip is read-only')
    const failed = await change(tx, trip)
    if (failed) return failed
    if (trip.status === 'ACTIVE') await writeDerivedItems(tx, householdId, tripId, prepared)
  })
  return failure ?? getTrip(householdId, tripId)
}

/** Resolve pasted text into a new trip for review, replacing the trip under review if there is one. */
export async function createReviewTrip(
  householdId: string,
  input: { text: string; label?: string | null; startDate?: Date | null; endDate?: Date | null; pinToPaprika?: boolean },
  ai: AiHelpers = {}
): Promise<Result<TripDetail>> {
  // A blank paste is allowed: a trip with no recipes holds only recurring and universal items.
  const problem = checkDates(input.startDate, input.endDate)
  if (problem) return invalid(problem)
  const outline = await readOutline(input.text, ai.aiStructure)
  const lines = shareDrafts(await resolveForHousehold(householdId, outline.meals, ai))

  const tripId = await changeHousehold(householdId, async tx => {
    const old = await tx.shoppingTrip.findMany({ where: { householdId, status: 'REVIEW' } })
    const listIds = old.flatMap(trip => trip.groceryListId ?? [])
    await tx.shoppingTrip.deleteMany({ where: { householdId, id: { in: old.map(trip => trip.id) } } })
    if (listIds.length > 0) await tx.groceryList.deleteMany({ where: { id: { in: listIds } } })

    const ticked = await tx.recurringGroceryItem.findMany({
      where: { householdId, isActive: true, defaultTicked: true },
    })
    const looseItems = await collectLooseItems(tx, householdId, [], outline)
    const details = {
      label: input.label?.trim() || null,
      startDate: input.startDate,
      endDate: input.endDate,
      recurringItemIds: tickLooseItems(ticked.map(item => item.id), looseItems),
    }
    const trip = await tx.shoppingTrip.create({
      data: {
        ...details,
        householdId,
        pastedText: input.text,
        pinToPaprika: input.pinToPaprika,
        looseItems: toJson(looseItems),
        reviewState: toJson(newReviewState({ ...details, looseItems, lines })),
      },
    })
    await tx.tripRecipe.createMany({ data: newLines(trip.id, lines, 0) })
    return trip.id
  })
  return getTrip(householdId, tripId)
}

/**
 * Put a trip under review back to how its list was first resolved. Pantry
 * staples and recurring buys saved meanwhile stay with the household.
 */
export function discardEdits(householdId: string, tripId: string): Promise<Result<TripDetail>> {
  return changeLines(householdId, tripId, {}, [], async (tx, trip) => {
    if (trip.status !== 'REVIEW') return wrongStatus('Only a trip under review can go back to how it began')
    const start = await loadInitial(tx, householdId, trip)
    if (!start) return invalid('This trip is too old to discard its edits')
    const { lines, looseItems, ...details } = start.initial
    await tx.tripRecipe.deleteMany({ where: { tripId } })
    await tx.tripRecipe.createMany({ data: newLines(tripId, lines, 0) })
    await tx.shoppingTrip.update({ where: { id: tripId }, data: { ...details, looseItems: toJson(looseItems) } })
  })
}

/** A stored line as the meal it was pasted as. */
function pastedMeal(line: Line): MealLine {
  const parsed = parseOutline(line.sourceLine).meals.at(0)
  return {
    sourceLine: line.sourceLine,
    name: parsed?.name ?? line.sourceLine,
    hint: line.sourceHint as SourceHint | null,
    items: readExtraItems(line.extraItems),
  }
}

/** Try again to match the lines that aren't ready, e.g. after a Paprika sync. */
export async function resolveOpenLines(
  householdId: string,
  tripId: string,
  ai: AiHelpers = {}
): Promise<Result<TripDetail>> {
  const trip = await findTrip(prisma, householdId, tripId)
  if (!trip) return notFound('Trip')
  if (trip.status === 'FINISHED') return wrongStatus('A finished trip is read-only')

  const chosen = (line: Line) => readOutcomeMemory(line.outcomeMemory).chosen
  // A simple meal the user started is theirs to finish.
  const open = trip.recipes.filter(line => !isReady(line) && chosen(line) !== 'SIMPLE_MEAL')
  // Where the user wants a recipe, look for one only among the recipes.
  const meals = open.map((line): MealLine => ({ ...pastedMeal(line), ...(chosen(line) && { hint: 'PAPRIKA' }) }))
  const resolved = await resolveForHousehold(householdId, meals, ai)

  return changeLines(householdId, tripId, ai, resolved.map(line => line.recipeId), async (tx, current) => {
    const matches = shareDrafts(resolved, current.recipes)
    for (const [i, { id }] of open.entries()) {
      // Skip lines the user fixed or removed in the meantime.
      const line = current.recipes.find(l => l.id === id)
      if (!line || isReady(line) || chosen(line) === 'SIMPLE_MEAL') continue
      await tx.tripRecipe.update({ where: { id }, data: { ...matchData(matches[i]), sourceHint: line.sourceHint } })
    }
  })
}

export interface LineInput {
  /**
   * Switch what the line is. Alone, it brings back what the line last held as a
   * RECIPE or SIMPLE_MEAL, else starts one: a recipe to pick, or a drafted meal.
   * LINK waits for a recipe from the web (see `sourceUrl`). Servings and
   * excluded ingredients come back with the outcome too, unless given.
   */
  outcome?: LineOutcome
  /** Use this recipe (any of the household's, not only a candidate). */
  recipeId?: string
  /** Use this saved simple meal. */
  simpleMealId?: string
  /**
   * Use this simple meal. What is left out comes from the line's current or
   * previous meal, else from the line itself. Other lines with a draft of that
   * name get it too.
   */
  simpleMeal?: LineMealInput
  /**
   * Whether a drafted meal is saved under its name when the trip is built, or
   * now if the trip is active. If not, it is used on this trip only.
   */
  saveSimpleMeal?: boolean
  /** Names of ingredients to leave off the list for this trip; replaces the earlier ones. */
  excludedIngredients?: string[]
  /**
   * An ingredient to buy on top of the line's recipe on this trip, with or
   * without an amount: "2 cups rice". Of several, all are added or none.
   */
  addExtra?: string | string[]
  /** The name of an ingredient listed or added on top of the recipe, to take it off. */
  removeExtra?: string
  /** Null = as written. */
  servings?: number | null
  sourceUrl?: string | null
}

type Line = TripWithLines['recipes'][number]

/** What a line is matched to: the part of it that switching the outcome changes. */
interface LineMatch {
  kind: TripRecipeKind
  status: TripRecipeStatus
  confidence: number | null
  recipeId: string | null
  simpleMealId: string | null
  draft: SimpleMealDraft | null
  ignoreExtras: boolean
}

const NOTHING: LineMatch = {
  kind: 'UNRESOLVED', status: 'UNMATCHED', confidence: null,
  recipeId: null, simpleMealId: null, draft: null, ignoreExtras: false,
}

const currentMatch = (line: Line): LineMatch => ({
  kind: line.kind,
  status: line.status,
  confidence: line.confidence,
  recipeId: line.recipeId,
  simpleMealId: line.simpleMealId,
  draft: readDraft(line.draftSimpleMeal),
  ignoreExtras: readOutcomeMemory(line.outcomeMemory).ignoreExtras ?? false,
})

/** The line's memory with what it holds now added. */
function remember(line: Line): OutcomeMemory {
  const memory = readOutcomeMemory(line.outcomeMemory)
  const { kind, recipeId, simpleMealId, normalizedHash, normalizedIngredients } = line
  const { status, confidence, servings, excludedIngredients } = line
  const match = { status, confidence, servings, excludedIngredients }
  if (kind === 'RECIPE') return { ...memory, recipe: { ...match, recipeId, normalizedHash, normalizedIngredients } }
  if (kind === 'SIMPLE_MEAL' && status === 'MATCHED') {
    const { ignoreExtras } = memory
    return { ...memory, simpleMeal: { ...match, simpleMealId, draft: line.draftSimpleMeal, ignoreExtras } }
  }
  return memory
}

/** The simple meal the line is, or was before it was switched, if that still exists. */
async function lastSimpleMeal(db: Db, householdId: string, line: Line): Promise<LineMatch | null> {
  const { simpleMeal: last } = remember(line)
  if (!last) return null
  const saved = last.simpleMealId &&
    (await db.simpleMeal.findFirst({ where: { id: last.simpleMealId, householdId } }))
  const draft = readDraft(last.draft)
  if (!saved && !draft) return null
  return {
    ...NOTHING,
    kind: 'SIMPLE_MEAL',
    status: last.status,
    confidence: last.confidence,
    simpleMealId: saved ? saved.id : null,
    draft,
    ignoreExtras: last.ignoreExtras ?? false,
  }
}

/** The recipe the line last was, else its candidates to pick from, else nothing. */
async function lastRecipe(db: Db, householdId: string, line: Line): Promise<LineMatch> {
  const { recipe: last } = remember(line)
  if (last?.recipeId && (await db.recipe.findFirst({ where: { id: last.recipeId, householdId } }))) {
    const { status, confidence, recipeId } = last
    return { ...NOTHING, kind: 'RECIPE', status, confidence, recipeId }
  }
  return line.candidateRecipeIds.length > 0 ? { ...NOTHING, kind: 'RECIPE', status: 'NEEDS_PICK' } : NOTHING
}

/** The simple meal a line becomes when it is switched to one or its meal is edited. */
async function draftForLine(
  tx: Db,
  householdId: string,
  line: Line,
  input: z.output<typeof LineMealSchema> | undefined,
  suggested: SimpleMealDraft | null
): Promise<LineMatch> {
  const last = await lastSimpleMeal(tx, householdId, line)
  if (last && !input) return last

  const { name: lineName, items } = pastedMeal(line)
  const savedAs = last ? { id: last.simpleMealId ?? '' } : { normalizedName: normalizeName(lineName) }
  const saved = await tx.simpleMeal.findFirst({ where: { householdId, ...savedAs } })
  const base = last?.draft ?? saved
  const match: LineMatch = {
    ...NOTHING, kind: 'SIMPLE_MEAL', status: 'MATCHED', simpleMealId: saved?.id ?? null,
  }
  // A saved meal of the line's name is that meal, unless the line lists other items.
  if (!input && saved && items.length === 0) return match

  const listed = parseItems(items)
  const known = last || listed.length === 0 ? base && readIngredients(base.ingredients) : null
  return {
    ...match,
    draft: {
      name: input?.name ?? base?.name ?? lineName,
      servings: input?.servings ?? base?.servings ?? suggested?.servings ?? DEFAULT_SERVINGS,
      ingredients: input?.ingredients ?? known ?? (listed.length > 0 ? listed : suggested?.ingredients ?? []),
    },
    // What the user wrote is complete.
    ignoreExtras: input?.ingredients !== undefined || (last?.ignoreExtras ?? false),
  }
}

export async function updateLine(
  householdId: string,
  tripId: string,
  lineId: string,
  input: LineInput,
  ai: AiHelpers = {}
): Promise<Result<TripDetail>> {
  const { recipeId, simpleMealId, servings, sourceUrl, saveSimpleMeal } = input
  const picked: LineOutcome[] = [
    ...(recipeId !== undefined ? ['RECIPE' as const] : []),
    ...(simpleMealId !== undefined ? ['SIMPLE_MEAL' as const] : []),
    ...(input.simpleMeal !== undefined ? ['SIMPLE_MEAL' as const] : []),
  ]
  const outcome = input.outcome ?? picked.at(0)
  if (picked.length > 1 || (picked.length === 1 && picked[0] !== outcome)) {
    return invalid('Choose one recipe or manual entry')
  }
  if (servings != null && (!Number.isInteger(servings) || servings < 1 || servings > 100)) {
    return invalid('Servings must be a whole number from 1 to 100')
  }
  if (sourceUrl != null && !WebAddress.safeParse(sourceUrl).success) {
    return invalid('Enter a web address starting with http:// or https://')
  }
  const meal = input.simpleMeal && LineMealSchema.safeParse(input.simpleMeal).data
  if (input.simpleMeal && (!meal || (meal.name !== undefined && !normalizeName(meal.name)))) {
    return invalid('A manual entry needs a name and at least one ingredient')
  }

  const before = (await findTrip(prisma, householdId, tripId))?.recipes.find(line => line.id === lineId)
  // Ask the AI only for a new meal that nothing else gives ingredients for.
  let suggested: SimpleMealDraft | null = null
  if (before && ai.classify && outcome === 'SIMPLE_MEAL' && !simpleMealId && !meal?.ingredients) {
    const start = await draftForLine(prisma, householdId, before, meal, null)
    if (start.draft?.ingredients.length === 0) suggested = await suggestMeal(start.draft.name, ai.classify)
  }
  const lastRecipeId = before && readOutcomeMemory(before.outcomeMemory).recipe?.recipeId

  return changeLines(householdId, tripId, ai, [recipeId ?? null, lastRecipeId ?? null], async (tx, trip) => {
    const line = trip.recipes.find(l => l.id === lineId)
    if (!line) return notFound('Trip line')
    if (recipeId && !(await tx.recipe.findFirst({ where: { id: recipeId, householdId } }))) return notFound('Recipe')
    if (simpleMealId && !(await tx.simpleMeal.findFirst({ where: { id: simpleMealId, householdId } }))) {
      return notFound('Saved meal')
    }

    let next = currentMatch(line)
    if (recipeId) next = { ...NOTHING, kind: 'RECIPE', status: 'MATCHED', recipeId }
    else if (simpleMealId) next = { ...NOTHING, kind: 'SIMPLE_MEAL', status: 'MATCHED', simpleMealId }
    else if (outcome === 'RECIPE') next = await lastRecipe(tx, householdId, line)
    else if (outcome === 'SIMPLE_MEAL') next = await draftForLine(tx, householdId, line, meal, suggested)
    else if (outcome === 'LINK') next = NOTHING

    const isSaved = saveSimpleMeal ?? line.saveSimpleMeal
    const { draft } = next
    if (draft && (outcome !== undefined || saveSimpleMeal !== undefined)) {
      const normalizedName = normalizeName(draft.name)
      if (!normalizedName) return invalid('A manual entry needs a name and at least one ingredient')
      // Editing the line's own meal is fine; overwriting another saved meal is not.
      const saved = await tx.simpleMeal.findFirst({ where: { householdId, normalizedName } })
      const isOwn = saved !== null && saved.id === next.simpleMealId
      if (saved && !isOwn && isSaved) return invalid(`A saved meal named "${saved.name}" already exists`)
      next = { ...next, simpleMealId: isOwn ? saved.id : null }
      // One name is one meal, so other lines that drafted it get the same edit.
      for (const other of trip.recipes) {
        if (other.id === lineId || draftName(other) !== normalizedName) continue
        const memory = { ...readOutcomeMemory(other.outcomeMemory), ignoreExtras: next.ignoreExtras }
        await tx.tripRecipe.update({
          where: { id: other.id },
          data: { draftSimpleMeal: toJson(draft), saveSimpleMeal: isSaved, outcomeMemory: toJson(memory) },
        })
      }
    }

    const memory = remember(line)
    const isSwitch = input.outcome !== undefined && picked.length === 0
    const earlier = outcome === 'RECIPE' ? memory.recipe : outcome === 'SIMPLE_MEAL' ? memory.simpleMeal : undefined
    let excludedIngredients = input.excludedIngredients
      ? [...new Set(input.excludedIngredients.map(normalizeItemName).filter(Boolean))]
      : isSwitch ? earlier?.excludedIngredients ?? [] : undefined
    let normalized = outcome === 'RECIPE' && next.recipeId && next.recipeId === memory.recipe?.recipeId
      ? { hash: memory.recipe.normalizedHash, ingredients: memory.recipe.normalizedIngredients ?? null }
      : { hash: line.normalizedHash, ingredients: line.normalizedIngredients as unknown }
    const isExtraChange = input.addExtra !== undefined || input.removeExtra !== undefined
    if (isExtraChange && !(next.recipeId && next.status === 'MATCHED')) return invalid('Choose a recipe first')
    let extraItems: string[] | undefined
    const excluded = excludedIngredients ?? line.excludedIngredients
    if (next.recipeId && (excluded.length > 0 || isExtraChange)) {
      const recipe = await tx.recipe.findFirst({
        where: { id: next.recipeId, householdId },
        include: { ingredientCache: true },
      })
      const own = {
        recipeId: next.recipeId, normalizedHash: normalized.hash,
        normalizedIngredients: normalized.ingredients as Prisma.JsonValue,
      }
      const known = recipe && (await knownIngredients([own, ...trip.recipes], recipe))
      // Keep the names the user chose from: the AI might name the ingredients differently later.
      if (known && excluded.length > 0) normalized = known
      if (known && isExtraChange) {
        const changed = changeExtras(
          { extraItems: readExtraItems(line.extraItems), excluded },
          known.ingredients.map(ing => ing.name),
          { add: input.addExtra, remove: input.removeExtra }
        )
        if (typeof changed === 'string') return invalid(changed)
        extraItems = changed.extraItems
        excludedIngredients = changed.excluded
      }
    }

    await tx.tripRecipe.update({
      where: { id: lineId },
      data: {
        servings: servings === undefined && isSwitch ? earlier?.servings ?? null : servings,
        sourceUrl,
        saveSimpleMeal,
        excludedIngredients,
        extraItems: extraItems && (extraItems.length > 0 ? extraItems : Prisma.DbNull),
        kind: next.kind,
        status: next.status,
        confidence: next.confidence,
        recipeId: next.recipeId,
        simpleMealId: next.simpleMealId,
        draftSimpleMeal: next.draft ? toJson(next.draft) : Prisma.DbNull,
        normalizedHash: normalized.hash,
        normalizedIngredients: normalized.ingredients ? toJson(normalized.ingredients) : Prisma.DbNull,
        ...(outcome && { outcomeMemory: toJson({ ...memory, chosen: outcome, ignoreExtras: next.ignoreExtras }) }),
      },
    })
  })
}

/** Ask the AI what a simple meal consists of; null when it doesn't know. */
async function suggestMeal(name: string, classify: ClassifyLine): Promise<SimpleMealDraft | null> {
  try {
    const answer = await classify(name)
    return answer.kind === 'SIMPLE_MEAL' ? answer : null
  } catch (error) {
    console.error('Suggesting a simple meal failed:', error)
    return null
  }
}

/**
 * Add pasted lines to a trip under review or an active one. On an active trip,
 * items of no meal go straight to its list, for this trip only unless the
 * household already buys them regularly.
 */
export async function addLines(
  householdId: string,
  tripId: string,
  text: string,
  ai: AiHelpers = {}
): Promise<Result<TripDetail>> {
  const trip = await findTrip(prisma, householdId, tripId)
  if (!trip) return notFound('Trip')
  if (trip.status === 'FINISHED') return wrongStatus('A finished trip is read-only')

  const outline = await readOutline(text, ai.aiStructure)
  if (Object.values(outline).every(part => part.length === 0)) return invalid(NO_LINES)
  const lines = await resolveForHousehold(householdId, outline.meals, ai)
  return changeLines(householdId, tripId, ai, lines.map(line => line.recipeId), async (tx, current) => {
    const last = current.recipes.at(-1)?.position ?? -1
    await tx.tripRecipe.createMany({ data: newLines(tripId, shareDrafts(lines, current.recipes), last + 1) })

    if (current.status === 'REVIEW') {
      const looseItems = await collectLooseItems(tx, householdId, readLooseItems(current.looseItems), outline)
      await tx.shoppingTrip.update({
        where: { id: tripId },
        data: {
          looseItems: toJson(looseItems),
          recurringItemIds: tickLooseItems(current.recurringItemIds, looseItems),
        },
      })
    } else {
      // There is no review for these, so nothing becomes a new recurring buy unasked.
      const looseItems = (await collectLooseItems(tx, householdId, [], outline)).map((item): LooseItem =>
        item.recurringItemId ? item : { ...item, disposition: 'TRIP_ONLY' }
      )
      const recurringItemIds = await saveLooseItems(tx, householdId, current.recurringItemIds, looseItems)
      // Kept with the trip, so that a section chosen here survives rebuilds.
      const added = new Set(looseItems.map(item => normalizeItemName(item.name)))
      const earlier = readLooseItems(current.looseItems).filter(item => !added.has(normalizeItemName(item.name)))
      await tx.shoppingTrip.update({
        where: { id: tripId },
        data: { recurringItemIds, looseItems: toJson([...earlier, ...looseItems]) },
      })
      await addTripOnlyItems(tx, tripId, looseItems)
    }
  })
}

export function removeLine(
  householdId: string,
  tripId: string,
  lineId: string,
  ai: AiHelpers = {}
): Promise<Result<TripDetail>> {
  return changeLines(householdId, tripId, ai, [], async (tx, trip) => {
    if (!trip.recipes.some(line => line.id === lineId)) return notFound('Trip line')
    await tx.tripRecipe.delete({ where: { id: lineId } })
  })
}

/** Recompute an active trip's list, e.g. after a recipe or simple meal it uses was changed. */
export async function rebuildList(
  householdId: string,
  tripId: string,
  ai: AiHelpers = {}
): Promise<Result<TripDetail>> {
  return changeLines(householdId, tripId, ai, [], async (_tx, trip) => {
    if (trip.status !== 'ACTIVE') return wrongStatus('Only an active trip has a list to rebuild')
  })
}
