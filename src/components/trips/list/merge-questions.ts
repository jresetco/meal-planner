/** Which items the list asks about: "Are X and Y the same thing?" Pure functions. */
import { isMaybeSame } from '@/lib/trips/food'
import type { Trip, TripItem } from '../data/types'
import { itemFood, sourcesOf } from '../merged-items'
import { listItems } from '../trip-view'

export interface MergeQuestion {
  item: TripItem
  /** The other item, or the pantry staple. */
  other: { item: TripItem; staple?: never } | { item?: never; staple: string }
  /** One thing, twice on the list: once from a recipe and once added by hand. */
  isTwice: boolean
}

/** A row the server hasn't stored yet can't be merged. */
export const canMerge = (item: TripItem): boolean => !item.id.startsWith('new-')

/** The first open question, or null. Bought items and answered questions are left alone. */
export function nextQuestion(trip: Trip): MergeQuestion | null {
  const items = listItems(trip).filter(item => !item.isChecked && canMerge(item)).map(item => ({ item, food: itemFood(item) }))
  const isApart = (a: { id?: string; food: string }, b: { id?: string; food: string }) =>
    trip.mergeChoices.some(choice => choice.decision === 'KEEP_APART' && (
      a.food === b.food
        ? (choice.itemId === a.id && choice.intoItemId === b.id) || (choice.itemId === b.id && choice.intoItemId === a.id)
        : (choice.fromKey === a.food && choice.toKey === b.food) || (choice.fromKey === b.food && choice.toKey === a.food)
    ))

  for (const [i, a] of items.entries()) {
    for (const b of items.slice(i + 1)) {
      const isTwice = a.food === b.food
      if (!isTwice && !isMaybeSame(a.food, b.food)) continue
      if (isApart({ id: a.item.id, food: a.food }, { id: b.item.id, food: b.food })) continue
      // The one more recipes ask for gives the name, else the plainer one.
      const [kept, merged] = [a, b].sort((x, y) =>
        (sourcesOf(y.item)?.length ?? 0) - (sourcesOf(x.item)?.length ?? 0) || x.food.length - y.food.length)
      return { item: merged.item, other: { item: kept.item }, isTwice }
    }
    const staple = trip.staples.find(({ name }) => isMaybeSame(a.food, name) && !isApart({ food: a.food }, { food: name }))
    if (staple) return { item: a.item, other: { staple: staple.name }, isTwice: false }
  }
  return null
}
