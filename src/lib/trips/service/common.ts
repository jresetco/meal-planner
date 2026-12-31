import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { normalizeItemName, suggestSection } from '@/lib/ai/grocery-generator'
import prisma from '@/lib/db'
import type { AiNormalize } from '../ingredients'
import { canBuildTrip, type BuildableLine } from '../lifecycle'
import type { LooseItem } from '../loose-items'
import type { AiStructure } from '../parse-lines'
import { parseItems, type ClassifyLine, type SimpleMealDraft } from '../resolve'
import { sourceKeyName } from '../source-key'
import { ALL_SECTIONS, type ItemSource, type NormalizedIngredient, type TripRecipeKind } from '../types'
import { canonicalizeUnit } from '../units'

// ───────────────────────── Results ─────────────────────────

export type Failure =
  /** Doesn't exist, or belongs to another household. */
  | { ok: false; reason: 'not_found'; message: string }
  | { ok: false; reason: 'validation'; message: string }
  /** The trip's status doesn't allow this, e.g. editing a finished trip. */
  | { ok: false; reason: 'wrong_status'; message: string }
  /** `lineIds` are the lines to fix. */
  | { ok: false; reason: 'not_buildable'; message: string; lineIds: string[] }
  /** Building would finish `activeTrip`; repeat with `confirmFinishActive`. */
  | { ok: false; reason: 'needs_confirmation'; message: string; activeTrip: { id: string; label: string | null } }
  | { ok: false; reason: 'reopen_refused'; message: string }
  /** The unbought items aren't those the user made choices for. Nothing was saved and the trip isn't finished. */
  | { ok: false; reason: 'leftovers_changed'; message: string }
  /** Someone else changed the same thing while this change waited for a connection. Theirs is kept. */
  | { ok: false; reason: 'changed_elsewhere'; message: string }

export type Result<T> = { ok: true; data: T } | Failure

export const ok = <T>(data: T): { ok: true; data: T } => ({ ok: true, data })
export const notFound = (what: string): Failure => ({ ok: false, reason: 'not_found', message: `${what} not found` })
export const invalid = (message: string): Failure => ({ ok: false, reason: 'validation', message })
export const wrongStatus = (message: string): Failure => ({ ok: false, reason: 'wrong_status', message })

/** AI helpers. Without them the deterministic paths are used. */
export interface AiHelpers {
  classify?: ClassifyLine
  aiNormalize?: AiNormalize
  aiStructure?: AiStructure
  /** Whether one of them failed or ran out of time so far. */
  hasFailed?: () => boolean
}

// ───────────────────────── Database access ─────────────────────────

export type Db = Prisma.TransactionClient

/**
 * Run a change for one household. Updating the household row locks it until the
 * transaction ends, so changes of one household run one after another: two
 * builds can't both find "no active trip", and `updatedAt` values become
 * visible in order, which the snapshot's `since` relies on.
 */
export function changeHousehold<T>(householdId: string, change: (tx: Db) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async tx => {
      await tx.household.updateMany({ where: { id: householdId }, data: { updatedAt: new Date() } })
      return change(tx)
    },
    { maxWait: 10_000, timeout: 20_000 }
  )
}

/** Record that a trip or its list changed. Needed for deleted rows, which leave no `updatedAt` behind. */
export async function touchTrip(tx: Db, tripId: string): Promise<void> {
  await tx.shoppingTrip.update({ where: { id: tripId }, data: { updatedAt: new Date() } })
}

export function findTrip(db: Db, householdId: string, tripId: string) {
  return db.shoppingTrip.findFirst({
    where: { id: tripId, householdId },
    include: { recipes: { orderBy: { position: 'asc' } } },
  })
}

export type TripWithLines = NonNullable<Awaited<ReturnType<typeof findTrip>>>

export const isReady = (line: BuildableLine): boolean => canBuildTrip([line])

// ───────────────────────── Input and stored JSON ─────────────────────────

const IngredientSchema = z
  .object({
    name: z.string().trim().min(1).max(500),
    quantity: z.number().positive().nullish(),
    unit: z.string().max(50).nullish(),
    section: z.enum(ALL_SECTIONS).nullish(),
    optional: z.boolean().nullish(),
  })
  .transform((ing): NormalizedIngredient => ({
    name: ing.name,
    quantity: ing.quantity ?? null,
    unit: canonicalizeUnit(ing.unit),
    section: ing.section ?? suggestSection(ing.name),
    optional: ing.optional ?? false,
  }))

const IngredientsSchema = z.array(IngredientSchema)

/** Input for a simple meal, also usable by routes. */
export const SimpleMealSchema = z.object({
  name: z.string().trim().min(1).max(200),
  servings: z.number().int().min(1).max(100).default(2),
  ingredients: IngredientsSchema.min(1).max(200),
})
export type SimpleMealInput = z.input<typeof SimpleMealSchema>

/** A simple meal given for a trip line; what is left out comes from the line. Also usable by routes. */
export const LineMealSchema = z.object({
  name: SimpleMealSchema.shape.name.optional(),
  servings: z.number().int().min(1).max(100).optional(),
  ingredients: SimpleMealSchema.shape.ingredients.optional(),
})
export type LineMealInput = z.input<typeof LineMealSchema>

// Unlike a saved meal, a draft may still be without ingredients.
const DraftSchema = SimpleMealSchema.extend({ ingredients: IngredientsSchema.max(200) })

/** Ingredients stored by this service, or null when the JSON isn't usable. */
export function readIngredients(json: unknown): NormalizedIngredient[] | null {
  return IngredientsSchema.safeParse(json).data ?? null
}

/** The drafted simple meal stored on a trip line, or null. */
export function readDraft(json: unknown): SimpleMealDraft | null {
  return DraftSchema.safeParse(json).data ?? null
}

/** The items listed with a trip line's meal, as typed. */
export function readExtraItems(json: unknown): string[] {
  return z.array(z.string()).safeParse(json).data ?? []
}

/**
 * What to buy for a line on top of its meal: the listed items, less those that
 * are already ingredients of its simple meal.
 */
function extraIngredients(extraItems: unknown, simpleMeal: NormalizedIngredient[] = []): NormalizedIngredient[] {
  const included = new Set(simpleMeal.map(ing => normalizeItemName(ing.name)))
  return parseItems(readExtraItems(extraItems)).filter(ing => !included.has(normalizeItemName(ing.name)))
}

const MatchSchema = z.object({
  status: z.enum(['MATCHED', 'NEEDS_PICK', 'UNMATCHED']),
  confidence: z.number().nullable(),
  servings: z.number().nullish(),
  excludedIngredients: z.array(z.string()).optional(),
})

const OutcomeMemorySchema = z.object({
  /** The outcome the user switched to. */
  chosen: z.enum(['RECIPE', 'SIMPLE_MEAL', 'LINK']).optional(),
  /** The simple meal is complete as it is: the items listed with the line aren't added to it. */
  ignoreExtras: z.boolean().optional(),
  /** What the line held as a recipe when it was switched to something else. */
  recipe: MatchSchema.extend({
    recipeId: z.string().nullable(),
    normalizedHash: z.string().nullable(),
    normalizedIngredients: z.unknown(),
  }).optional(),
  /** The same as a simple meal. */
  simpleMeal: MatchSchema.extend({
    simpleMealId: z.string().nullable(),
    draft: z.unknown(),
    ignoreExtras: z.boolean().optional(),
  }).optional(),
})

export type OutcomeMemory = z.infer<typeof OutcomeMemorySchema>
export type LineOutcome = NonNullable<OutcomeMemory['chosen']>

export function readOutcomeMemory(json: unknown): OutcomeMemory {
  return OutcomeMemorySchema.safeParse(json).data ?? {}
}

/** The items to buy on top of a line's meal. */
export function lineExtras(
  line: { kind: TripRecipeKind; extraItems: unknown; outcomeMemory: unknown },
  simpleMeal?: NormalizedIngredient[]
): NormalizedIngredient[] {
  if (line.kind === 'SIMPLE_MEAL' && readOutcomeMemory(line.outcomeMemory).ignoreExtras) return []
  return extraIngredients(line.extraItems, simpleMeal)
}

export const LooseItemsSchema: z.ZodType<LooseItem[]> = z.array(z.object({
  id: z.string(),
  name: z.string(),
  group: z.string(),
  section: z.enum(ALL_SECTIONS),
  isSectionChosen: z.boolean().optional(),
  disposition: z.enum(['RECURRING', 'UNIVERSAL', 'TRIP_ONLY']),
  recurringItemId: z.string().optional(),
  quantity: z.number().positive().optional(),
  unit: z.string().nullable().optional(),
}))

export function readLooseItems(json: unknown): LooseItem[] {
  return LooseItemsSchema.safeParse(json).data ?? []
}

export const toJson = (value: object): Prisma.InputJsonValue => value as Prisma.InputJsonValue

/**
 * The name under which section overrides and staples are remembered. A derived
 * item goes by its source key, so a rename on the list doesn't matter.
 */
export function rememberedName(item: { name: string; sourceKey: string | null }): string {
  return (item.sourceKey && sourceKeyName(item.sourceKey)) || normalizeItemName(item.name)
}

const SourcesSchema: z.ZodType<ItemSource[]> = z.array(z.object({
  recipe: z.string(),
  name: z.string(),
  quantity: z.number().nullable(),
  unit: z.string().nullable(),
  line: z.string().optional(),
  packageOz: z.number().optional(),
}))

/** The amounts a list row is made of, or null on rows that don't have them. */
export const readSources = (json: unknown): ItemSource[] | null => SourcesSchema.safeParse(json).data ?? null

/** A message when a trip's dates are reversed, else null. */
export function checkDates(start: Date | null | undefined, end: Date | null | undefined): string | null {
  return start && end && end < start ? 'The end date is before the start date' : null
}

const AmountSchema = z.number().positive().nullable()

/** A message when an item's name or amount can't be used, else null. */
export function checkItemFields(input: { name?: string; quantity?: number | null }): string | null {
  if (input.name !== undefined && !input.name.trim()) return 'Name is required'
  if (input.quantity !== undefined && !AmountSchema.safeParse(input.quantity).success) {
    return 'Amount must be greater than zero'
  }
  return null
}
