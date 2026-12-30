/** How a trip under review is read and changed by the review screen. Pure functions. */
import { listName } from '@/lib/trips/food'
import { normalizeItemName } from '@/lib/trips/item-name'
import { parseOutline } from '@/lib/trips/parse-lines'
import { synonymsOf } from '../data/trip-changes'
import type { Line, LineChange, LineIngredient, Trip } from '../data/types'
import { lineName } from '../trip-view'

export type Outcome = NonNullable<LineChange['outcome']>

/** The meal as pasted, without its source or listed items: "Soba (Paprika?)" is "Soba". */
export const mealName = (line: Line): string => parseOutline(line.sourceLine).meals.at(0)?.name ?? line.sourceLine

export function rowTitle(line: Line): string {
  const name = lineName(line)
  return name === line.sourceLine ? mealName(line) : name
}

/** Which of the three outcomes a line shows: the one the user chose, else what the app made of it. */
export function lineOutcome(line: Line): Outcome {
  if (line.chosenOutcome) return line.chosenOutcome
  if (line.kind === 'SIMPLE_MEAL' && line.status === 'MATCHED') return 'SIMPLE_MEAL'
  return line.kind !== 'UNRESOLVED' || line.sourceHint === 'PAPRIKA' ? 'RECIPE' : 'LINK'
}

/** Where the pasted line says the recipe is. */
export function sourceTag(line: Line): string | null {
  if (line.sourceHint === 'PAPRIKA') return 'Paprika'
  if (line.sourceHint === 'WEB') return /youtube/i.test(line.sourceLine) ? 'YouTube' : 'Web'
  return null
}

/** Whether a simple meal comes from the saved ones. */
export function savedTag(line: Line): string {
  if (!line.simpleMeal) return 'New'
  return line.draftSimpleMeal ? 'Saved, with changes' : 'Saved'
}

/** What to do about a line that isn't ready, or null. */
export function lineTask(line: Line): string | null {
  if (line.isReady) return null
  const outcome = lineOutcome(line)
  if (outcome === 'SIMPLE_MEAL') return 'Add at least one ingredient.'
  if (outcome === 'LINK') return 'Not in Paprika yet. Paste a link, or switch the type.'
  if (line.status === 'NEEDS_PICK') return 'Choose which recipe you meant.'
  return line.sourceHint === 'PAPRIKA' && !line.chosenOutcome
    ? 'Not found in Paprika. Search for it, or re-sync.'
    : 'Search Paprika and choose a recipe.'
}

export const openLines = (lines: Line[]): Line[] => lines.filter(line => !line.isReady)

/** Recurring buys the pasted list asks for. They stay ticked as long as the pasted item is there. */
export const listedRecurringIds = ({ looseItems }: Pick<Trip, 'looseItems'>): Set<string> =>
  new Set(looseItems.flatMap(item => (item.disposition === 'RECURRING' && item.recurringItemId) || []))

// ───────────────────────── Ingredients ─────────────────────────

/** A recipe's own ingredients and the ones listed under it. */
export function splitIngredients(line: Line): { own: LineIngredient[]; listed: LineIngredient[] } {
  const end = Math.max(line.ingredients.length - line.extraItems.length, 0)
  return { own: line.ingredients.slice(0, end), listed: line.ingredients.slice(end) }
}

interface Tickable {
  name: string
  included: boolean
}

/** The items after ticking or unticking the one at `k`. The server goes by name, so the others of that name follow. */
export function withToggled<T extends Tickable>(items: T[], k: number, included: boolean): T[] {
  const name = normalizeItemName(items[k].name)
  return items.map(item => (normalizeItemName(item.name) === name ? { ...item, included } : item))
}

/** The full list of names to leave off, after ticking or unticking the one at `k`. */
export const excludedAfterToggle = (items: Tickable[], k: number, included: boolean): string[] =>
  withToggled(items, k, included).filter(item => !item.included).map(item => item.name)

/** The full list of names to leave off, after ticking or unticking all of them. */
export const excludedAfterAll = (items: Tickable[], included: boolean): string[] =>
  included ? [] : items.map(item => item.name)

type MealInput = NonNullable<NonNullable<LineChange['simpleMeal']>['ingredients']>[number]
/** An ingredient of a simple meal, with the amount as written. A new one has no section: the server picks it. */
export type MealItem = Pick<MealInput, 'name' | 'section'> & {
  quantity: number | null
  unit: string | null
  optional: boolean
  included: boolean
}

/** A simple meal's ingredients as written, including the ones listed with the line. */
export function mealItems(line: Line): MealItem[] {
  const meal = line.draftSimpleMeal ?? line.simpleMeal
  return [...(meal?.ingredients ?? []), ...line.extraItems].map((item, k) => ({
    ...item,
    included: line.ingredients[k]?.included ?? true,
  }))
}

/** The change that gives a simple meal these ingredients. Unticked ones stay in the meal. */
export const mealChange = (items: MealItem[]): LineChange => ({
  simpleMeal: {
    ingredients: items.map(({ name, quantity, unit, section, optional }) => ({ name, quantity, unit, section, optional })),
  },
  excludedIngredients: items.filter(item => !item.included).map(item => item.name),
})

/** What the written amounts of a simple meal are multiplied by for the chosen servings. */
export function mealFactor(line: Line): number {
  const written = (line.draftSimpleMeal ?? line.simpleMeal)?.servings
  return line.servings && written ? line.servings / written : 1
}

/** The items as shown in the checklist: with the amounts for the chosen servings. */
export function scaledItems(items: MealItem[], line: Line): LineIngredient[] {
  const factor = mealFactor(line)
  return items.map(({ name, quantity, unit, optional, included }) => ({
    name, unit, optional, included,
    quantity: quantity === null ? null : Math.round(quantity * factor * 100) / 100,
  }))
}

/** What the household keeps for an ingredient. */
export interface IngredientMark {
  /** An "always have" pantry staple. */
  isPantry: boolean
  /** An active recurring buy. */
  isRecurring: boolean
  /** It is ticked for this trip, so the ingredient is bought even if it is a staple. */
  isTicked: boolean
  /** Whether the button that shows it can take it back: only what was added from this trip. */
  canUndoPantry: boolean
  canUndoRecurring: boolean
}

/** Looks ingredients up by the name they have on the list, so that every spelling of one gets the same marks. */
export function readMarks(trip: Pick<Trip, 'staples' | 'recurringItems' | 'synonyms'>): (name: string) => IngredientMark {
  const synonyms = synonymsOf(trip)
  const staples = trip.staples.filter(staple => staple.mode === 'ALWAYS_HAVE')
  const buys = trip.recurringItems.map(buy => ({ ...buy, name: listName(buy.name, synonyms) }))
  return name => {
    const key = listName(name, synonyms)
    const staple = staples.filter(other => other.name === key)
    const buy = buys.filter(other => other.name === key)
    return {
      isPantry: staple.length > 0,
      isRecurring: buy.length > 0,
      isTicked: buy.some(other => other.ticked),
      canUndoPantry: staple.some(other => other.canUndo),
      canUndoRecurring: buy.some(other => other.canUndo),
    }
  }
}

// ───────────────────────── Links ─────────────────────────

/** A typed web address with its scheme, "" for a blank one, or null when it can't be one. */
export function readWebAddress(text: string): string | null {
  const typed = text.trim()
  if (!typed) return ''
  let address: URL
  try {
    address = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`)
  } catch {
    return null
  }
  if (!['http:', 'https:'].includes(address.protocol)) return null
  return address.hostname.includes('.') && !address.username && !address.password ? address.href : null
}
