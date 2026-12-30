import { describe, expect, it } from 'vitest'
import { draftItem } from '../data/trip-changes'
import type { Staple, Trip, TripItem } from '../data/types'
import { checkedByOther, findNewStaple, itemSource, listSections, neighborKey } from './list-view'

const item = (id: string, fields: Partial<TripItem> = {}): TripItem => ({ ...draftItem(id, { name: id }), ...fields })
const sectionOrder: Trip['sectionOrder'] = ['PRODUCE', 'OTHER', 'COSTCO']
const same = (id: string) => id
const keys = (trip: Trip, ...rest: [typeof same, Parameters<typeof listSections>[2]]) =>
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

  it('keeps the edited row when a new item gets its stored id', () => {
    const trip = { items: [item('stored', { section: 'PRODUCE' })], sectionOrder } as Trip
    const rowId = (id: string) => (id === 'stored' ? 'new-1' : id)
    expect(keys(trip, rowId, [{ key: 'new-1', item: item('new-1') }])).toEqual([['OTHER', ['new-1'], 1]])
  })
})

it('names where an item came from', () => {
  expect(itemSource(item('a', { origin: 'RECIPE', mealNames: ['Chili', 'Stew'] }))).toBe('Chili, Stew')
  expect(itemSource(item('a', { origin: 'UNIVERSAL' }))).toBe('Universal')
})

it('names who checked an item off, when it was someone else', () => {
  const trip = { shoppers: [{ id: 'ana', name: 'ana' }, { id: 'ben', name: 'Ben' }] }
  const checked = (checkedByUserId: string | null) => item('a', { isChecked: true, checkedByUserId })
  expect(checkedByOther(trip, checked('ben'), 'ana')).toBe('Ben')
  expect(checkedByOther(trip, checked('ana'), 'ana')).toBeNull()
  // Checked off with a session from before people had records, or not known.
  expect(checkedByOther(trip, checked('default-user'), 'ana')).toBeNull()
  expect(checkedByOther(trip, checked(null), 'ana')).toBeNull()
  expect(checkedByOther(trip, { ...checked('ben'), isChecked: false }, 'ana')).toBeNull()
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
