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

const onFailure = vi.fn()

async function openTrip() {
  const store = createTripStore('t', { onFailure })
  store.open()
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
    expect(onFailure).toHaveBeenLastCalledWith({ ...refused, message: 'Apples: No.' })
  })

  it('changes an item that is still being added', async () => {
    // The server stores it under the id of the change.
    vi.spyOn(tripsApi, 'addItem').mockImplementation(async (_, input, sent) => ({ ok: true, data: item(sent!.id, input.name) }))
    const update = vi.spyOn(tripsApi, 'updateItem')
      .mockImplementation(async (_, id) => ({ ok: true, data: item(id, 'Avocados', { isChecked: true }) }))
    const { store, items } = await openTrip()
    const added = store.addItem({ name: 'Avocados', section: 'PRODUCE' })
    expect(items()).toEqual(['Apples', 'Avocados', 'Bananas'])
    const id = store.getState().data?.items?.find(i => i.name === 'Avocados')?.id ?? ''
    const checked = store.updateItem(id, { isChecked: true })
    expect(await added).toMatchObject({ ok: true, data: { id } })
    expect(items()).toEqual(['Apples', 'Bananas', 'Avocados'])
    await checked
    expect(update).toHaveBeenCalledWith('t', id, { isChecked: true }, expect.objectContaining({ isLate: false }))
    expect(items()).toEqual(['Apples', 'Bananas', 'Avocados'])
  })

  it('keeps item changes without a connection, and holds up other changes until they are sent', async () => {
    const offline = { ok: false, reason: 'network', message: 'Offline' } as const
    const update = vi.spyOn(tripsApi, 'updateItem').mockResolvedValue(offline)
    const finish = vi.spyOn(tripsApi, 'finish').mockResolvedValue({ ok: true, data: trip })
    const { store, items } = await openTrip()
    expect(await store.updateItem('a', { isChecked: true })).toEqual({ ok: true, data: null })
    expect(items()).toEqual(['Bananas', 'Apples'])
    expect(await store.finish()).toEqual(offline)
    expect(finish).not.toHaveBeenCalled()
    // What a poll brings doesn't undo the unsent change.
    expect(store.startSync()?.apply({ ...trip, items: [...trip.items!, item('c', 'Cherries')] })).toBe(true)
    expect(items()).toEqual(['Bananas', 'Cherries', 'Apples'])

    update.mockResolvedValue({ ok: true, data: { ...trip.items![0], isChecked: true } })
    expect((await store.finish()).ok).toBe(true)
    expect(finish).toHaveBeenCalledOnce()
  })

  it('shows the trip kept on the device while the server does not answer', async () => {
    vi.spyOn(tripsApi, 'get').mockResolvedValue({ ok: false, reason: 'network', message: 'Offline' })
    const device = { readTrip: vi.fn(async () => trip), keepTrip: vi.fn(async () => {}) }
    const store = createTripStore('t', { device })
    store.open()
    await vi.waitFor(() => expect(store.getState().data).toEqual(trip))
    expect(device.keepTrip).not.toHaveBeenCalled()
    vi.spyOn(tripsApi, 'get').mockResolvedValue({ ok: true, data: { ...trip, label: 'New' } })
    await store.refresh()
    expect(store.getState().data?.label).toBe('New')
    expect(device.keepTrip).toHaveBeenCalledExactlyOnceWith({ ...trip, label: 'New' })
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

describe('pantry staples and recurring buys', () => {
  const start = {
    ...trip, synonyms: [], staples: [{ name: 'salt', mode: 'ALWAYS_HAVE', canUndo: true }],
    recurringItems: [{ id: 'r', name: 'Milk', ticked: true }],
  } as unknown as Trip
  const shown = (store: Awaited<ReturnType<typeof openTrip>>['store']) => {
    const { staples = [], recurringItems = [] } = store.getState().data ?? {}
    return [staples.map(staple => staple.name), recurringItems.map(buy => buy.name)]
  }

  it('show at once and are undone when saving fails', async () => {
    vi.spyOn(tripsApi, 'get').mockResolvedValue({ ok: true, data: start })
    vi.spyOn(tripsApi, 'setHouseholdItem').mockResolvedValue(refused)
    const { store } = await openTrip()
    const done = store.setHouseholdItem({ name: 'Onions', inPantry: true, isRecurring: true })
    expect(shown(store)).toEqual([['salt', 'onion'], ['Milk', 'Onions']])
    await done
    expect(shown(store)).toEqual([['salt'], ['Milk']])
    const removed = store.setHouseholdItem({ name: 'Salt', inPantry: false })
    expect(shown(store)).toEqual([[], ['Milk']])
    await removed
    expect(shown(store)).toEqual([['salt'], ['Milk']])
  })

  it('keep a new buy ticked when another is ticked before it is stored', async () => {
    vi.spyOn(tripsApi, 'get').mockResolvedValue({ ok: true, data: start })
    const stored = { ...start, recurringItems: [...start.recurringItems, { id: 'stored', name: 'onion', ticked: true }] } as Trip
    vi.spyOn(tripsApi, 'setHouseholdItem').mockResolvedValue({ ok: true, data: stored })
    const update = vi.spyOn(tripsApi, 'update').mockResolvedValue({ ok: true, data: stored })
    const { store } = await openTrip()
    void store.setHouseholdItem({ name: 'onion', isRecurring: true })
    const ids = store.getState().data!.recurringItems.map(buy => buy.id)
    await store.updateTrip({ recurringItemIds: ids })
    expect(update).toHaveBeenCalledWith('t', { recurringItemIds: ['r', 'stored'] })
  })
})

it('takes an extra item off a recipe, but not the recipe\'s own ingredient of that name', () => {
  const line = { id: 'l', ingredients: [{ name: 'Rice' }, { name: 'Lime' }, { name: 'limes' }], extraItems: [{ name: 'Lime' }, { name: 'limes' }] }
  const own = { ...line, ingredients: [{ name: 'Lime' }, ...line.ingredients.slice(1)] }
  const after = (l: object) => withLine({ ...trip, lines: [l] } as unknown as Trip, 'l', { removeExtra: 'lime' }).lines[0]
  expect(after(line)).toMatchObject({ ingredients: [{ name: 'Rice' }], extraItems: [] })
  expect(after(own).ingredients).toHaveLength(1)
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
})
