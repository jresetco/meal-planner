import { describe, expect, it } from 'vitest'
import type { Line, Trip } from '../data/types'
import {
  excludedAfterToggle, lineOutcome, lineTask, listedRecurringIds, mealChange, mealItems, readMarks, readWebAddress, rowTitle,
  scaledItems, sourceTag, splitIngredients, withToggled,
} from './review-view'

const line = (change: Partial<Line>): Line => ({
  id: 'l', position: 0, sourceLine: 'Soba Noodles (Paprika?)', kind: 'UNRESOLVED', status: 'UNMATCHED', confidence: null,
  servings: null, sourceUrl: null, recipe: null, simpleMeal: null, sourceHint: null, extraItems: [], draftSimpleMeal: null,
  candidates: [], isReady: false, chosenOutcome: null, saveSimpleMeal: true, ingredients: [], ...change,
})
const ing = (name: string, included = true) => ({ name, quantity: 1, unit: null, optional: false, included })
const stored = (name: string, quantity: number | null = null) =>
  ({ name, quantity, unit: null, section: 'PRODUCE' as const, optional: false })

describe('reading a line', () => {
  it('names an open line without its source hint, and a matched one after its recipe', () => {
    expect(rowTitle(line({}))).toBe('Soba Noodles')
    expect(rowTitle(line({ recipe: { id: 'r', name: 'Cold Soba', writtenYield: 2 } }))).toBe('Cold Soba')
  })

  it('shows the chosen outcome, else what the app made of the line', () => {
    expect(lineOutcome(line({}))).toBe('LINK')
    expect(lineOutcome(line({ sourceHint: 'PAPRIKA' }))).toBe('RECIPE')
    expect(lineOutcome(line({ kind: 'RECIPE', status: 'NEEDS_PICK' }))).toBe('RECIPE')
    // The best candidate is a saved meal, but nothing is chosen yet.
    expect(lineOutcome(line({ kind: 'SIMPLE_MEAL', status: 'NEEDS_PICK' }))).toBe('RECIPE')
    expect(lineOutcome(line({ kind: 'SIMPLE_MEAL', status: 'MATCHED' }))).toBe('SIMPLE_MEAL')
    expect(lineOutcome(line({ kind: 'RECIPE', status: 'MATCHED', chosenOutcome: 'LINK' }))).toBe('LINK')
  })

  it('says what an open line needs', () => {
    expect(lineTask(line({ isReady: true }))).toBeNull()
    expect(lineTask(line({ kind: 'RECIPE', status: 'NEEDS_PICK' }))).toMatch(/which recipe/)
    expect(lineTask(line({ kind: 'SIMPLE_MEAL', status: 'MATCHED' }))).toMatch(/ingredient/)
  })

  it('names the source', () => {
    expect(sourceTag(line({ sourceHint: 'WEB', sourceLine: 'Dumplings (Youtube)' }))).toBe('YouTube')
    expect(sourceTag(line({ sourceHint: 'WEB' }))).toBe('Web')
    expect(sourceTag(line({}))).toBeNull()
  })
})

describe('ingredients', () => {
  it('sends every name that is left off, not only the last one', () => {
    const items = [ing('rice'), ing('salt', false), ing('soy sauce')]
    expect(excludedAfterToggle(items, 2, false)).toEqual(['salt', 'soy sauce'])
    expect(excludedAfterToggle(items, 1, true)).toEqual([])
  })

  it('ticks and unticks an ingredient that is listed twice as one', () => {
    const items = [ing('Butter'), ing('rice'), ing('butter (melted)')]
    expect(excludedAfterToggle(items, 0, false)).toEqual(['Butter', 'butter (melted)'])
    const unticked = [ing('Butter', false), ing('rice', false), ing('butter (melted)', false)]
    expect(excludedAfterToggle(unticked, 2, true)).toEqual(['rice'])
    expect(withToggled(unticked, 0, true).map(item => item.included)).toEqual([true, false, true])
  })

  it('separates the listed items from the recipe', () => {
    const { own, listed } = splitIngredients(line({ ingredients: [ing('rice'), ing('beans')], extraItems: [stored('beans')] }))
    expect([own, listed].map(list => list.map(i => i.name))).toEqual([['rice'], ['beans']])
  })

  it('edits a simple meal together with its listed items and keeps what is unticked', () => {
    const items = mealItems(line({
      simpleMeal: { id: 'm', name: 'Tacos', servings: 2, ingredients: [stored('beef', 3)] },
      extraItems: [stored('salsa')], ingredients: [ing('beef', false), ing('salsa')],
    }))
    expect(mealChange(items)).toEqual({
      simpleMeal: { ingredients: [stored('beef', 3), stored('salsa')] },
      excludedIngredients: ['beef'],
    })
  })

  it('scales the amounts shown to the chosen servings', () => {
    const meal = { id: 'm', name: 'Tacos', servings: 2, ingredients: [stored('beef', 3)] }
    const tacos = line({ simpleMeal: meal, servings: 4 })
    expect(scaledItems(mealItems(tacos), tacos)[0].quantity).toBe(6)
  })
})

it('marks every spelling of a pantry staple and a recurring buy, by the name on the list', () => {
  const buy = { id: 'b', quantity: null, unit: null, section: 'PRODUCE' as const, ticked: true, canUndo: true }
  const markOf = readMarks({
    staples: [
      { name: 'onion', mode: 'ALWAYS_HAVE', canUndo: false }, { name: 'paprika', mode: 'CHECK_FIRST', canUndo: false },
      { name: 'green onion', mode: 'ALWAYS_HAVE', canUndo: true },
    ],
    recurringItems: [{ ...buy, name: 'Green Onions' }],
    synonyms: [{ from: 'scallion', to: 'Green onions' }],
  })
  const none = { isPantry: false, isRecurring: false, isTicked: false, canUndoPantry: false, canUndoRecurring: false }
  expect(markOf('Onions (diced)')).toEqual({ ...none, isPantry: true })
  expect(markOf('Scallions')).toEqual(
    { isPantry: true, isRecurring: true, isTicked: true, canUndoPantry: true, canUndoRecurring: true }
  )
  // "Check first" is asked about on the list, not left off.
  expect(markOf('paprika')).toEqual(none)
  expect(markOf('constructor')).toEqual(none)
})

it('finds the recurring buys the pasted list asks for', () => {
  const item = { id: 'x', name: 'Eggs', group: 'Misc', section: 'EGGS_DAIRY' as const, recurringItemId: 'eggs' }
  const looseItems: Trip['looseItems'] = [
    { ...item, disposition: 'RECURRING' },
    { ...item, disposition: 'TRIP_ONLY', recurringItemId: 'milk' },
  ]
  expect([...listedRecurringIds({ looseItems })]).toEqual(['eggs'])
})

it('accepts web addresses only', () => {
  expect(readWebAddress(' example.com/soba ')).toBe('https://example.com/soba')
  expect(readWebAddress('http://example.com/')).toBe('http://example.com/')
  expect(readWebAddress('  ')).toBe('')
  for (const bad of ['javascript:alert(1)', 'ftp://example.com', 'soba', 'not a link', 'mailto:a@example.com']) {
    expect(readWebAddress(bad)).toBeNull()
  }
})
