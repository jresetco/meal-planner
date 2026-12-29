import prisma from '@/lib/db'
import { changeLooseItems, tickLooseItems, type LooseItemChange } from '../loose-items'
import { canBuildTrip, canReopenTrip, finishTrip as finishChanges } from '../lifecycle'
import {
  changeHousehold, checkDates, findTrip, invalid, isReady, notFound, ok, readLooseItems, toJson, touchTrip, wrongStatus,
  type AiHelpers, type Db, type Failure, type Result, type TripWithLines,
} from './common'
import { loadRecipeIngredients, syncUniversalRows, writeDerivedItems } from './list'
import { addTripOnlyItems, loadSectionOverrides, saveLooseItems } from './loose'
import { getTrip, type TripDetail } from './read'

const findActiveTrip = (db: Db, householdId: string) =>
  db.shoppingTrip.findFirst({ where: { householdId, status: 'ACTIVE' } })

export interface BuildInput {
  /**
   * Recurring buys ticked for the trip; leave out to keep the trip's current
   * ticks. Loose items with the disposition RECURRING are always ticked.
   */
  recurringItemIds?: string[]
  /** Finish the active trip, if there is one. */
  confirmFinishActive?: boolean
}

async function checkBuild(
  db: Db,
  householdId: string,
  tripId: string,
  { confirmFinishActive }: BuildInput
): Promise<Result<TripWithLines>> {
  const trip = await findTrip(db, householdId, tripId)
  if (!trip) return notFound('Trip')
  if (trip.status !== 'REVIEW') return wrongStatus('Only a trip under review can be built')
  if (!canBuildTrip(trip.recipes)) {
    return {
      ok: false,
      reason: 'not_buildable',
      message: 'Some lines still need a recipe or simple meal',
      lineIds: trip.recipes.filter(line => !isReady(line)).map(line => line.id),
    }
  }
  const active = confirmFinishActive ? null : await findActiveTrip(db, householdId)
  if (active) {
    return {
      ok: false,
      reason: 'needs_confirmation',
      message: 'Building this trip finishes the active trip',
      activeTrip: { id: active.id, label: active.label },
    }
  }
  return ok(trip)
}

/** Turn the trip under review into the active trip with a grocery list. */
export async function buildTrip(
  householdId: string,
  tripId: string,
  input: BuildInput = {},
  ai: AiHelpers = {}
): Promise<Result<TripDetail>> {
  const checked = await checkBuild(prisma, householdId, tripId, input)
  if (!checked.ok) return checked
  const prepared = await loadRecipeIngredients(householdId, checked.data.recipes, [], ai.aiNormalize)

  const failure = await changeHousehold(householdId, async (tx): Promise<Failure | void> => {
    // Checked again under the lock: another build may have finished since.
    const current = await checkBuild(tx, householdId, tripId, input)
    if (!current.ok) return current

    const active = await findActiveTrip(tx, householdId)
    const finished = active && finishChanges(active, new Date())
    if (finished) await tx.shoppingTrip.updateMany({ where: { householdId, status: 'ACTIVE' }, data: finished })

    const recurring = await tx.recurringGroceryItem.findMany({
      where: { householdId, isActive: true, id: { in: input.recurringItemIds ?? current.data.recurringItemIds } },
    })
    const looseItems = readLooseItems(current.data.looseItems)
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

export async function finishTrip(householdId: string, tripId: string): Promise<Result<TripDetail>> {
  const failure = await changeHousehold(householdId, async (tx): Promise<Failure | void> => {
    const trip = await findTrip(tx, householdId, tripId)
    if (!trip) return notFound('Trip')
    const data = finishChanges(trip, new Date())
    if (!data) return wrongStatus('Only an active trip can be finished')
    await tx.shoppingTrip.update({ where: { id: tripId }, data })
    await touchTrip(tx, tripId)
  })
  return failure ?? getTrip(householdId, tripId)
}

/** Make a finished trip active again and bring its universal items up to date. */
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
    await tx.shoppingTrip.update({ where: { id: tripId }, data: { status: 'ACTIVE', finishedAt: null } })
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
