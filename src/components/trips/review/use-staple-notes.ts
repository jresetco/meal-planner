'use client'

import { useMemo } from 'react'
import { showMessage, type HouseholdItemChange, type Trip, type useTrip } from '../data'
import type { IngredientMarks } from '../mark-buttons'
import { readMarks } from './review-view'

/** Which ingredients are pantry staples or recurring buys, and adding or taking them back. */
export function useIngredientMarks(
  trip: Trip,
  setHouseholdItem: ReturnType<typeof useTrip>['setHouseholdItem']
): IngredientMarks {
  const markOf = useMemo(() => readMarks(trip), [trip])

  const save = async (change: HouseholdItemChange, done: string) => {
    // A failure is undone and shown by the store.
    if ((await setHouseholdItem(change)).ok) showMessage(done)
  }

  return {
    markOf,
    onPantry(name) {
      const { isPantry, isTicked, canUndoPantry } = markOf(name)
      if (!isPantry) {
        void save({ name, inPantry: true }, isTicked
          ? `${name} added to pantry staples. It stays on this list as a recurring buy.`
          : `${name} added to pantry staples.`)
      } else if (canUndoPantry) {
        void save({ name, inPantry: false }, `${name} removed from pantry staples.`)
      } else {
        showMessage(`${name} was a pantry staple already. Change it in Settings.`)
      }
    },
    onRecurring(name) {
      const { isRecurring, canUndoRecurring } = markOf(name)
      if (!isRecurring) void save({ name, isRecurring: true }, `${name} added to recurring buys.`)
      else if (canUndoRecurring) void save({ name, isRecurring: false }, `${name} removed from recurring buys.`)
      else showMessage(`${name} was a recurring buy already. Change it in Settings.`)
    },
  }
}
