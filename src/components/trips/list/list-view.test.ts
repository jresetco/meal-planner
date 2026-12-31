import { describe, expect, it } from 'vitest'
import { draftItem } from '../data/trip-changes'
import type { Staple, Trip, TripItem } from '../data/types'
import { findNewStaple, householdName, itemSources, listSections, neighborKey } from './list-view'

const item = (id: string, fields: Partial<TripItem> = {}): TripItem => ({ ...draftItem(id, { name: id }), ...fields })
const sectionOrder: Trip['sectionOrder'] = ['PRODUCE', 'OTHER', 'COSTCO']
const same = (id: string) => id
const keys = (trip: Trip, ...rest: [typeof same, Parameters<typeof listSections>[2], Parameters<typeof listSections>[3]?]) =>
  listSections(trip, ...rest).map(s => [s.section, s.rows.map(r => r.key), s.left])

describe('listSections', () => {
  const lime = item('lime', { section: 'PRODUCE' })
  const pear = item('pear', { section: 'PRODUCE', isChecked: true })
  const rice = item('rice', { section: 'COSTCO' })

  it('groups the rows and leaves out empty sections', () => {
    const trip = { items: [lime, pear, rice], sectionOrder } as Trip
    expect(keys(trip, same, [])).toEqual([['PRODUCE', ['lime', 'pear'], 1], ['COSTCO', ['rice'], 1]])
    expect(listSections(trip, same).map(s => s.isOtherStore)).toEqual([false, true])
  })

  it('keeps a held row in place when its item was changed, moved or removed', () => {
    const editing = [{ key: 'lime', item: lime }]
    const moved = { items: [pear, { ...lime, name: 'Zest', section: 'COSTCO', isChecked: true }, rice], sectionOrder } as Trip
    const removed = { items: [pear, rice], sectionOrder } as Trip
    const expected = [['PRODUCE', ['lime', 'pear'], 1], ['COSTCO', ['rice'], 1]]
    expect(keys(moved, same, editing)).toEqual(expected)
    expect(keys(removed, same, editing)).toEqual(expected)
    expect(listSections(moved, same, editing)[0].rows[0].item.name).toBe('lime')
  })

  it('holds an edited row and one with an open menu', () => {
    const trip = { items: [], sectionOrder } as unknown as Trip
    expect(keys(trip, same, [{ key: 'pear', item: pear }, { key: 'lime', item: lime }]))
      .toEqual([['PRODUCE', ['lime', 'pear'], 1]])
  })

  it('leaves out checked rows that are gone, and sections without a row', () => {
    const trip = { items: [lime, pear, { ...rice, isChecked: true }], sectionOrder } as Trip
    expect(keys(trip, same, [], new Set(['pear', 'rice']))).toEqual([['PRODUCE', ['lime'], 1]])
    expect(keys(trip, same, [], new Set(['lime', 'pear', 'rice']))).toEqual([['PRODUCE', ['lime'], 1]])
    expect(keys({ ...trip, items: [pear] } as Trip, same, [], new Set(['pear']))).toEqual([])
  })

  it('keeps a checked row where it was until it leaves, and one with an open menu', () => {
    const fig = item('fig', { section: 'PRODUCE', isChecked: true })
    const trip = { items: [lime, pear, fig], sectionOrder } as Trip
    expect(keys(trip, same, [], new Set())).toEqual([['PRODUCE', ['fig', 'lime', 'pear'], 1]])
    expect(keys(trip, same, [{ key: 'fig', item: fig }], new Set(['fig', 'pear']))).toEqual([['PRODUCE', ['fig', 'lime'], 1]])
  })

  it('keeps the edited row when a new item gets its stored id', () => {
    const trip = { items: [item('stored', { section: 'PRODUCE' })], sectionOrder } as Trip
    const rowId = (id: string) => (id === 'stored' ? 'new-1' : id)
    expect(keys(trip, rowId, [{ key: 'new-1', item: item('new-1') }])).toEqual([['OTHER', ['new-1'], 1]])
  })
})

it('names where an item came from', () => {
  const sources = (fields: Partial<TripItem>) => itemSources(item('a', fields)).map(s => [s.name, s.isRecurring])
  expect(sources({ origin: 'RECIPE', mealNames: ['Chili', 'Stew'] })).toEqual([['Chili', false], ['Stew', false]])
  expect(sources({ origin: 'RECIPE', mealNames: ['Chili', 'Recurring'] })).toEqual([['Chili', false], ['Recurring', true]])
  expect(sources({ origin: 'RECURRING' })).toEqual([['Recurring', true]])
  expect(sources({ origin: 'UNIVERSAL' })).toEqual([['Universal', false]])
})

it('saves a renamed item for the household under its ingredient\'s name', () => {
  expect(householdName(item('Garlic bulb', { sourceKey: 'garlic|count:clove', userEditedName: true }))).toBe('garlic')
  expect(householdName(item('Garlic', { sourceKey: 'garlic|count:clove' }))).toBe('Garlic')
  expect(householdName(item('Candles', { userEditedName: true }))).toBe('Candles')
})

it('finds the neighbor of a row that leaves', () => {
  expect(neighborKey(['a', 'b', 'c'], 'b')).toBe('c')
  expect(neighborKey(['a', 'b'], 'b')).toBe('a')
  expect(neighborKey(['a'], 'a')).toBeNull()
})

describe('findNewStaple', () => {
  const staple = (ingredientName: string, mode: Staple['mode'], isActive = true) =>
    ({ ingredientName, mode, isActive }) as Staple

  it('finds an added, a switched and a revived staple', () => {
    const salt = staple('salt', 'ALWAYS_HAVE')
    expect(findNewStaple([salt], [salt, staple('lime', 'ALWAYS_HAVE')])).toEqual({ name: 'lime', earlier: null })
    expect(findNewStaple([staple('lime', 'CHECK_FIRST')], [staple('lime', 'ALWAYS_HAVE')]))
      .toEqual({ name: 'lime', earlier: 'CHECK_FIRST' })
    expect(findNewStaple([staple('lime', 'ALWAYS_HAVE', false)], [staple('lime', 'ALWAYS_HAVE')]))
      .toEqual({ name: 'lime', earlier: null })
  })

  it('finds nothing when it already was one', () => {
    const salt = staple('salt', 'ALWAYS_HAVE')
    expect(findNewStaple([salt], [salt])).toBeNull()
  })
})
