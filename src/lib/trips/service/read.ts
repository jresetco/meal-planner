import prisma from '@/lib/db'
import type { GroceryItem, StoreSection } from '@prisma/client'
import { listName } from '../food'
import { canBuildTrip } from '../lifecycle'
import type { SimpleMealDraft } from '../resolve'
import type { LooseItem } from '../loose-items'
import type { SourceHint } from '../parse-lines'
import { cookAmount, sumAmounts } from '../units'
import { orderSections, sortItems } from '../section-order'
import {
  ALL_SECTIONS, type NormalizedIngredient, type StapleMode, type TripRecipeKind, type TripRecipeStatus, type TripStatus,
} from '../types'
import { writtenYieldFor } from '../yield'
import {
  changeHousehold, invalid, isReady, lineExtras, notFound, ok, readDraft, readIngredients, readLooseItems,
  readOutcomeMemory, type LineOutcome, type Result,
} from './common'
import { isExcluded, knownIngredients, lineIngredients } from './list'
import { loadSynonyms } from './loose'
import { findSaved, loadInitial, readReviewState } from './review-state'

export interface RecipeChoice {
  id: string
  name: string
  /** Servings the recipe was written for; null = yield unknown, so it isn't scaled. */
  writtenYield: number | null
}

export interface TripLine {
  id: string
  position: number
  sourceLine: string
  kind: TripRecipeKind
  status: TripRecipeStatus
  confidence: number | null
  /** Chosen servings; null = as written. */
  servings: number | null
  sourceUrl: string | null
  recipe: RecipeChoice | null
  /** The matched meal, or only a suggestion while `status` is NEEDS_PICK. */
  simpleMeal: { id: string; name: string; servings: number; ingredients: NormalizedIngredient[] } | null
  /** Where the pasted line says the recipe is. */
  sourceHint: SourceHint | null
  /** Listed items to buy on top of the recipe or simple meal. */
  extraItems: NormalizedIngredient[]
  /** A drafted meal that is saved when the trip is built. With `simpleMeal`, it replaces that meal's ingredients. */
  draftSimpleMeal: SimpleMealDraft | null
  /** Recipe candidates, best first. */
  candidates: RecipeChoice[]
  isReady: boolean
  /** The outcome the user switched to, if any. */
  chosenOutcome: LineOutcome | null
  /** Whether building saves `draftSimpleMeal` for future trips. */
  saveSimpleMeal: boolean
  /**
   * Everything the line would put on the list, for the chosen servings. Those not
   * `included` are left off for this trip. Empty while the line isn't ready.
   */
  ingredients: { name: string; quantity: number | null; unit: string | null; optional: boolean; included: boolean }[]
}

/** What the list needs to know of the choices: what can be separated again, and what not to ask. */
export interface MergeChoice {
  id: string
  decision: 'MERGE' | 'KEEP_APART'
  isAlways: boolean
  fromKey: string
  toKey: string
  fromName: string
  toName: string
  name: string | null
  /** The merged row and the one it was merged into. */
  itemId: string | null
  intoItemId: string | null
}

export interface TripDetail {
  id: string
  label: string | null
  startDate: Date | null
  endDate: Date | null
  status: TripStatus
  pastedText: string | null
  pinToPaprika: boolean
  finishedAt: Date | null
  /** Tells the device that finished the trip that it was its own request. */
  finishId: string | null
  createdAt: Date
  lines: TripLine[]
  canBuild: boolean
  /** Pasted items that belong to no meal, with what each becomes when the trip is built. */
  looseItems: LooseItem[]
  /** Active recurring buys, with the ones chosen for this trip ticked. */
  recurringItems: {
    id: string
    name: string
    quantity: number | null
    unit: string | null
    section: StoreSection
    ticked: boolean
    /** It was saved with `setHouseholdItem` from this trip and not changed since, so that can take it back. */
    canUndo: boolean
  }[]
  /** Active pantry staples by the food they are (`listName`). `canUndo` as for recurring buys. */
  staples: { name: string; mode: StapleMode; canUndo: boolean }[]
  /** Names the lists replace: `from` is normalized. See `listName`. */
  synonyms: { from: string; to: string }[]
  /** Choices about merging that hold for this trip, oldest first. */
  mergeChoices: MergeChoice[]
  /** Whether the review differs from how the list was first resolved. Null when it can't go back to that. */
  isEdited: boolean | null
  /**
   * Every row, including hidden (`isHidden`) and excluded-by-pantry (`isStaple`) ones, by section, then
   * unchecked before checked, each A to Z. Null until built.
   */
  items: GroceryItem[] | null
  /** Every store section, in display order. */
  sectionOrder: StoreSection[]
}

export async function getTrip(householdId: string, tripId: string): Promise<Result<TripDetail>> {
  const trip = await prisma.shoppingTrip.findFirst({
    where: { id: tripId, householdId },
    include: {
      recipes: {
        orderBy: { position: 'asc' },
        include: { recipe: { include: { ingredientCache: true } }, simpleMeal: true },
      },
      groceryList: { include: { items: { orderBy: { createdAt: 'asc' } } } },
    },
  })
  if (!trip) return notFound('Trip')

  const [candidates, recurring, sectionOrder, staples, synonyms, mergeChoices, initial] = await Promise.all([
    prisma.recipe.findMany({
      where: { householdId, id: { in: trip.recipes.flatMap(line => line.candidateRecipeIds) } },
    }),
    prisma.recurringGroceryItem.findMany({ where: { householdId, isActive: true }, orderBy: { name: 'asc' } }),
    getSectionOrder(householdId),
    prisma.pantryStaple.findMany({ where: { householdId, isActive: true }, orderBy: { ingredientName: 'asc' } }),
    loadSynonyms(prisma, householdId),
    prisma.itemMergeChoice.findMany({
      where: { householdId, undoneAt: null, OR: [{ isAlways: true }, { tripId }] }, orderBy: { createdAt: 'asc' },
    }),
    trip.status === 'REVIEW' ? loadInitial(prisma, householdId, trip) : null,
  ])
  const saved = readReviewState(trip.reviewState)
  const choices = new Map(
    candidates.map(r => [r.id, { id: r.id, name: r.name, writtenYield: writtenYieldFor(r) }])
  )

  return ok({
    id: trip.id,
    label: trip.label,
    startDate: trip.startDate,
    endDate: trip.endDate,
    status: trip.status,
    pastedText: trip.pastedText,
    pinToPaprika: trip.pinToPaprika,
    finishedAt: trip.finishedAt,
    finishId: trip.finishId,
    createdAt: trip.createdAt,
    lines: await Promise.all(trip.recipes.map(async line => {
      const draftSimpleMeal = readDraft(line.draftSimpleMeal)
      const recipeIngredients = line.recipe ? (await knownIngredients(trip.recipes, line.recipe)).ingredients : []
      const savedIngredients = line.simpleMeal && (readIngredients(line.simpleMeal.ingredients) ?? [])
      return {
        id: line.id,
        position: line.position,
        sourceLine: line.sourceLine,
        kind: line.kind,
        status: line.status,
        confidence: line.confidence,
        servings: line.servings,
        sourceUrl: line.sourceUrl,
        recipe: line.recipe && {
          id: line.recipe.id,
          name: line.recipe.name,
          writtenYield: writtenYieldFor(line.recipe),
        },
        simpleMeal: line.simpleMeal && {
          id: line.simpleMeal.id,
          name: line.simpleMeal.name,
          servings: line.simpleMeal.servings,
          ingredients: savedIngredients ?? [],
        },
        sourceHint: line.sourceHint as SourceHint | null,
        extraItems: lineExtras(
          line,
          line.status === 'MATCHED' ? draftSimpleMeal?.ingredients ?? savedIngredients ?? [] : []
        ),
        draftSimpleMeal,
        candidates: line.candidateRecipeIds.flatMap(id => choices.get(id) ?? []),
        isReady: isReady(line),
        chosenOutcome: readOutcomeMemory(line.outcomeMemory).chosen ?? null,
        saveSimpleMeal: line.saveSimpleMeal,
        ingredients: (lineIngredients(line, recipeIngredients)?.ingredients ?? []).map(ing => ({
          name: ing.name,
          ...cookAmount(sumAmounts([ing])),
          optional: ing.optional,
          included: !isExcluded(line, ing.name),
        })),
      }
    })),
    canBuild: trip.status === 'REVIEW' && canBuildTrip(trip.recipes),
    looseItems: readLooseItems(trip.looseItems),
    recurringItems: recurring.map(buy => {
      const { id, name, quantity, unit, section } = buy
      return {
        id, name, quantity, unit, section,
        ticked: trip.recurringItemIds.includes(id), canUndo: findSaved(saved.buys, buy) !== undefined,
      }
    }),
    staples: staples.map(staple => ({
      name: listName(staple.ingredientName, synonyms),
      mode: staple.mode,
      canUndo: staple.mode === 'ALWAYS_HAVE' && findSaved(saved.staples, staple) !== undefined,
    })),
    mergeChoices: mergeChoices.map(({ id, decision, isAlways, fromKey, toKey, fromName, toName, name, itemId, intoItemId }) => ({
      id, isAlways, fromKey, toKey, fromName, toName, name, itemId, intoItemId,
      decision: decision === 'MERGE' ? 'MERGE' as const : 'KEEP_APART' as const,
    })),
    synonyms: [...synonyms].map(([from, to]) => ({ from, to })),
    isEdited: initial && initial.isEdited,
    items: trip.groceryList && sortItems(trip.groceryList.items, sectionOrder),
    sectionOrder,
  })
}

export interface TripSummary {
  id: string
  label: string | null
  startDate: Date | null
  endDate: Date | null
  status: TripStatus
  finishedAt: Date | null
  createdAt: Date
  /** One name per line, in order. */
  mealNames: string[]
}

/** The active trip, the trip under review, and finished trips, latest first. */
export async function listTrips(
  householdId: string,
  historyLimit = 50
): Promise<{ active: TripSummary | null; review: TripSummary | null; history: TripSummary[] }> {
  const find = async (status: TripStatus, take: number): Promise<TripSummary[]> => {
    const trips = await prisma.shoppingTrip.findMany({
      where: { householdId, status },
      orderBy: [{ finishedAt: 'desc' }, { createdAt: 'desc' }],
      take,
      include: { recipes: { orderBy: { position: 'asc' }, include: { recipe: true, simpleMeal: true } } },
    })
    return trips.map(({ id, label, startDate, endDate, status, finishedAt, createdAt, recipes }) => ({
      id, label, startDate, endDate, status, finishedAt, createdAt,
      mealNames: recipes.map(line => line.recipe?.name ?? line.simpleMeal?.name ?? line.sourceLine),
    }))
  }
  const [active, review, history] = await Promise.all([
    find('ACTIVE', 1), find('REVIEW', 1), find('FINISHED', historyLimit),
  ])
  return { active: active[0] ?? null, review: review[0] ?? null, history }
}

export type TripSnapshot =
  | { changed: false; version: Date }
  /** `trip` is null when no trip is active. */
  | { changed: true; version: Date; trip: TripDetail | null }

/**
 * The active trip for polling. Pass the previous answer's `version` as `since`;
 * a client clock would miss changes.
 */
export async function getActiveTripSnapshot(householdId: string, since?: Date): Promise<TripSnapshot> {
  const latest = { orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } } as const
  const trip = { householdId, status: 'ACTIVE' } as const
  // Read before the detail: a change in between is then sent twice, never missed.
  const stamps = await Promise.all([
    // Finished trips count, so the client learns that its trip was finished.
    prisma.shoppingTrip.findFirst({ where: { householdId, status: { in: ['ACTIVE', 'FINISHED'] } }, ...latest }),
    prisma.tripRecipe.findFirst({ where: { trip }, ...latest }),
    prisma.groceryList.findFirst({ where: { trip }, ...latest }),
    prisma.groceryItem.findFirst({ where: { groceryList: { trip } }, ...latest }),
    prisma.universalItem.findFirst({ where: { householdId }, ...latest }),
    prisma.mealSettings.findFirst({ where: { householdId }, ...latest }),
  ])
  const version = new Date(Math.max(0, ...stamps.map(row => row?.updatedAt.getTime() ?? 0)))
  if (since && version <= since) return { changed: false, version }

  const active = await prisma.shoppingTrip.findFirst({ where: trip })
  const detail = active && (await getTrip(householdId, active.id))
  return { changed: true, version, trip: detail?.ok ? detail.data : null }
}

/** Every store section in the household's display order. */
export async function getSectionOrder(householdId: string): Promise<StoreSection[]> {
  const settings = await prisma.mealSettings.findUnique({ where: { householdId } })
  return orderSections(settings?.sectionOrder ?? [], ALL_SECTIONS)
}

/** Sections left out of `sections` follow in the default order. */
export async function setSectionOrder(householdId: string, sections: StoreSection[]): Promise<Result<StoreSection[]>> {
  if (sections.some(s => !ALL_SECTIONS.includes(s))) return invalid('Unknown store section')
  const sectionOrder = [...new Set(sections)]
  await changeHousehold(householdId, tx =>
    tx.mealSettings.upsert({
      where: { householdId },
      create: { householdId, sectionOrder },
      update: { sectionOrder },
    })
  )
  return ok(orderSections(sectionOrder, ALL_SECTIONS))
}
