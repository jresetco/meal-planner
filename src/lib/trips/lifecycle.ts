import type { TripRecipeStatus, TripStatus } from './types'

export interface BuildableLine {
  status: TripRecipeStatus
  recipeId: string | null
  simpleMealId: string | null
  draftSimpleMeal: unknown
}

/** A drafted meal the user hasn't given any ingredients yet. */
function isEmptyDraft(draft: unknown): boolean {
  if (typeof draft !== 'object' || draft === null || !('ingredients' in draft)) return false
  return Array.isArray(draft.ingredients) && draft.ingredients.length === 0
}

/** A line is ready when it is matched and what it matched still exists and has something to buy. */
function isLineReady(line: BuildableLine): boolean {
  return (
    line.status === 'MATCHED' &&
    !isEmptyDraft(line.draftSimpleMeal) &&
    (line.recipeId !== null || line.simpleMealId !== null || (line.draftSimpleMeal ?? null) !== null)
  )
}

/** A trip can be built once all its lines are ready. Without lines its list has only recurring and universal items. */
export function canBuildTrip(lines: BuildableLine[]): boolean {
  return lines.every(isLineReady)
}

/** The changes that finishing a trip makes, or null when it isn't active. */
export function finishTrip(
  trip: { status: TripStatus },
  now: Date
): { status: 'FINISHED'; finishedAt: Date } | null {
  return trip.status === 'ACTIVE' ? { status: 'FINISHED', finishedAt: now } : null
}

/** A finished trip can be reopened only while no other trip is active. */
export function canReopenTrip(trip: { status: TripStatus }, hasActiveTrip: boolean): boolean {
  return trip.status === 'FINISHED' && !hasActiveTrip
}

/** Universal items that appear on the next trip: those not bought yet. */
export function carryOverUniversalItems<T extends { boughtAt: Date | null }>(items: T[]): T[] {
  return items.filter(item => item.boughtAt === null)
}
