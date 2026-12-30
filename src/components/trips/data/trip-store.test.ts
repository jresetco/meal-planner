import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasAiFailed } from './ai-notice'
import { tripsApi } from './api'
import { changeItem, draftItem, withLine } from './trip-changes'
import { createTripStore } from './trip-store'
import type { Line, Trip, TripItem } from './types'

const item = (id: string, name: string, fields: Partial<TripItem> = {}): TripItem =>
  ({ ...draftItem(id, { name, section: 'PRODUCE' }), ...fields })

const trip = {
  id: 't', label: 'Week', startDate: null, sectionOrder: ['PRODUCE', 'FROZEN', 'OTHER'],
  items: [item('a', 'Apples', { origin: 'RECIPE' }), item('b', 'Bananas')],
  lines: [{ id: 'l', servings: 4, ingredients: [{ name: 'Rice', included: true }, { name: 'Salt', included: true }] }] as Line[],
  recurringItems: [{ id: 'r', name: 'Milk', ticked: false }],
  looseItems: [{ id: 'x', name: 'Foil', disposition: 'RECURRING' }, { id: 'y', name: 'Tape', disposition: 'RECURRING' }],
} as unknown as Trip

async function openTrip() {
  const store = createTripStore('t')
  await store.refresh()
  const items = () => (store.getState().data?.items ?? []).filter(i => !i.isHidden).map(i => i.name)
  return { store, items }
}

beforeEach(() => {
  vi.spyOn(tripsApi, 'get').mockResolvedValue({ ok: true, data: trip })
})
afterEach(() => vi.restoreAllMocks())

const refused = { ok: false, reason: 'validation', message: 'No' } as const

describe('trip store', () => {
  it('moves a checked item to the bottom of its section and back when that fails', async () => {
    vi.spyOn(tripsApi, 'updateItem').mockResolvedValue(refused)
    const { store, items } = await openTrip()
    const done = store.updateItem('a', { isChecked: true })
    expect(items()).toEqual(['Bananas', 'Apples'])
    await done
    expect(items()).toEqual(['Apples', 'Bananas'])
  })

  it('changes an item that is still being added', async () => {
    vi.spyOn(tripsApi, 'addItem').mockResolvedValue({ ok: true, data: item('stored', 'Avocados') })
    const update = vi.spyOn(tripsApi, 'updateItem')
      .mockResolvedValue({ ok: true, data: item('stored', 'Avocados', { isChecked: true }) })
    const { store, items } = await openTrip()
    const added = store.addItem({ name: 'Avocados', section: 'PRODUCE' })
    expect(items()).toEqual(['Apples', 'Avocados', 'Bananas'])
    const draftId = store.getState().data?.items?.find(i => i.name === 'Avocados')?.id ?? ''
    const checked = store.updateItem(draftId, { isChecked: true })
    expect(store.rowId(draftId)).toBe(draftId)
    await added
    expect(store.rowId('stored')).toBe(draftId)
    expect(items()).toEqual(['Apples', 'Bananas', 'Avocados'])
    await checked
    expect(update).toHaveBeenCalledWith('t', 'stored', { isChecked: true })
    expect(items()).toEqual(['Apples', 'Bananas', 'Avocados'])
  })

  it('deletes an item added by hand and hides any other', async () => {
    vi.spyOn(tripsApi, 'removeItem').mockResolvedValue({ ok: true, data: { deleted: true } })
    const { store } = await openTrip()
    await store.removeItem('b')
    await store.removeItem('a')
    expect(store.getState().data?.items).toMatchObject([{ id: 'a', isHidden: true }])
  })

  it('shows line and trip changes at once', async () => {
    vi.spyOn(tripsApi, 'updateLine').mockResolvedValue(refused)
    vi.spyOn(tripsApi, 'update').mockResolvedValue(refused)
    const { store } = await openTrip()
    const first = store.updateLine('l', { servings: 6, excludedIngredients: ['Salt'] })
    const second = store.updateTrip({
      recurringItemIds: ['r'], looseItems: [{ id: 'x', remove: true }, { id: 'y', disposition: 'TRIP_ONLY' }],
    })
    expect(store.getState().data).toMatchObject({
      label: 'Week',
      lines: [{ servings: 6, ingredients: [{ included: true }, { included: false }] }],
      recurringItems: [{ ticked: true }],
      looseItems: [{ id: 'y', disposition: 'TRIP_ONLY' }],
    })
    await Promise.all([first, second])
    expect(store.getState().data).toEqual(trip)
  })
})

it('shows every ingredient of an excluded name as left off, as the server will', () => {
  const butter = { ...trip, lines: [{ id: 'l', ingredients: [{ name: 'Butter' }, { name: 'butter (melted)' }, { name: 'Rice' }] }] }
  const changed = withLine(butter as unknown as Trip, 'l', { excludedIngredients: ['butter'] })
  expect(changed.lines[0].ingredients.map(item => item.included)).toEqual([false, false, true])
})

it('remembers which trips the AI helper failed on', async () => {
  const answer = (id: string, aiFailed?: true) =>
    vi.stubGlobal('fetch', async () => Response.json({ id, ...(aiFailed && { aiFailed }) }))
  answer('fine')
  await tripsApi.create({ text: 'a' })
  answer('failed', true)
  await tripsApi.create({ text: 'a' })
  expect([hasAiFailed('fine'), hasAiFailed('failed')]).toEqual([false, true])
  vi.unstubAllGlobals()
})

describe('changeItem', () => {
  const raised = item('a', 'Rice', { quantity: 1, unit: 'cup', derivedQuantity: 3, derivedUnit: 'cup', needsMore: true })

  it('follows the raised need once it is answered', () => {
    expect(changeItem(raised, { isChecked: true })).toMatchObject({ quantity: 3, needsMore: false, isChecked: true })
  })

  it('keeps an amount the user chose', () => {
    expect(changeItem({ ...raised, userEditedQuantity: true }, { isChecked: true })).toMatchObject({ quantity: 1, needsMore: false })
    expect(changeItem(raised, { quantity: 2 })).toMatchObject({ quantity: 2, unit: 'cup', needsMore: false })
  })

  it('leaves the need open for other changes', () => {
    expect(changeItem(raised, { section: 'FROZEN' })).toMatchObject({ section: 'FROZEN', needsMore: true })
  })

  it('forgets who checked an item off only when that changes', () => {
    const checked = item('a', 'Rice', { isChecked: true, checkedByUserId: 'ben' })
    expect(changeItem(checked, { isChecked: false })).toMatchObject({ isChecked: false, checkedByUserId: null })
    expect(changeItem(checked, { isChecked: true, name: 'Brown rice' })).toMatchObject({ checkedByUserId: 'ben' })
  })
})
