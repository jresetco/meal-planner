import { describe, expect, it } from 'vitest'
import { draftItem } from './data/trip-changes'
import type { Trip, TripItem } from './data/types'
import { nextQuestion } from './list/merge-questions'
import { foldMerged, mergesOf, neededAmount, shownAmounts, type ItemSource, type MergeChoice } from './merged-items'
import { listItems, tripProgress } from './trip-view'

const source = (quantity: number | null, unit: string | null, name: string, recipe = 'Soup'): ItemSource => ({ recipe, name, quantity, unit })
/** A row computed from recipes. */
function row(id: string, food: string, sources: ItemSource[], fields: Partial<TripItem> = {}): TripItem {
  return {
    ...draftItem(id, { name: food }), origin: 'RECIPE', sourceKey: `${food}|food`, section: 'PRODUCE',
    mealNames: [...new Set(sources.map(s => s.recipe))], sources: sources as unknown as TripItem['sources'],
    quantity: sources[0]?.quantity ?? null, unit: sources[0]?.unit ?? null, ...fields,
  }
}
const byHand = (id: string, name: string, fields: Partial<TripItem> = {}): TripItem => ({ ...draftItem(id, { name }), ...fields })
const choice = (fields: Partial<MergeChoice>): MergeChoice => ({
  id: 'c1', decision: 'MERGE', isAlways: true, fromKey: 'yellow onion', toKey: 'onion', fromName: 'yellow onion', toName: 'onion',
  name: 'onion', itemId: 'b', intoItemId: 'a', ...fields,
})
const trip = (items: TripItem[], fields: Partial<Trip> = {}): Trip =>
  ({ items, mergeChoices: [], staples: [], synonyms: [], sectionOrder: ['PRODUCE', 'OTHER'], ...fields }) as unknown as Trip

describe('foldMerged', () => {
  const onion = row('a', 'onion', [source(1, null, 'onion')])
  const yellow = row('b', 'yellow onion', [source(2, null, 'yellow onions', 'Stew')], { mergedIntoId: 'a' })

  it('leaves a list without merges alone', () => {
    const items = [onion, row('c', 'garlic', [])]
    expect(foldMerged(items)).toBe(items)
  })

  it('shows one row with the amounts and recipes of all', () => {
    const [only, ...others] = foldMerged([yellow, onion])
    expect(others).toEqual([])
    expect(only).toMatchObject({ id: 'a', mealNames: ['Soup', 'Stew'] })
    expect(shownAmounts(only)).toMatchObject({ amount: '3' })
  })

  it('follows a merge into a merged row, and counts an item added by hand', () => {
    const extra = byHand('c', 'cooking onions', { quantity: 2, mergedIntoId: 'b' })
    const [only] = foldMerged([onion, yellow, extra])
    expect(shownAmounts(only).amount).toBe('5')
  })

  it('keeps rows whose other half is gone, and doesn\'t hang on a circle', () => {
    expect(foldMerged([yellow])).toEqual([yellow])
    expect(foldMerged([{ ...onion, mergedIntoId: 'b' }, yellow]).length).toBeLessThanOrEqual(2)
  })

  it('counts a merged row once in the progress, and hides it with the row in front', () => {
    expect(tripProgress(trip([onion, yellow])).total).toBe(1)
    expect(listItems(trip([{ ...onion, isHidden: true }, yellow]))).toEqual([])
  })
})

describe('shownAmounts', () => {
  it.each<[string, TripItem, { amount: string; isConverted: boolean; recipes: string }]>([
    ['the store amount, and what the recipes ask for', row('a', 'cucumber', [source(2, 'cup', 'diced cucumbers')]),
      { amount: '2 medium', isConverted: true, recipes: '2 cups' }],
    ['a count as it is', row('a', 'avocado', [source(2, null, 'avocados')]), { amount: '2', isConverted: false, recipes: '' }],
    ['meat by weight', row('a', 'ground beef', [source(1.5, 'lb', 'ground beef')]), { amount: '1½ lb', isConverted: false, recipes: '' }],
    ['what is known when no size is', row('a', 'dragon scale', [source(3, 'tbsp', 'dragon scales')]), { amount: '3 tbsp', isConverted: false, recipes: '' }],
    ['the amount the user typed', row('a', 'cucumber', [source(2, 'cup', 'cucumbers')], { quantity: 5, unit: null, userEditedQuantity: true }),
      { amount: '5', isConverted: false, recipes: '2 cups' }],
    ['a recurring buy as it was saved', row('a', 'milk', [source(2, 'cup', 'milk', 'Recurring')]), { amount: '2 cups', isConverted: false, recipes: '' }],
    ['an item added by hand as it was typed', byHand('a', 'cucumber', { quantity: 2, unit: 'cup' }), { amount: '2 cups', isConverted: false, recipes: '' }],
    ['a row from before amounts were kept', { ...row('a', 'cilantro', []), sources: null, sourceKey: 'chopped cilantro|volume', name: 'chopped cilantro', quantity: 1, unit: 'cup' },
      { amount: '1 bunch', isConverted: true, recipes: '1 cup' }],
    ['no amount', row('a', 'lettuce', [source(null, null, 'lettuce')]), { amount: '', isConverted: false, recipes: '' }],
  ])('shows %s', (_, item, expected) => expect(shownAmounts(item)).toEqual(expected))

  it('keeps the bought amount when more is needed, and says how much is needed', () => {
    const item = row('a', 'cucumber', [source(6, 'cup', 'cucumbers')], { quantity: 2, unit: 'cup', derivedQuantity: 6, derivedUnit: 'cup', needsMore: true })
    expect(shownAmounts(item).amount).toBe('2 medium')
    expect(neededAmount(item)).toBe('4 medium')
  })
})

describe('mergesOf', () => {
  const both = row('a', 'onion', [source(1, null, 'onion'), source(2, null, 'yellow onions', 'Stew')])

  it('finds a merge of two rows, and one that a rebuild made a single row', () => {
    const yellow = row('b', 'yellow onion', [source(2, null, 'yellow onions')], { mergedIntoId: 'a' })
    const choices = [choice({})]
    expect(mergesOf(trip([both, yellow], { mergeChoices: choices }), both)).toEqual(choices)
    expect(mergesOf(trip([both], { mergeChoices: choices }), both)).toEqual(choices)
  })

  it('leaves out other rows and answers that kept items apart', () => {
    const garlic = row('c', 'garlic', [source(1, null, 'garlic')])
    expect(mergesOf(trip([both, garlic], { mergeChoices: [choice({})] }), garlic)).toEqual([])
    expect(mergesOf(trip([both], { mergeChoices: [choice({ decision: 'KEEP_APART' })] }), both)).toEqual([])
  })
})

describe('nextQuestion', () => {
  const onion = row('a', 'onion', [source(1, null, 'onion'), source(1, null, 'onion', 'Stew')])
  const yellow = row('b', 'yellow onion', [source(2, null, 'yellow onions')])

  it('asks about a kind and the plain food, and keeps the one more recipes ask for', () => {
    expect(nextQuestion(trip([yellow, onion]))).toMatchObject({ item: { id: 'b' }, other: { item: { id: 'a' } }, isTwice: false })
  })

  it.each([['b', 'a', 'yellow onion', 'onion'], ['a', 'b', 'onion', 'yellow onion']])(
    'does not ask again after "keep apart" (%s, %s)', (itemId, intoItemId, fromKey, toKey) => {
      const mergeChoices = [choice({ decision: 'KEEP_APART', itemId, intoItemId, fromKey, toKey })]
      expect(nextQuestion(trip([yellow, onion], { mergeChoices }))).toBeNull()
    })

  it('asks about something added by hand that a recipe needs too', () => {
    expect(nextQuestion(trip([onion, byHand('m', 'Onions')]))).toMatchObject({ item: { id: 'm' }, isTwice: true })
  })

  it('asks whether an item is a pantry staple', () => {
    const staples = [{ name: 'onion', mode: 'ALWAYS_HAVE' as const, canUndo: false }] as Trip['staples']
    expect(nextQuestion(trip([yellow], { staples }))).toMatchObject({ item: { id: 'b' }, other: { staple: 'onion' } })
  })

  it('leaves alone what is bought, different or not stored yet', () => {
    expect(nextQuestion(trip([onion, { ...yellow, isChecked: true }]))).toBeNull()
    expect(nextQuestion(trip([onion, row('c', 'red onion', []), row('d', 'garlic', [])]))).toBeNull()
    expect(nextQuestion(trip([onion, byHand('new-1', 'Onions')]))).toBeNull()
  })
})
