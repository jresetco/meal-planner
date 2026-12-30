import { Prisma } from '@prisma/client'
import prisma from '@/lib/db'
import { listName } from '../food'
import { changeLooseItems, tickLooseItems, type LooseItem, type LooseItemChange } from '../loose-items'
import { canBuildTrip, canReopenTrip, finishTrip as finishChanges } from '../lifecycle'
import {
  changeHousehold, checkDates, findTrip, invalid, isReady, notFound, ok, readLooseItems, toJson, touchTrip, wrongStatus,
  type AiHelpers, type Db, type Failure, type Result, type TripWithLines,
} from './common'
import { settleLeftovers, type Settled, type Settlement } from './leftovers'
import { loadRecipeIngredients, syncUniversalRows, writeDerivedItems } from './list'
import { addTripOnlyItems, loadSectionOverrides, loadSynonyms, saveLooseItems } from './loose'
import { getTrip, type TripDetail } from './read'
import { findSaved, readFinishAdded } from './review-state'

const findActiveTrip = (db: Db, householdId: string) =>
  db.shoppingTrip.findFirst({ where: { householdId, status: 'ACTIVE' } })

const KEEP_CHANGE_IDS_MS = 90 * 24 * 60 * 60 * 1000

export interface BuildInput {
  /**
   * Recurring buys ticked for the trip; leave out to keep the trip's current
   * ticks. Loose items with the disposition RECURRING are always ticked.
   */
  recurringItemIds?: string[]
  /** Finish the active trip, if there is one. */
  confirmFinishActive?: boolean
  /** Finish this active trip, with a choice for each of its unbought items. */
  finishActive?: { tripId: string } & Settlement
}

const TOO_LATE = 'was finished on another device, so your choices for the items left were not saved.'

async function checkBuild(
  db: Db,
  householdId: string,
  tripId: string,
  { confirmFinishActive, finishActive }: BuildInput
): Promise<Result<TripWithLines>> {
  const trip = await findTrip(db, householdId, tripId)
  if (!trip) return notFound('Trip')
  if (trip.status === 'ACTIVE') {
    return wrongStatus(finishActive?.leftovers.length
      ? 'The list was built on another device, so your choices for the items left were not saved.'
      : 'The list is built already.')
  }
  if (trip.status !== 'REVIEW') return wrongStatus('Only a trip under review can be built')
  if (!canBuildTrip(trip.recipes)) {
    return {
      ok: false,
      reason: 'not_buildable',
      message: 'Some meals still need a recipe or a manual entry',
      lineIds: trip.recipes.filter(line => !isReady(line)).map(line => line.id),
    }
  }
  const active = await findActiveTrip(db, householdId)
  if (!active && finishActive?.leftovers.length) return wrongStatus(`The active trip ${TOO_LATE} Build the list again.`)
  // The choices are for the items of one trip.
  if (active && (finishActive ? active.id !== finishActive.tripId : !confirmFinishActive)) {
    return {
      ok: false,
      reason: 'needs_confirmation',
      message: 'Building this trip finishes the active trip',
      activeTrip: { id: active.id, label: active.label },
    }
  }
  return ok(trip)
}

/** Whether this same request built the trip before, and its answer got lost. */
async function isBuiltBy(db: Db, householdId: string, tripId: string, { finishActive }: BuildInput): Promise<boolean> {
  if (!finishActive?.finishId) return false
  const { tripId: finishedId, finishId } = finishActive
  const built = await db.shoppingTrip.findFirst({ where: { householdId, id: tripId, status: 'ACTIVE' } })
  return built !== null && (await db.shoppingTrip.findFirst({ where: { householdId, id: finishedId, finishId } })) !== null
}

/** Turn the trip under review into the active trip with a grocery list. */
export async function buildTrip(
  householdId: string,
  tripId: string,
  input: BuildInput = {},
  ai: AiHelpers = {}
): Promise<Result<TripDetail>> {
  if (await isBuiltBy(prisma, householdId, tripId, input)) return getTrip(householdId, tripId)
  const checked = await checkBuild(prisma, householdId, tripId, input)
  if (!checked.ok) return checked
  const prepared = await loadRecipeIngredients(householdId, checked.data.recipes, [], ai.aiNormalize)

  const failure = await changeHousehold(householdId, async (tx): Promise<Failure | void> => {
    // Checked again under the lock: another build may have finished since.
    if (await isBuiltBy(tx, householdId, tripId, input)) return
    const current = await checkBuild(tx, householdId, tripId, input)
    if (!current.ok) return current

    const active = await findActiveTrip(tx, householdId)
    const looseItems = readLooseItems(current.data.looseItems)
    // Saved before the list is built, which then has them.
    const settled = active && input.finishActive && (await settleLeftovers(tx, householdId, active, input.finishActive))
    if (settled && !settled.ok) return settled
    const finished = active && finishChanges(active, new Date())
    if (finished) {
      await tx.shoppingTrip.updateMany({
        where: { householdId, status: 'ACTIVE' },
        data: { ...finished, ...addedBy(settled?.data), finishId: input.finishActive?.finishId },
      })
    }

    const ticked = input.recurringItemIds ?? current.data.recurringItemIds
    const newBuys = await buysToTick(tx, householdId, settled?.data.buyIds ?? [], looseItems)
    const recurring = await tx.recurringGroceryItem.findMany({
      where: { householdId, isActive: true, id: { in: [...ticked, ...newBuys] } },
    })
    const recurringItemIds = await saveLooseItems(tx, householdId, recurring.map(item => item.id), looseItems)
    await tx.shoppingTrip.update({
      where: { id: tripId },
      data: { status: 'ACTIVE', recurringItemIds },
    })
    await writeDerivedItems(tx, householdId, tripId, prepared)
    await addTripOnlyItems(tx, tripId, looseItems)
    await syncUniversalRows(tx, householdId)
  })
  return failure ?? getTrip(householdId, tripId)
}

const addedBy = (settled: Settled | undefined) =>
  settled && settled.added.length > 0 ? { finishAdded: toJson(settled.added) } : {}

/** Recurring buys made of leftovers are for the new trip too, unless a pasted item puts the same thing on its list. */
async function buysToTick(tx: Db, householdId: string, buyIds: string[], looseItems: LooseItem[]): Promise<string[]> {
  if (buyIds.length === 0) return []
  const synonyms = await loadSynonyms(tx, householdId)
  const pasted = new Set(looseItems.map(item => listName(item.name, synonyms)))
  const buys = await tx.recurringGroceryItem.findMany({ where: { householdId, id: { in: buyIds } } })
  return buys.filter(buy => !pasted.has(listName(buy.name, synonyms))).map(buy => buy.id)
}

/** Without `settlement`, as older pages ask, what wasn't bought is left off. */
export async function finishTrip(householdId: string, tripId: string, settlement?: Settlement): Promise<Result<TripDetail>> {
  const failure = await changeHousehold(householdId, async (tx): Promise<Failure | void> => {
    const trip = await findTrip(tx, householdId, tripId)
    if (!trip) return notFound('Trip')
    const data = finishChanges(trip, new Date())
    if (!data) {
      // Its own request finished it, and the answer got lost.
      if (trip.status === 'FINISHED' && settlement?.finishId && trip.finishId === settlement.finishId) return
      return wrongStatus(trip.status === 'FINISHED' && settlement?.leftovers.length
        ? `This trip ${TOO_LATE}`
        : 'Only an active trip can be finished')
    }
    const settled = settlement && (await settleLeftovers(tx, householdId, trip, settlement))
    if (settled && !settled.ok) return settled
    await tx.shoppingTrip.update({
      where: { id: tripId }, data: { ...data, ...addedBy(settled?.data), finishId: settlement?.finishId },
    })
    await touchTrip(tx, tripId)
    // Nobody sends a change again after so long.
    await tx.savedItemChange.deleteMany({
      where: { householdId, createdAt: { lt: new Date(Date.now() - KEEP_CHANGE_IDS_MS) } },
    })
  })
  return failure ?? getTrip(householdId, tripId)
}

/**
 * Make a finished trip active again and bring its universal items up to date.
 * What finishing added to the universal list goes again, since the trip's own
 * rows are back, unless someone bought or changed it since.
 */
export async function reopenTrip(householdId: string, tripId: string): Promise<Result<TripDetail>> {
  const failure = await changeHousehold(householdId, async (tx): Promise<Failure | void> => {
    const trip = await findTrip(tx, householdId, tripId)
    if (!trip) return notFound('Trip')
    if (!canReopenTrip(trip, (await findActiveTrip(tx, householdId)) !== null)) {
      const message = trip.status === 'FINISHED'
        ? 'Finish the active trip before reopening this one'
        : 'Only a finished trip can be reopened'
      return { ok: false, reason: 'reopen_refused', message }
    }
    const added = readFinishAdded(trip.finishAdded)
    if (added.length > 0) {
      const unbought = await tx.universalItem.findMany({ where: { householdId, boughtAt: null, id: { in: added.map(({ id }) => id) } } })
      const untouched = unbought.filter(item => findSaved(added, item)).map(({ id }) => id)
      await tx.universalItem.deleteMany({ where: { householdId, id: { in: untouched } } })
    }
    await tx.shoppingTrip.update({
      where: { id: tripId }, data: { status: 'ACTIVE', finishedAt: null, finishAdded: Prisma.DbNull, finishId: null },
    })
    await touchTrip(tx, tripId)
    await syncUniversalRows(tx, householdId)
  })
  return failure ?? getTrip(householdId, tripId)
}

export interface TripInput {
  label?: string | null
  startDate?: Date | null
  endDate?: Date | null
  pinToPaprika?: boolean
  /** Only while the trip is under review; `buildTrip` can also set it. */
  recurringItemIds?: string[]
  /** Only while the trip is under review. Items not mentioned stay as they are. */
  looseItems?: LooseItemChange[]
}

/** Change a trip's details while it is under review or active. */
export async function updateTrip(householdId: string, tripId: string, input: TripInput): Promise<Result<TripDetail>> {
  const { label, startDate, endDate, pinToPaprika, recurringItemIds, looseItems } = input
  const failure = await changeHousehold(householdId, async (tx): Promise<Failure | void> => {
    const trip = await findTrip(tx, householdId, tripId)
    if (!trip) return notFound('Trip')
    if (trip.status === 'FINISHED') return wrongStatus('A finished trip is read-only')
    if (recurringItemIds && trip.status !== 'REVIEW') {
      return wrongStatus('Recurring buys can only be chosen while the trip is under review')
    }
    if (looseItems && trip.status !== 'REVIEW') {
      return wrongStatus('Pasted items can only be changed while the trip is under review')
    }
    const problem = checkDates(
      startDate === undefined ? trip.startDate : startDate,
      endDate === undefined ? trip.endDate : endDate
    )
    if (problem) return invalid(problem)

    const recurring = recurringItemIds && (await tx.recurringGroceryItem.findMany({
      where: { householdId, isActive: true, id: { in: recurringItemIds } },
    }))
    let ticked = recurring?.map(item => item.id)
    let loose = readLooseItems(trip.looseItems)
    if (looseItems) {
      if (looseItems.some(change => !loose.some(item => item.id === change.id))) return notFound('Item')
      const buys = await tx.recurringGroceryItem.findMany({ where: { householdId, isActive: true } })
      const changed = changeLooseItems(loose, looseItems, buys, await loadSectionOverrides(tx, householdId))
      if (typeof changed === 'string') return invalid(changed)
      // Buys that no loose item asks for any more are unticked; the checklist can tick them again.
      const linked = new Set(changed.map(item => item.recurringItemId))
      const dropped = new Set(loose.map(item => item.recurringItemId).filter(id => id !== undefined && !linked.has(id)))
      ticked = (ticked ?? trip.recurringItemIds).filter(id => !dropped.has(id))
      loose = changed
    }
    await tx.shoppingTrip.update({
      where: { id: tripId },
      data: {
        label: label === undefined ? undefined : label?.trim() || null,
        startDate,
        endDate,
        pinToPaprika,
        recurringItemIds: ticked && tickLooseItems(ticked, loose),
        looseItems: looseItems && toJson(loose),
      },
    })
    await touchTrip(tx, tripId)
  })
  return failure ?? getTrip(householdId, tripId)
}
