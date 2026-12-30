import type { RecurringGroceryItem } from '@prisma/client'
import { normalizeItemName, suggestSection } from '@/lib/ai/grocery-generator'
import type { StoreSection } from '@/types'
import { listName, resolveFood } from '../food'
import { rowFood } from '../source-key'
import {
  invalid, readLooseItems, toJson, type AiHelpers, type Db, type Failure, type Result, type TripWithLines,
} from './common'
import { changeLines } from './lines'
import { loadSectionOverrides, loadSynonyms } from './loose'
import type { TripDetail } from './read'
import { findSaved, readReviewState, type ReviewState } from './review-state'

export interface HouseholdItemInput {
  /** An ingredient's or list item's name, in any spelling the lists treat as the same. */
  name: string
  /**
   * True saves it as an "always have" pantry staple. False takes that back, but
   * only what was saved from this trip and not changed since.
   */
  inPantry?: boolean
  /** The same for a recurring buy without an amount, ticked for this trip. */
  isRecurring?: boolean
  /** For a new recurring buy; the section the household chose goes first. */
  section?: StoreSection
}

interface Context {
  tx: Db
  householdId: string
  /** The name to save it under. */
  name: string
  /** The food it is on a list. */
  key: string
  synonyms: ReadonlyMap<string, string>
}

const contextFor = (tx: Db, householdId: string, name: string, synonyms: ReadonlyMap<string, string>): Context => ({
  tx, householdId, name: resolveFood(name, synonyms).label ?? name.trim(), key: listName(name, synonyms), synonyms,
})

/** Save an ingredient of a trip as a pantry staple or recurring buy, or take that back. An active trip's list follows. */
export async function setHouseholdItem(
  householdId: string,
  tripId: string,
  { name, inPantry, isRecurring, section }: HouseholdItemInput,
  ai: AiHelpers = {}
): Promise<Result<TripDetail>> {
  if (!normalizeItemName(name)) return invalid('Name is required')
  return changeLines(householdId, tripId, ai, [], async (tx, trip) => {
    const synonyms = await loadSynonyms(tx, householdId)
    const context = contextFor(tx, householdId, name, synonyms)
    let state = readReviewState(trip.reviewState)
    let onTrip: BuyChange = {}

    if (inPantry !== undefined) {
      const staples = inPantry ? await addStaple(context, state) : await undoStaple(context, state)
      if (!Array.isArray(staples)) return staples
      state = { ...state, staples }
    }
    if (isRecurring !== undefined) {
      const result = isRecurring
        ? await addBuy(context, state, trip, synonyms, section)
        : await undoBuy(context, state, trip)
      if ('ok' in result) return result
      onTrip = result.onTrip
      state = { ...state, buys: result.buys }
    }
    await tx.shoppingTrip.update({ where: { id: tripId }, data: { ...onTrip, reviewState: toJson(state) } })
  })
}

/** Save what is left of a trip that is being finished as a pantry staple, unless it is one. */
export async function saveStaple(
  tx: Db, householdId: string, name: string, synonyms: ReadonlyMap<string, string>
): Promise<void> {
  await addStaple(contextFor(tx, householdId, name, synonyms), { staples: [], buys: [] })
}

/** The same as a recurring buy. Returns its id, or null when it was one already. */
export async function saveBuy(
  tx: Db, householdId: string, name: string, synonyms: ReadonlyMap<string, string>, fields: BuyFields
): Promise<string | null> {
  return (await switchOnBuy(contextFor(tx, householdId, name, synonyms), fields))?.id ?? null
}

const without = <T extends { id: string }>(entries: T[], id: string): T[] => entries.filter(entry => entry.id !== id)

// ───────────────────────── Pantry staples ─────────────────────────

const findStaples = async ({ tx, householdId, key, synonyms }: Context) =>
  (await tx.pantryStaple.findMany({ where: { householdId } }))
    .filter(staple => listName(staple.ingredientName, synonyms) === key)

async function addStaple(context: Context, { staples }: ReviewState): Promise<ReviewState['staples']> {
  const { tx, householdId, key } = context
  const known = await findStaples(context)
  if (known.some(staple => staple.isActive && staple.mode === 'ALWAYS_HAVE')) return staples
  const earlier = known.find(staple => staple.isActive) ?? known.at(0)
  const { id, updatedAt } = earlier
    ? await tx.pantryStaple.update({ where: { id: earlier.id }, data: { isActive: true, mode: 'ALWAYS_HAVE' } })
    : await tx.pantryStaple.create({ data: { householdId, ingredientName: key, mode: 'ALWAYS_HAVE' } })
  const before = earlier ? { isActive: earlier.isActive, mode: earlier.mode } : null
  return [...without(staples, id), { id, updatedAt: updatedAt.toISOString(), before }]
}

async function undoStaple(context: Context, { staples }: ReviewState): Promise<ReviewState['staples'] | Failure> {
  const on = (await findStaples(context)).filter(staple => staple.isActive && staple.mode === 'ALWAYS_HAVE')
  if (on.length === 0) return staples
  for (const staple of on) {
    const saved = findSaved(staples, staple)
    if (!saved) continue
    // A new one is switched off, which is how the app removes staples.
    await context.tx.pantryStaple.update({ where: { id: staple.id }, data: saved.before ?? { isActive: false } })
    return without(staples, staple.id)
  }
  return invalid(`"${context.name}" was a pantry staple before. Remove it in Settings`)
}

// ───────────────────────── Recurring buys ─────────────────────────

/** What a new or removed recurring buy changes on the trip. */
interface BuyChange {
  recurringItemIds?: string[]
  looseItems?: ReturnType<typeof toJson>
}
type BuyResult = { buys: ReviewState['buys']; onTrip: BuyChange }

const findBuys = async ({ tx, householdId, key, synonyms }: Context) =>
  (await tx.recurringGroceryItem.findMany({ where: { householdId } })).filter(buy => listName(buy.name, synonyms) === key)

/** Whether the list of an active trip has the item only as a row of its own, which a ticked buy would repeat. */
async function isOnListByHand({ tx, key }: Context, { groceryListId }: TripWithLines, synonyms: Map<string, string>) {
  if (groceryListId === null) return false
  const rows = (await tx.groceryItem.findMany({ where: { groceryListId } }))
    .filter(row => rowFood(row, synonyms) === key)
  return rows.some(row => row.origin === 'MANUAL' || row.origin === 'UNIVERSAL') && !rows.some(row => row.origin === 'RECIPE')
}

interface BuyFields {
  /** For a new one; the section the household chose goes first. */
  section?: StoreSection
  /** Left out for an ingredient: the recipe says how much, and a saved amount would come on top of it. */
  amount?: { quantity: number | null; unit: string | null }
}

/** Save the item as a recurring buy, or switch on an earlier one. Null when it is on already. */
async function switchOnBuy(
  context: Context, { section, amount = { quantity: null, unit: null } }: BuyFields
): Promise<{ id: string; updatedAt: Date; earlier?: RecurringGroceryItem } | null> {
  const { tx, householdId, name, key } = context
  const known = await findBuys(context)
  if (known.some(buy => buy.isActive)) return null

  const earlier = known.at(0)
  const { id, updatedAt } = earlier
    ? await tx.recurringGroceryItem.update({ where: { id: earlier.id }, data: { isActive: true, ...amount } })
    : await tx.recurringGroceryItem.create({
      data: {
        householdId, name, ...amount,
        section: (await loadSectionOverrides(tx, householdId)).get(key) ?? section ?? suggestSection(name),
      },
    })
  return { id, updatedAt, earlier }
}

async function addBuy(
  context: Context, { buys }: ReviewState, trip: TripWithLines, synonyms: Map<string, string>, section?: StoreSection
): Promise<BuyResult> {
  const { key } = context
  const added = await switchOnBuy(context, { section })
  if (!added) return { buys, onTrip: {} }
  const { id, updatedAt, earlier } = added

  // A loose item of that name becomes this buy, else the list would have both.
  const looseItems = trip.status === 'REVIEW' ? readLooseItems(trip.looseItems) : []
  const loose = looseItems.find(item => listName(item.name, synonyms) === key)
  const entry = {
    id,
    updatedAt: updatedAt.toISOString(),
    before: earlier ? { quantity: earlier.quantity, unit: earlier.unit } : null,
    loose: loose ? { id: loose.id, disposition: loose.disposition } : null,
  }
  const isTicked = !(await isOnListByHand(context, trip, synonyms))
  return {
    buys: [...without(buys, id), entry],
    onTrip: {
      ...(isTicked && { recurringItemIds: [...new Set([...trip.recurringItemIds, id])] }),
      ...(loose && {
        looseItems: toJson(looseItems.map(item =>
          item === loose ? { ...item, disposition: 'RECURRING', recurringItemId: id } : item)),
      }),
    },
  }
}

async function undoBuy(
  context: Context, { buys }: ReviewState, trip: TripWithLines
): Promise<BuyResult | Failure> {
  const { tx } = context
  const active = (await findBuys(context)).filter(buy => buy.isActive)
  if (active.length === 0) return { buys, onTrip: {} }
  const buy = active.find(row => findSaved(buys, row))
  const saved = buy && findSaved(buys, buy)
  if (!saved) return invalid(`"${context.name}" was a recurring buy before. Remove it in Settings`)

  if (saved.before) await tx.recurringGroceryItem.update({ where: { id: buy.id }, data: { ...saved.before, isActive: false } })
  else await tx.recurringGroceryItem.delete({ where: { id: buy.id } })

  const looseItems = readLooseItems(trip.looseItems)
  return {
    buys: without(buys, buy.id),
    onTrip: {
      recurringItemIds: trip.recurringItemIds.filter(id => id !== buy.id),
      ...(looseItems.some(item => item.recurringItemId === buy.id) && {
        looseItems: toJson(looseItems.map(item => {
          if (item.recurringItemId !== buy.id) return item
          const disposition = saved.loose?.id === item.id ? saved.loose.disposition : item.disposition
          return { ...item, disposition, recurringItemId: undefined }
        })),
      }),
    },
  }
}
