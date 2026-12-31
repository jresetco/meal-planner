/** How trip data is read for display. Pure functions, shared by the screens. */
import { STORE_SECTIONS } from '@/lib/constants'
import type { Line, StoreSection, Trip, TripItem } from './data/types'
import { foldMerged } from './merged-items'

/** A name as part of a test id: "Black pepper" is "black-pepper". */
export const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** "1 meal", "3 meals", "2 needs" with its own plural. */
export const countLabel = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export const sectionLabel = (section: StoreSection): string =>
  STORE_SECTIONS.find(s => s.value === section)?.label ?? section

// Trip dates are stored as midnight UTC. In local time they would show as the day before.
const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** "Dec 21 to Dec 27", "From Dec 21", or "No dates set". */
export function formatTripDates({ startDate, endDate }: Pick<Trip, 'startDate' | 'endDate'>): string {
  if (startDate && endDate) return `${formatDay(startDate)} to ${formatDay(endDate)}`
  if (startDate) return `From ${formatDay(startDate)}`
  return endDate ? `Until ${formatDay(endDate)}` : 'No dates set'
}

/** A trip's label, or a name made from its dates. */
export function tripName(trip: Pick<Trip, 'label' | 'startDate' | 'createdAt'>): string {
  if (trip.label) return trip.label
  if (trip.startDate) return `Week of ${formatDay(trip.startDate)}`
  const created = new Date(trip.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `Trip from ${created}`
}

// ───────────────────────── Lines ─────────────────────────

/** The recipe's or meal's name, or what was pasted. */
export const lineName = (line: Line): string =>
  line.recipe?.name ?? line.draftSimpleMeal?.name ?? (line.status === 'MATCHED' ? line.simpleMeal?.name : null) ?? line.sourceLine

/** Servings the amounts were written for; null = unknown, so they aren't scaled. */
export const lineYield = (line: Line): number | null =>
  line.recipe ? line.recipe.writtenYield : (line.draftSimpleMeal?.servings ?? line.simpleMeal?.servings ?? null)

export function lineStatus(line: Line): { label: string; tone: 'ok' | 'info' | 'warn' } {
  if (line.status === 'MATCHED') {
    return line.kind === 'SIMPLE_MEAL' ? { label: 'Manual entry', tone: 'info' } : { label: 'Matched', tone: 'ok' }
  }
  return line.status === 'NEEDS_PICK' ? { label: 'Pick one', tone: 'warn' } : { label: 'Unmatched', tone: 'warn' }
}

// ───────────────────────── List items ─────────────────────────

/** Items merged by hand count as one. */
const visible = (trip: Trip) => foldMerged(trip.items ?? []).filter(item => !item.isHidden)

/**
 * The rows to buy, in display order. An unchecked item that nothing needs any
 * more is left out: the server deletes it at the next rebuild.
 */
export const listItems = (trip: Trip): TripItem[] =>
  visible(trip).filter(item =>
    !item.isStaple && item.stockCheck !== 'PENDING' && item.stockCheck !== 'HAVE' &&
    (item.isChecked || !item.noLongerNeeded))

/** The rows under "Check you have": not answered yet, or more is needed than when the answer was "have it". */
export const stockItems = (trip: Trip): TripItem[] =>
  visible(trip).filter(item =>
    !item.isStaple && (item.stockCheck === 'PENDING' || (item.stockCheck === 'HAVE' && item.needsMore)))

/** The rows under "Excluded by pantry". */
export const excludedItems = (trip: Trip): TripItem[] => visible(trip).filter(item => item.isStaple)

export function tripProgress(trip: Trip): { done: number; total: number; percent: number } {
  const items = listItems(trip)
  const done = items.filter(item => item.isChecked).length
  return { done, total: items.length, percent: items.length ? (done / items.length) * 100 : 0 }
}
