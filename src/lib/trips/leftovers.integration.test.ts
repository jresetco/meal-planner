// Finishing a trip with a choice for each unbought item, against real Postgres.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { connect } from '../../../e2e/support/database'
import { seedHousehold } from '../../../e2e/support/seed'
import { createFinishAttempt } from '@/components/trips/data/finish-attempt'
import { newId } from '@/components/trips/data/offline/changes'
import { findLeftovers, type LeftoverAnswer, type LeftoverChoice } from './leftovers'
import * as service from './service'
import type { Result, TripDetail } from './service'

const USER = 'shopper-1'
const PARTNER = 'shopper-2'
const db = connect(process.env.DATABASE_URL)
let home: string
let count = 0
beforeEach(async () => {
  home = `left-${process.pid}-${++count}`
  await seedHousehold(db, home)
})
afterAll(() => db.$disconnect())

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Expected success, got ${result.reason}: ${result.message}`)
  return result.data
}

/** A trip without the recurring buys, to keep the list short. */
async function review(text: string): Promise<TripDetail> {
  const trip = must(await service.createReviewTrip(home, { text }))
  return must(await service.updateTrip(home, trip.id, { recurringItemIds: [] }))
}
const build = async (text: string, input: service.BuildInput = {}) =>
  must(await service.buildTrip(home, (await review(text)).id, input))
const reload = async (trip: TripDetail) => must(await service.getTrip(home, trip.id))
const names = (trip: TripDetail) => (trip.items ?? []).map(item => item.name)
function find(trip: TripDetail, name: string) {
  const item = trip.items?.find(row => row.name === name)
  if (!item) throw new Error(`No "${name}" in ${names(trip).join(', ')}`)
  return item
}
const add = async (trip: TripDetail, name: string, fields: Partial<service.NewItemInput> = {}) =>
  must(await service.addItem(home, trip.id, { name, ...fields }))
const check = async (trip: TripDetail, name: string, isChecked = true, user = USER) =>
  must(await service.updateItem(home, trip.id, find(trip, name).id, { isChecked }, user))
const universalNames = async () => (await service.listUniversalItems(home)).map(item => item.name).sort()

/** What the dialog sends: what it suggests, except for the items named here. */
function answers(trip: TripDetail, chosen: Record<string, LeftoverChoice> = {}): LeftoverAnswer[] {
  const leftovers = findLeftovers(trip.items ?? [])
  for (const name of Object.keys(chosen)) {
    if (!leftovers.some(({ item }) => item.name === name)) throw new Error(`"${name}" isn't left`)
  }
  return leftovers.map(({ item, preset }) => ({
    itemId: item.id, choice: chosen[item.name] ?? preset, name: item.name, quantity: item.quantity, unit: item.unit,
  }))
}
const finish = (trip: TripDetail, leftovers: LeftoverAnswer[], userId = USER) =>
  service.finishTrip(home, trip.id, { leftovers, userId })

/** Everything a finish can change. */
const saved = async () => ({
  universal: await db.universalItem.findMany({ where: { householdId: home }, orderBy: { id: 'asc' } }),
  staples: await db.pantryStaple.findMany({ where: { householdId: home }, orderBy: { id: 'asc' } }),
  buys: await db.recurringGroceryItem.findMany({ where: { householdId: home }, orderBy: { id: 'asc' } }),
  trips: await db.shoppingTrip.findMany({ where: { householdId: home }, orderBy: { id: 'asc' } }),
  items: await db.groceryItem.findMany({ where: { groceryList: { trip: { householdId: home } } }, orderBy: { id: 'asc' } }),
})

describe('finishing with choices', () => {
  it('saves each choice, and the finished trip still shows its list', async () => {
    let trip = await build('Baked Ziti')
    await add(trip, 'Birthday candles', { quantity: 2 })
    await add(trip, 'Oat milk', { quantity: 1, unit: 'carton' })
    await add(trip, 'Sponges')
    await add(trip, 'Napkins')
    trip = await reload(trip)

    const finished = must(await finish(trip, answers(trip, {
      ricotta: 'BOUGHT', Sponges: 'LEAVE_OFF', 'Oat milk': 'RECURRING', Napkins: 'STAPLE',
    })))
    expect(finished.status).toBe('FINISHED')
    expect(find(finished, 'ricotta')).toMatchObject({ isChecked: true, checkedByUserId: USER })
    expect(find(finished, 'Sponges').isChecked).toBe(false)
    expect(names(finished).sort()).toEqual(names(trip).sort())

    expect(await service.listUniversalItems(home)).toMatchObject([{ name: 'Birthday candles', quantity: 2, boughtAt: null }])
    expect(await db.recurringGroceryItem.findFirst({ where: { householdId: home, name: 'Oat milk' } }))
      .toMatchObject({ isActive: true, quantity: 1, unit: 'carton' })
    expect(await db.pantryStaple.findFirst({ where: { householdId: home, ingredientName: 'napkin' } }))
      .toMatchObject({ isActive: true, mode: 'ALWAYS_HAVE' })
  })

  it('a recipe\'s item goes on the universal list with the amount the list showed', async () => {
    const trip = await build('Baked Ziti')
    const leftovers = answers(trip, { ricotta: 'UNIVERSAL' }).map(answer =>
      answer.name === 'ricotta' ? { ...answer, shown: { quantity: 1, unit: 'tubs' } } : answer)
    must(await finish(trip, leftovers))
    const [item] = await service.listUniversalItems(home)
    expect(item).toMatchObject({ name: 'ricotta', quantity: 1, section: find(trip, 'ricotta').section })
    expect(names(await build('Miso Glazed Cod'))).toContain('ricotta')
  })

  it('a recurring buy made of a recipe\'s item has no amount of its own', async () => {
    const trip = await build('Baked Ziti')
    must(await finish(trip, answers(trip, { ricotta: 'RECURRING' })))
    expect(await db.recurringGroceryItem.findFirst({ where: { householdId: home, name: 'ricotta' } }))
      .toMatchObject({ isActive: true, quantity: null, unit: null })
  })

  it('doesn\'t add twice what is on the universal list already', async () => {
    let trip = await build('Baked Ziti')
    await add(trip, 'Candles')
    // Added on the settings page, and hidden for this trip.
    must(await service.createUniversalItem(home, { name: 'candle', quantity: 6 }))
    trip = await reload(trip)
    const twin = trip.items?.find(item => item.universalItemId)
    if (twin) must(await service.updateItem(home, trip.id, twin.id, { isHidden: true }, USER))
    trip = await reload(trip)
    must(await finish(trip, answers(trip)))
    expect(await service.listUniversalItems(home)).toMatchObject([{ name: 'candle', quantity: 6 }])
  })

  it('adds an item although one of the same name on the universal list was just bought', async () => {
    must(await service.createUniversalItem(home, { name: 'Candles' }))
    let trip = await build('Baked Ziti')
    const old = find(trip, 'Candles')
    await add(trip, 'Candles', { quantity: 4 })
    trip = await reload(trip)
    const typed = trip.items!.find(item => item.name === 'Candles' && item.id !== old.id)!
    // Whichever comes first.
    const leftovers = answers(trip).map(answer => ({
      ...answer, choice: answer.itemId === old.id ? 'BOUGHT' as const : answer.itemId === typed.id ? 'UNIVERSAL' as const : answer.choice,
    }))
    must(await finish(trip, leftovers))
    expect(await service.listUniversalItems(home)).toMatchObject([{ name: 'Candles', quantity: 4, boughtAt: null }])
  })

  it('a universal item is kept, or bought with its date', async () => {
    for (const name of ['AA batteries', 'Light bulbs']) must(await service.createUniversalItem(home, { name }))
    const trip = await build('Baked Ziti')
    expect(findLeftovers(trip.items ?? []).filter(({ item }) => item.universalItemId).map(({ preset }) => preset)).toEqual(['KEEP', 'KEEP'])
    must(await finish(trip, answers(trip, { 'AA batteries': 'BOUGHT' })))
    expect(await universalNames()).toEqual(['Light bulbs'])
    expect(await db.universalItem.findFirst({ where: { householdId: home, name: 'AA batteries' } }))
      .toMatchObject({ boughtAt: expect.any(Date), boughtOnTripId: trip.id })
  })

  it('a "Check you have" item counts as left, and buying it answers the question', async () => {
    const trip = await build('White Chicken Chili')
    const paprika = findLeftovers(trip.items ?? []).find(({ item }) => item.name === 'smoked paprika')
    expect(paprika).toMatchObject({ isStockCheck: true, preset: 'LEAVE_OFF' })
    const finished = must(await finish(trip, answers(trip, { 'smoked paprika': 'BOUGHT' })))
    expect(find(finished, 'smoked paprika')).toMatchObject({ isChecked: true, stockCheck: 'NEED', checkedByUserId: USER })
  })

  it('a finish without choices is still taken, and leaves everything off', async () => {
    const trip = await build('Baked Ziti')
    await add(trip, 'Candles')
    expect(must(await service.finishTrip(home, trip.id)).status).toBe('FINISHED')
    expect(await universalNames()).toEqual([])
  })
})

describe('rows merged by hand', () => {
  const merge = async (trip: TripDetail, from: string, into: string) =>
    must(await service.mergeItems(home, trip.id, { itemId: find(trip, from).id, intoItemId: find(trip, into).id, isAlways: false }))

  it('are one leftover, bought together', async () => {
    let trip = await build('Baked Ziti')
    await add(trip, 'Ricotta salata')
    trip = await merge(await reload(trip), 'Ricotta salata', 'ricotta')
    const finished = must(await finish(trip, answers(trip, { ricotta: 'BOUGHT' })))
    for (const name of ['ricotta', 'Ricotta salata']) {
      expect(find(finished, name)).toMatchObject({ isChecked: true, checkedByUserId: USER })
    }
  })

  it('with a universal item inside stay on the universal list once, or are bought there too', async () => {
    must(await service.createUniversalItem(home, { name: 'Fancy ricotta' }))
    let trip = await build('Baked Ziti')
    trip = await merge(trip, 'Fancy ricotta', 'ricotta')
    const row = findLeftovers(trip.items ?? []).find(({ merged }) => merged.length > 0)
    expect(row).toMatchObject({ preset: 'KEEP', choices: ['KEEP', 'BOUGHT'] })
    expect(await finish(trip, answers(trip, { [row!.item.name]: 'UNIVERSAL' }))).toMatchObject({ reason: 'leftovers_changed' })

    must(await finish(trip, answers(trip)))
    expect(await universalNames()).toEqual(['Fancy ricotta'])
    trip = must(await service.reopenTrip(home, trip.id))
    must(await finish(trip, answers(trip, { [row!.item.name]: 'BOUGHT' })))
    expect(await universalNames()).toEqual([])
  })
})

describe('when the other shopper was faster', () => {
  it.each<[string, (trip: TripDetail) => Promise<unknown>]>([
    ['bought one', trip => check(trip, 'ricotta', true, PARTNER)],
    ['added one', trip => add(trip, 'Candles')],
    ['changed an amount', trip => service.updateItem(home, trip.id, find(trip, 'ricotta').id, { quantity: 9 }, PARTNER)],
    ['added to the universal list', () => service.createUniversalItem(home, { name: 'Light bulbs' })],
  ])('refuses the choices when they %s, and saves nothing', async (_, change) => {
    const trip = await build('Baked Ziti')
    const seen = answers(trip, { mozzarella: 'STAPLE', ricotta: 'UNIVERSAL' })
    await change(trip)
    const before = await saved()
    expect(await finish(trip, seen)).toMatchObject({ reason: 'leftovers_changed', message: expect.stringContaining('have changed') })
    expect(await saved()).toEqual(before)

    const now = await reload(trip)
    expect(must(await finish(now, answers(now))).status).toBe('FINISHED')
  })

  it.each([1, 2, 3])('two finishes at once save the choices of one shopper (%i)', async () => {
    let trip = await build('Baked Ziti')
    await add(trip, 'Candles')
    trip = await reload(trip)
    const results = await Promise.all([
      finish(trip, answers(trip, { Candles: 'UNIVERSAL' }), USER),
      finish(trip, answers(trip, { Candles: 'RECURRING' }), PARTNER),
    ])
    expect(results.filter(result => result.ok)).toHaveLength(1)
    expect(results.find(result => !result.ok)).toMatchObject({
      reason: 'wrong_status', message: expect.stringContaining('were not saved'),
    })
    const buys = await db.recurringGroceryItem.count({ where: { householdId: home, name: 'Candles' } })
    expect((await universalNames()).length + buys).toBe(1)
  })

  it.each([1, 2, 3])('a check-off and a finish at once don\'t mix (%i)', async () => {
    const trip = await build('Baked Ziti')
    const [checked, finished] = await Promise.all([
      service.updateItem(home, trip.id, find(trip, 'ricotta').id, { isChecked: true }, PARTNER),
      finish(trip, answers(trip, { ricotta: 'UNIVERSAL' })),
    ])
    expect(checked.ok).not.toBe(finished.ok)
    expect(await universalNames()).toEqual(finished.ok ? ['ricotta'] : [])
  })
})

describe('when the answer got lost', () => {
  const finishAs = (trip: TripDetail, finishId: string, chosen: Record<string, LeftoverChoice>) =>
    service.finishTrip(home, trip.id, { leftovers: answers(trip, chosen), userId: USER, finishId })

  it('the same finish again succeeds and saves nothing twice, and another one is refused', async () => {
    const trip = await build('Baked Ziti')
    expect(must(await finishAs(trip, 'mine', { ricotta: 'UNIVERSAL' }))).toMatchObject({ status: 'FINISHED', finishId: 'mine' })
    const before = await saved()
    expect(must(await finishAs(trip, 'mine', { ricotta: 'UNIVERSAL' }))).toMatchObject({ status: 'FINISHED', finishId: 'mine' })
    for (const other of [finishAs(trip, 'other', { ricotta: 'BOUGHT' }), finish(trip, answers(trip))]) {
      expect(await other).toMatchObject({ reason: 'wrong_status', message: expect.stringContaining('were not saved') })
    }
    expect(await saved()).toEqual(before)
  })

  it.each([1, 2, 3])('the same finish twice at once saves it once (%i)', async () => {
    const trip = await build('Baked Ziti')
    const results = await Promise.all([1, 2].map(() => finishAs(trip, 'mine', { ricotta: 'UNIVERSAL' })))
    expect(results.map(result => result.ok)).toEqual([true, true])
    expect(await universalNames()).toEqual(['ricotta'])
  })

  it.each([1, 2, 3])('two finishes of one phone at once, with other choices: only the one that was saved succeeds (%i)', async () => {
    const trip = await build('Baked Ziti')
    const attempt = createFinishAttempt({ create: newId })
    const sent = (['UNIVERSAL', 'RECURRING'] as const).map(choice => {
      const leftovers = answers(trip, { ricotta: choice })
      return { choice, finishId: attempt.idFor(leftovers), leftovers }
    })
    const results = await Promise.all(sent.map(({ leftovers, finishId }) =>
      service.finishTrip(home, trip.id, { leftovers, userId: USER, finishId })))
    expect(results.filter(result => result.ok)).toHaveLength(1)
    const first = sent[results.findIndex(result => result.ok)]
    expect((await reload(trip)).finishId).toBe(first.finishId)
    expect(await universalNames()).toEqual(first.choice === 'UNIVERSAL' ? ['ricotta'] : [])
    expect(results.find(result => !result.ok)).toMatchObject({ reason: 'wrong_status' })
  })

  it('a reopened trip can be finished anew', async () => {
    const trip = await build('Baked Ziti')
    must(await finishAs(trip, 'mine', {}))
    must(await service.reopenTrip(home, trip.id))
    expect((await reload(trip)).finishId).toBeNull()
    expect(must(await finishAs(trip, 'other', { ricotta: 'UNIVERSAL' })).finishId).toBe('other')
    expect(await universalNames()).toEqual(['ricotta'])
  })
})

describe('reopening', () => {
  it('takes back what finishing added to the universal list', async () => {
    let trip = await build('Baked Ziti')
    await add(trip, 'Candles')
    trip = await reload(trip)
    must(await finish(trip, answers(trip, { ricotta: 'UNIVERSAL' })))
    expect(await universalNames()).toEqual(['Candles', 'ricotta'])

    const reopened = must(await service.reopenTrip(home, trip.id))
    expect(await universalNames()).toEqual([])
    expect(names(reopened).sort()).toEqual(names(trip).sort())
    expect(await db.shoppingTrip.findUnique({ where: { id: trip.id } })).toMatchObject({ finishAdded: null })
    must(await finish(reopened, answers(reopened)))
    expect(await universalNames()).toEqual(['Candles'])
  })

  it('leaves what was bought or changed since, and the other choices', async () => {
    let trip = await build('Baked Ziti')
    for (const name of ['Candles', 'Sponges', 'Napkins']) await add(trip, name)
    trip = await reload(trip)
    must(await finish(trip, answers(trip, { Napkins: 'STAPLE', ricotta: 'BOUGHT' })))
    const listed = await service.listUniversalItems(home)
    const idOf = (name: string) => listed.find(item => item.name === name)!.id
    must(await service.updateUniversalItem(home, idOf('Candles'), { quantity: 3 }))

    const next = await build('Miso Glazed Cod')
    await check(next, 'Sponges')
    must(await service.finishTrip(home, next.id))
    const reopened = must(await service.reopenTrip(home, trip.id))
    expect(await universalNames()).toEqual(['Candles'])
    expect(await db.universalItem.findUnique({ where: { id: idOf('Sponges') } })).toMatchObject({ boughtOnTripId: next.id })
    expect(find(reopened, 'ricotta').isChecked).toBe(true)
    expect(await db.pantryStaple.count({ where: { householdId: home, ingredientName: 'napkin' } })).toBe(1)
  })
})

describe('a new trip that finishes the active one', () => {
  async function shopping() {
    const active = await build('Baked Ziti')
    for (const name of ['Candles', 'Oat milk', 'sour cream']) await add(active, name)
    return { active: await reload(active), next: await review('White Chicken Chili') }
  }
  const start = (next: TripDetail, active: TripDetail, chosen: Record<string, LeftoverChoice> = {}) =>
    service.buildTrip(home, next.id, { finishActive: { tripId: active.id, leftovers: answers(active, chosen), userId: USER } })

  it('has the universal items and recurring buys, and leaves off the new pantry staples', async () => {
    const { active, next } = await shopping()
    const trip = must(await start(next, active, { 'Oat milk': 'RECURRING', 'sour cream': 'STAPLE' }))
    expect(trip.status).toBe('ACTIVE')
    expect(find(trip, 'Candles')).toMatchObject({ origin: 'UNIVERSAL', universalItemId: expect.any(String) })
    expect(find(trip, 'Oat milk')).toMatchObject({ origin: 'RECURRING' })
    expect(find(trip, 'sour cream').isStaple).toBe(true)
    expect(await reload(active)).toMatchObject({ status: 'FINISHED' })
  })

  it('a pasted item of the same food isn\'t on the list twice', async () => {
    const { active } = await shopping()
    const next = await review('White Chicken Chili\nMisc Items\n\toat milk')
    const trip = must(await start(next, active, { 'Oat milk': 'RECURRING' }))
    expect(names(trip).filter(name => /oat milk/i.test(name))).toHaveLength(1)
  })

  it('refuses choices for items that changed, or for another trip, and changes nothing', async () => {
    const { active, next } = await shopping()
    await check(active, 'Candles', true, PARTNER)
    let before = await saved()
    expect(await start(next, active)).toMatchObject({ reason: 'leftovers_changed' })
    expect(await saved()).toEqual(before)

    must(await service.finishTrip(home, active.id))
    before = await saved()
    expect(await start(next, active)).toMatchObject({ reason: 'wrong_status', message: expect.stringContaining('were not saved') })
    expect(await saved()).toEqual(before)

    // The partner has started another trip meanwhile.
    const other = await db.shoppingTrip.create({ data: { householdId: home, status: 'ACTIVE' } })
    expect(await start(next, active)).toMatchObject({ reason: 'needs_confirmation', activeTrip: { id: other.id } })
  })

  it('succeeds again after a lost answer, and says so when the list was built by someone else', async () => {
    const { active, next } = await shopping()
    const leftovers = answers(active, { 'Oat milk': 'RECURRING' })
    const startAs = (finishId?: string) =>
      service.buildTrip(home, next.id, { finishActive: { tripId: active.id, leftovers, userId: USER, finishId } })
    must(await startAs('mine'))
    const before = await saved()
    expect(must(await startAs('mine'))).toMatchObject({ id: next.id, status: 'ACTIVE' })
    for (const finishId of ['other', undefined]) {
      expect(await startAs(finishId)).toMatchObject({
        reason: 'wrong_status', message: 'The list was built on another device, so your choices for the items left were not saved.',
      })
    }
    expect(await service.buildTrip(home, next.id)).toMatchObject({ reason: 'wrong_status', message: 'The list is built already.' })
    expect(await saved()).toEqual(before)
    expect(await reload(active)).toMatchObject({ status: 'FINISHED', finishId: 'mine' })
  })

  it.each([1, 2, 3])('the same request twice at once builds one list (%i)', async () => {
    const { active, next } = await shopping()
    const input = { finishActive: { tripId: active.id, leftovers: answers(active), userId: USER, finishId: 'mine' } }
    const results = await Promise.all([service.buildTrip(home, next.id, input), service.buildTrip(home, next.id, input)])
    expect(results.map(result => result.ok)).toEqual([true, true])
    expect(await db.shoppingTrip.count({ where: { householdId: home, status: 'ACTIVE' } })).toBe(1)
  })

  it.each([1, 2, 3])('two requests of one phone at once, with other choices: only the one that was saved succeeds (%i)', async () => {
    const { active, next } = await shopping()
    const attempt = createFinishAttempt({ create: newId })
    const results = await Promise.all((['UNIVERSAL', 'RECURRING'] as const).map(choice => {
      const leftovers = answers(active, { 'Oat milk': choice })
      return service.buildTrip(home, next.id, {
        finishActive: { tripId: active.id, leftovers, userId: USER, finishId: attempt.idFor(leftovers) },
      })
    }))
    expect(results.filter(result => result.ok)).toHaveLength(1)
    expect(find(await reload(next), 'Oat milk').origin).toBe(results[0].ok ? 'UNIVERSAL' : 'RECURRING')
    expect(results.find(result => !result.ok)).toMatchObject({ reason: 'wrong_status' })
  })

  it('takes a confirmation without choices as before', async () => {
    const { active, next } = await shopping()
    const trip = must(await service.buildTrip(home, next.id, { confirmFinishActive: true }))
    expect(names(trip)).not.toContain('Candles')
    expect(await reload(active)).toMatchObject({ status: 'FINISHED' })
  })
})
