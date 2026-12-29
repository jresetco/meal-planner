import { describe, expect, it } from 'vitest'
import { draftItem } from './data/trip-changes'
import type { Trip, TripItem } from './data/types'
import { excludedItems, formatTripDates, listItems, sectionLabel, slug, stockItems, tripName, tripProgress } from './trip-view'

const item = (id: string, fields: Partial<TripItem> = {}): TripItem => ({ ...draftItem(id, { name: id }), ...fields })
const ids = (items: TripItem[]) => items.map(i => i.id)

describe('list rows', () => {
  const trip = {
    items: [
      item('plain'), item('done', { isChecked: true }), item('hidden', { isHidden: true }),
      item('staple', { isStaple: true }), item('hidden-staple', { isStaple: true, isHidden: true }),
      item('ask', { stockCheck: 'PENDING' }), item('have', { stockCheck: 'HAVE' }), item('need', { stockCheck: 'NEED' }),
      item('have-less', { stockCheck: 'HAVE', needsMore: true }), item('dropped', { noLongerNeeded: true }),
      item('dropped-bought', { noLongerNeeded: true, isChecked: true }),
    ],
  } as Trip

  it('sorts each row into one place', () => {
    expect(ids(listItems(trip))).toEqual(['plain', 'done', 'need', 'dropped-bought'])
    expect(ids(stockItems(trip))).toEqual(['ask', 'have-less'])
    expect(ids(excludedItems(trip))).toEqual(['staple'])
    expect(tripProgress(trip)).toMatchObject({ done: 2, total: 4 })
  })

  it('handles a trip without a list', () => {
    expect(tripProgress({ items: null } as Trip)).toEqual({ done: 0, total: 0, percent: 0 })
  })
})

describe('texts', () => {
  const startDate = '2026-12-21T00:00:00.000Z'
  const endDate = '2026-12-27T00:00:00.000Z'

  it('shows dates as they were entered, in any time zone', () => {
    expect(formatTripDates({ startDate, endDate })).toBe('Dec 21 to Dec 27')
    expect(formatTripDates({ startDate, endDate: null })).toBe('From Dec 21')
    expect(formatTripDates({ startDate: null, endDate })).toBe('Until Dec 27')
    expect(formatTripDates({ startDate: null, endDate: null })).toBe('No dates set')
  })

  it('names a trip without a label by its dates', () => {
    const createdAt = '2026-12-20T18:00:00.000Z'
    expect(tripName({ label: 'Holidays', startDate, createdAt })).toBe('Holidays')
    expect(tripName({ label: null, startDate, createdAt })).toBe('Week of Dec 21')
    expect(tripName({ label: null, startDate: null, createdAt })).toBe('Trip from Dec 20')
  })

  it('makes slugs and section names', () => {
    expect(slug('Black pepper (ground)')).toBe('black-pepper-ground')
    expect(sectionLabel('COSTCO')).toBe('Costco')
  })
})
