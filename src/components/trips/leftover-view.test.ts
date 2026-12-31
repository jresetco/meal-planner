import { describe, expect, it } from 'vitest'
import { draftItem } from './data/trip-changes'
import type { Trip, TripItem } from './data/types'
import { choiceLabel, choiceOrPreset, followsAll, leftoverViews } from './leftover-view'

const item = (id: string, fields: Partial<TripItem> = {}): TripItem => ({ ...draftItem(id, { name: id }), ...fields })
const fromRecipe = (id: string, fields: Partial<TripItem> = {}) =>
  item(id, { origin: 'RECIPE', sourceKey: `${id}|food`, mealNames: ['Soup', 'Stew'], ...fields })
const views = (items: TripItem[], fields: Partial<Trip> = {}) =>
  leftoverViews({ items, staples: [], recurringItems: [], synonyms: [], ...fields } as unknown as Trip)

describe('leftoverViews', () => {
  it('says what each item is for, with its amount', () => {
    const [onion, candles, paprika] = views([
      fromRecipe('paprika', { stockCheck: 'PENDING' }),
      fromRecipe('onion', { quantity: 3 }),
      item('candles', { quantity: 2 }),
    ])
    expect(onion).toMatchObject({ name: 'onion', amount: '3', from: 'Soup, Stew', preset: 'LEAVE_OFF', keepNote: '' })
    expect(candles).toMatchObject({ amount: '2', preset: 'UNIVERSAL' })
    expect(paprika.from).toBe('Check you have · Soup, Stew')
  })

  it('answers with the item as it is, and the amount as it shows', () => {
    const [rice] = views([fromRecipe('rice', { quantity: 1.5, unit: 'cups' })])
    expect(rice.answer('UNIVERSAL')).toMatchObject({ itemId: 'rice', choice: 'UNIVERSAL', name: 'rice', quantity: 1.5, unit: 'cup' })
    const [candles] = views([item('candles', { quantity: 2 })])
    expect(candles.answer('UNIVERSAL').shown).toEqual({ quantity: 2, unit: null })
  })

  it('answers with the item\'s own amount when the one that shows has two parts', () => {
    const [milk] = views([
      item('milk', { quantity: 1, unit: 'carton' }), item('oat milk', { quantity: 2, unit: 'bottles', mergedIntoId: 'milk' }),
    ])
    expect(milk.amount).toContain(' + ')
    expect(milk.answer('UNIVERSAL')).toMatchObject({ quantity: 1, unit: 'carton', shown: undefined })
    // And says so, where an amount is saved.
    expect(milk.amountNote('UNIVERSAL')).toBe('Saved as 1 carton.')
    expect(milk.amountNote('RECURRING')).toBe('Saved as 1 carton.')
    expect(milk.amountNote('LEAVE_OFF')).toBe('')
    expect(views([item('milk', { quantity: 1, unit: 'carton' })])[0].amountNote('UNIVERSAL')).toBe('')
  })

  it('says when a recipe\'s item in two parts is saved without an amount', () => {
    const [milk] = views([
      fromRecipe('milk'), item('b', { quantity: 1, unit: 'carton', mergedIntoId: 'milk' }),
      item('c', { quantity: 2, unit: 'bottles', mergedIntoId: 'milk' }),
    ])
    expect(milk.amount).toContain(' + ')
    expect(milk.amountNote('UNIVERSAL')).toBe('Saved without an amount.')
    expect(milk.amountNote('RECURRING')).toBe('')
  })

  it('says what stays and what goes when only a part is on the universal list', () => {
    const [row] = views([
      fromRecipe('ricotta'), item('Fancy ricotta', { origin: 'UNIVERSAL', universalItemId: 'u', mergedIntoId: 'ricotta' }),
    ])
    expect(row.keepNote).toBe('Fancy ricotta stays on the universal list. ricotta is left off.')
  })

  it('doesn\'t offer a recurring buy twice', () => {
    const recurringItems = [{ id: 'r', name: 'Milk', ticked: true, canUndo: false }] as unknown as Trip['recurringItems']
    const [milk, eggs] = views([item('Milk', { origin: 'RECURRING' }), item('Eggs', { origin: 'RECURRING' })], { recurringItems })
    expect(milk.choices).not.toContain('RECURRING')
    expect(eggs.choices).toContain('RECURRING')
  })
})

it('the choice for all skips items that can\'t have it', () => {
  const [plain, universal] = views([item('candles'), item('bulbs', { origin: 'UNIVERSAL', universalItemId: 'u' })])
  expect([plain, universal].map(view => followsAll(view, 'STAPLE'))).toEqual([true, false])
  expect([plain, universal].map(view => followsAll(view, 'BOUGHT'))).toEqual([true, true])
  expect(choiceOrPreset(universal, 'STAPLE')).toBe('KEEP')
  expect(choiceOrPreset(plain, null)).toBe('UNIVERSAL')
})

it.each(['PENDING', 'NEED'] as const)('says that a staple to check first (%s) won\'t be asked about, and only on its own row', stockCheck => {
  const [paprika] = views([fromRecipe('paprika', { stockCheck })])
  expect(choiceLabel(paprika, 'STAPLE')).toBe('Always have it, stop asking')
  expect(choiceLabel(paprika, 'BOUGHT')).toBe('I bought it')
  expect(followsAll(paprika, 'STAPLE')).toBe(false)
  expect(followsAll(paprika, 'BOUGHT')).toBe(true)
  expect(choiceOrPreset(paprika, 'STAPLE')).toBe('STAPLE')
  expect(choiceLabel(views([item('candles')])[0], 'STAPLE')).toBe('Add to pantry staples')
})
