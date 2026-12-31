// The trip service against real Postgres: whole flows, and what the in-memory
// database of service.test.ts can't show (locks, constraints, JSON and timestamps).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { connect } from '../../../e2e/support/database'
import { seedHousehold, seedId } from '../../../e2e/support/seed'
import { REAL_LIST } from './fixture'
import { createAiHelpers } from './http'
import * as service from './service'
import type { AiHelpers, Result, TripDetail } from './service'

const USER = 'shopper-1'
const db = connect(process.env.DATABASE_URL)
// New helpers for every call: those of one request run out of time.
const ai: AiHelpers = {
  classify: line => createAiHelpers().classify!(line),
  aiNormalize: lines => createAiHelpers().aiNormalize!(lines),
  aiStructure: lines => createAiHelpers().aiStructure!(lines),
}

/** Every test has a seeded household of its own, so nothing needs to be deleted. */
let home: string
let count = 0
beforeEach(async () => {
  home = `${process.pid}-${++count}`
  await seedHousehold(db, home)
})
afterAll(() => db.$disconnect())

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Expected success, got ${result.reason}: ${result.message}`)
  return result.data
}

const recipe = (id: string) => seedId(id, home)
const paste = async (text: string, helpers: AiHelpers = {}) => must(await service.createReviewTrip(home, { text }, helpers))
const activeTrip = async (text: string, input: service.BuildInput = {}) =>
  must(await service.buildTrip(home, (await paste(text)).id, input))
const reload = async (trip: TripDetail) => must(await service.getTrip(home, trip.id))
const tripCount = (status: 'REVIEW' | 'ACTIVE' | 'FINISHED', householdId = home) =>
  db.shoppingTrip.count({ where: { householdId, status } })

const names = (trip: TripDetail) => (trip.items ?? []).map(item => item.name)

function itemNamed(trip: TripDetail, name: string) {
  const item = trip.items?.find(i => i.name === name)
  if (!item) throw new Error(`No item "${name}" in ${names(trip).join(', ')}`)
  return item
}

function lineFor(trip: TripDetail, start: string) {
  const line = trip.lines.find(l => l.sourceLine.startsWith(start))
  if (!line) throw new Error(`No line starting with "${start}"`)
  return line
}

const updateItem = async (trip: TripDetail, name: string, input: service.ItemInput) =>
  must(await service.updateItem(home, trip.id, itemNamed(trip, name).id, input, USER))
const updateLine = async (trip: TripDetail, start: string, input: service.LineInput) =>
  must(await service.updateLine(home, trip.id, lineFor(trip, start).id, input))

describe.each([
  { mode: 'with the AI stub', helpers: ai },
  { mode: 'without AI', helpers: {} },
])('the real pasted list, $mode', ({ helpers }) => {
  const hasAi = helpers === ai

  it('goes from paste to a built list', async () => {
    const review = await paste(REAL_LIST, helpers)
    expect(review.lines.map(line => [line.sourceLine, line.kind, line.status])).toEqual([
      ['Tofu Stir Fry', 'SIMPLE_MEAL', 'MATCHED'],
      ['White Chicken Chili', 'RECIPE', 'MATCHED'],
      ['Burgers + fries', 'SIMPLE_MEAL', 'MATCHED'],
      ['Sushi Crispy Rice (Salmon) - Paprika', 'RECIPE', 'MATCHED'],
      ['Salads', ...(hasAi ? ['SIMPLE_MEAL', 'MATCHED'] : ['UNRESOLVED', 'UNMATCHED'])],
      ['Chicken Gyros', 'SIMPLE_MEAL', 'MATCHED'],
      ['1-pan dumpling bake (Youtube)', 'SIMPLE_MEAL', 'MATCHED'],
      ['Soba Noodles (Paprika?)', 'RECIPE', 'NEEDS_PICK'],
    ])
    expect(lineFor(review, 'Soba').candidates.map(c => c.id).sort()).toEqual([recipe('peanut-soba'), recipe('sesame-soba')])
    expect(review.looseItems).toHaveLength(10)
    expect(review.recurringItems.map(buy => [buy.name, buy.ticked])).toEqual([
      ['Coffee', true], ['Eggs', true], ['Milk', true], ['Paper towels', false],
    ])

    const open = review.lines.filter(line => !line.isReady)
    expect(open.map(line => line.sourceLine)).toEqual(hasAi ? ['Soba Noodles (Paprika?)'] : ['Salads', 'Soba Noodles (Paprika?)'])
    expect(await service.buildTrip(home, review.id, {}, helpers)).toMatchObject({
      reason: 'not_buildable', lineIds: open.map(line => line.id),
    })

    await updateLine(review, 'Soba', { recipeId: recipe('sesame-soba') })
    if (!hasAi) await updateLine(review, 'Salads', { simpleMeal: { ingredients: [{ name: 'salad mix' }] } })
    const trip = must(await service.buildTrip(home, review.id, {}, helpers))

    expect(trip.status).toBe('ACTIVE')
    const shown = (name: string) => {
      const { quantity, unit, section, origin, mealNames, isStaple, stockCheck } = itemNamed(trip, name)
      return { quantity, unit, section, origin, mealNames, isStaple, stockCheck }
    }
    const plain = { isStaple: false, stockCheck: 'NONE' }
    const [sushi, soba] = ['Sushi Crispy Rice (Salmon)', 'Cold Sesame Soba Noodles']
    // Amounts of two recipes are added up.
    expect(shown('soy sauce')).toEqual({
      ...plain, quantity: 5, unit: 'tbsp', section: 'ASIAN_MEXICAN', origin: 'RECIPE', mealNames: [sushi, soba],
    })
    expect(shown('Eggs')).toEqual({
      ...plain, quantity: 12, unit: null, section: 'EGGS_DAIRY', origin: 'RECURRING', mealNames: ['Recurring'],
    })
    expect(shown('Frozen Veggies')).toMatchObject({ section: 'COSTCO', origin: 'RECURRING' })
    expect(shown('Red Onion')).toMatchObject({ mealNames: ['Burgers + fries'] })
    expect(shown('olive oil')).toMatchObject({ isStaple: true })
    expect(shown('smoked paprika')).toMatchObject({ isStaple: false, stockCheck: 'PENDING' })
    expect(itemNamed(trip, 'cilantro').isOptional).toBe(true)
    expect(names(trip)).not.toContain('Paper towels')
    expect(names(trip)).toContain(hasAi ? 'Pickled onions' : 'Pickeld onions')
    expect(new Set(names(trip)).size).toBe(trip.items!.length)

    // What the build saved for next time.
    const meals = (await service.listSimpleMeals(home)).map(meal => meal.name)
    expect(meals).toEqual(['1-pan dumpling bake', 'Burgers + fries', 'Chicken Gyros', 'Salads', 'Tofu Stir Fry'])
    expect(await db.recurringGroceryItem.count({ where: { householdId: home } })).toBe(4 + 9)
    // The parser's reading of raw lines is not cached.
    expect(await db.recipeIngredientCache.count({ where: { recipe: { householdId: home } } })).toBe(hasAi ? 3 : 0)
  })
})

describe('rebuild', () => {
  it('keeps check-offs, edits, answers and hides', async () => {
    const trip = await activeTrip('White Chicken Chili\nCold Sesame Soba Noodles\nSushi Crispy Rice (Salmon)')
    await updateItem(trip, 'soba noodles', { isChecked: true })
    await updateItem(trip, 'garlic', { name: 'Garlic bulb', quantity: 1, unit: null })
    await updateItem(trip, 'sriracha', { section: 'ASIAN_STORE' })
    await updateItem(trip, 'smoked paprika', { stockCheck: 'NEED' })
    await updateItem(trip, 'Coffee', { isHidden: true })
    const added = must(await service.addItem(home, trip.id, { name: 'Birthday candles' }))

    const before = await reload(trip)
    const rebuilt = must(await service.rebuildList(home, trip.id))
    expect(rebuilt.items?.map(item => ({ ...item, updatedAt: null }))).toEqual(
      before.items?.map(item => ({ ...item, updatedAt: null }))
    )

    // Removing a recipe changes only what it brought.
    const removed = must(await service.removeLine(home, trip.id, lineFor(trip, 'Cold Sesame').id))
    expect(names(removed)).not.toContain('sesame oil')
    expect(itemNamed(removed, 'soba noodles')).toMatchObject({ isChecked: true, checkedByUserId: USER, noLongerNeeded: true })
    expect(itemNamed(removed, 'soy sauce')).toMatchObject({ quantity: 3, unit: 'tbsp' })
    expect(itemNamed(removed, 'Garlic bulb')).toMatchObject({ quantity: 1, unit: null, userEditedName: true })
    expect(itemNamed(removed, 'sriracha').section).toBe('ASIAN_STORE')
    expect(itemNamed(removed, 'smoked paprika').stockCheck).toBe('NEED')
    expect(itemNamed(removed, 'Coffee').isHidden).toBe(true)
    expect(itemNamed(removed, 'Birthday candles').id).toBe(added.id)

    // More servings raise the need of an item the shopper edited.
    const scaled = await updateLine(removed, 'White Chicken Chili', { servings: 12 })
    expect(itemNamed(scaled, 'chicken broth')).toMatchObject({ quantity: 8, unit: 'cup' })
    // One bulb has the 6 cloves too, but not 18.
    expect(itemNamed(scaled, 'Garlic bulb')).toMatchObject({ quantity: 1, needsMore: false, derivedQuantity: 6 })
    const crowd = await updateLine(removed, 'White Chicken Chili', { servings: 36 })
    expect(itemNamed(crowd, 'Garlic bulb')).toMatchObject({ quantity: 1, needsMore: true, derivedQuantity: 18 })
  })

  it('keeps the item names of the first build when the AI is back', async () => {
    const trip = await activeTrip('White Chicken Chili')
    await updateItem(trip, 'yellow onion', { isChecked: true })
    const rebuilt = must(await service.rebuildList(home, trip.id, ai))
    expect(rebuilt.items?.map(item => item.id).sort()).toEqual(trip.items?.map(item => item.id).sort())
    expect(itemNamed(rebuilt, 'yellow onion').isChecked).toBe(true)
  })

  it('leaves a recipe without a known yield as written', async () => {
    const trip = await activeTrip('Creamy Tomato Soup')
    expect(trip.lines[0].recipe?.writtenYield).toBeNull()
    const scaled = await updateLine(trip, 'Creamy', { servings: 10 })
    expect(itemNamed(scaled, 'vegetable broth')).toMatchObject({ quantity: 2, unit: 'cup' })
  })
})

describe('finishing and reopening', () => {
  it('carries unbought universal items to the next trip', async () => {
    must(await service.createUniversalItem(home, { name: 'AA batteries' }))
    must(await service.createUniversalItem(home, { name: 'Light bulbs' }))
    const first = await activeTrip('Baked Ziti')
    await updateItem(first, 'AA batteries', { isChecked: true })
    const finished = must(await service.finishTrip(home, first.id))
    expect(finished).toMatchObject({ status: 'FINISHED', finishedAt: expect.any(Date) })
    expect(await service.updateItem(home, first.id, itemNamed(finished, 'ricotta').id, { isChecked: true }, USER))
      .toMatchObject({ reason: 'wrong_status' })

    const second = await activeTrip('Miso Glazed Cod')
    expect(names(second)).toContain('Light bulbs')
    expect(names(second)).not.toContain('AA batteries')
    expect((await service.listUniversalItems(home)).map(item => item.name)).toEqual(['Light bulbs'])
    // The finished trip still shows what was on it.
    expect(itemNamed(await reload(first), 'AA batteries').isChecked).toBe(true)
  })

  it('refuses to reopen while a trip is active', async () => {
    const first = await activeTrip('Baked Ziti')
    const review = await paste('Miso Glazed Cod')
    expect(await service.buildTrip(home, review.id)).toMatchObject({
      reason: 'needs_confirmation', activeTrip: { id: first.id },
    })
    const second = must(await service.buildTrip(home, review.id, { confirmFinishActive: true }))
    expect(await service.reopenTrip(home, first.id)).toMatchObject({ reason: 'reopen_refused' })

    must(await service.finishTrip(home, second.id))
    expect(must(await service.reopenTrip(home, first.id))).toMatchObject({ status: 'ACTIVE', finishedAt: null })
    const trips = await service.listTrips(home)
    expect(trips).toMatchObject({ active: { id: first.id }, review: null, history: [{ id: second.id }] })
  })
})

describe('lines', () => {
  it('switches between recipe, simple meal and link, and back', async () => {
    const trip = await activeTrip('Miso Glazed Cod')
    const meal = await updateLine(trip, 'Miso', {
      outcome: 'SIMPLE_MEAL', simpleMeal: { name: 'Easy cod', ingredients: [{ name: 'cod fillets', quantity: 2 }] },
    })
    expect(meal.lines[0]).toMatchObject({ kind: 'SIMPLE_MEAL', chosenOutcome: 'SIMPLE_MEAL', simpleMeal: { name: 'Easy cod' } })
    expect(names(meal)).not.toContain('honey')

    const link = await updateLine(trip, 'Miso', { outcome: 'LINK', sourceUrl: 'https://example.com/cod' })
    expect(link.lines[0]).toMatchObject({ status: 'UNMATCHED', isReady: false, sourceUrl: 'https://example.com/cod' })
    expect(names(link)).not.toContain('cod fillets')

    expect((await updateLine(trip, 'Miso', { outcome: 'SIMPLE_MEAL' })).lines[0].simpleMeal?.name).toBe('Easy cod')
    const back = await updateLine(trip, 'Miso', { outcome: 'RECIPE' })
    expect(back.lines[0]).toMatchObject({ kind: 'RECIPE', isReady: true, recipe: { id: recipe('miso-cod') } })
    expect(names(back)).toContain('honey')
  })

  it('leaves an excluded ingredient off, also after a rebuild, until it is included again', async () => {
    const review = await paste('White Chicken Chili')
    const excluded = await updateLine(review, 'White', { excludedIngredients: ['Sour Cream'] })
    expect(excluded.lines[0].ingredients.filter(i => !i.included).map(i => i.name)).toEqual(['sour cream'])
    const trip = must(await service.buildTrip(home, review.id, {}, ai))
    expect(names(trip)).not.toContain('sour cream')
    expect(names(must(await service.rebuildList(home, trip.id, ai)))).not.toContain('sour cream')
    expect(names(await updateLine(trip, 'White', { excludedIngredients: [] }))).toContain('sour cream')
    // Only this trip was affected.
    expect(await db.pantryStaple.count({ where: { householdId: home } })).toBe(3)
  })

  it('uses a simple meal that isn\'t saved on this trip only', async () => {
    const review = await paste('Breakfast night')
    await updateLine(review, 'Breakfast', {
      simpleMeal: { ingredients: [{ name: 'bacon', quantity: 1, unit: 'lb' }] }, saveSimpleMeal: false,
    })
    const trip = must(await service.buildTrip(home, review.id))
    expect(trip.lines[0]).toMatchObject({ simpleMeal: null, saveSimpleMeal: false, draftSimpleMeal: { name: 'Breakfast night' } })
    expect(itemNamed(must(await service.rebuildList(home, trip.id)), 'bacon')).toMatchObject({ quantity: 1, unit: 'lb' })
    expect(await service.listSimpleMeals(home)).toEqual([])
    must(await service.finishTrip(home, trip.id))
    expect((await paste('Breakfast night')).lines[0].status).toBe('UNMATCHED')
  })
})

describe('the review page\'s buttons', () => {
  const setItem = async (trip: TripDetail, input: service.HouseholdItemInput) =>
    must(await service.setHouseholdItem(home, trip.id, input))
  const staples = () => db.pantryStaple.findMany({ where: { householdId: home, isActive: true } })
  const buyNames = async () =>
    (await db.recurringGroceryItem.findMany({ where: { householdId: home } })).map(buy => buy.name).sort()

  it('discarding edits brings back the first review', async () => {
    const helpers: AiHelpers = { ...ai, classify: async line => { classified++; return ai.classify!(line) } }
    let classified = 0
    const trip = must(await service.createReviewTrip(home, {
      text: REAL_LIST, label: 'Week 1', startDate: new Date('2027-01-02'), endDate: new Date('2027-01-08'),
    }, helpers))
    expect(trip.isEdited).toBe(false)
    const callsBefore = classified

    const [chili, salads] = ['White Chicken Chili', 'Salads']
    await updateLine(trip, chili, { servings: 12, excludedIngredients: ['garlic'], addExtra: '2 lb rice' })
    await updateLine(trip, salads, { simpleMeal: { ingredients: [{ name: 'kale' }] }, saveSimpleMeal: false })
    await updateLine(trip, 'Soba', { recipeId: recipe('sesame-soba') })
    must(await service.removeLine(home, trip.id, lineFor(trip, 'Chicken Gyros').id))
    must(await service.addLines(home, trip.id, 'Baked Ziti'))
    const edited = must(await service.updateTrip(home, trip.id, {
      label: null, startDate: null, recurringItemIds: [],
      looseItems: trip.looseItems.map(({ id }, i) => (i % 2 ? { id, remove: true } : { id, disposition: 'TRIP_ONLY' })),
    }))
    expect(edited.isEdited).toBe(true)

    const restored = must(await service.discardEdits(home, trip.id))
    const shown = ({ lines, ...rest }: TripDetail) => ({ ...rest, lines: lines.map(line => ({ ...line, id: '' })) })
    expect(shown(restored)).toEqual(shown(trip))
    expect(shown(await reload(trip))).toEqual(shown(trip))
    expect(classified).toBe(callsBefore)
  })

  it('a deleted recipe is not brought back', async () => {
    const trip = await paste('Baked Ziti')
    await updateLine(trip, 'Baked Ziti', { recipeId: recipe('miso-cod') })
    await db.recipe.delete({ where: { id: recipe('baked-ziti') } })
    expect(must(await service.discardEdits(home, trip.id)))
      .toMatchObject({ isEdited: false, canBuild: false, lines: [{ kind: 'UNRESOLVED', status: 'UNMATCHED' }] })
  })

  it('a trip without a snapshot has nothing to go back to', async () => {
    const trip = await paste('Baked Ziti')
    await db.$executeRaw`UPDATE "ShoppingTrip" SET "reviewState" = NULL WHERE id = ${trip.id}`
    expect((await reload(trip)).isEdited).toBeNull()
    expect(await service.discardEdits(home, trip.id)).toMatchObject({ reason: 'validation' })
  })

  it('a pantry staple leaves the ingredient of every meal off the built list', async () => {
    const trip = await paste('White Chicken Chili\nThai Basil Pork')
    expect((await setItem(trip, { name: 'Garlic', inPantry: true })).staples).toContainEqual(
      { name: 'garlic', mode: 'ALWAYS_HAVE', canUndo: true }
    )
    // The rows' times survive the database, so the next request can still take it back.
    await setItem(trip, { name: 'garlic', inPantry: false })
    expect(await staples()).toHaveLength(3)
    await setItem(trip, { name: 'garlic', inPantry: true })
    const built = must(await service.buildTrip(home, trip.id))
    expect(itemNamed(built, 'garlic')).toMatchObject({ isStaple: true, mealNames: ['White Chicken Chili', 'Thai Basil Pork'] })
    expect(itemNamed(await setItem(built, { name: 'garlic', inPantry: false }), 'garlic').isStaple).toBe(false)
  })

  it('a recurring buy does not raise the amount on the built list', async () => {
    const trip = await paste('White Chicken Chili')
    await setItem(trip, { name: 'sour cream', isRecurring: true })
    expect(await buyNames()).toEqual(['Coffee', 'Eggs', 'Milk', 'Paper towels', 'sour cream'])
    const built = must(await service.buildTrip(home, trip.id))
    expect(itemNamed(built, 'sour cream')).toMatchObject({
      quantity: 0.5, unit: 'cup', mealNames: ['White Chicken Chili', 'Recurring'],
    })
    const undone = await setItem(built, { name: 'sour cream', isRecurring: false })
    expect(itemNamed(undone, 'sour cream')).toMatchObject({ quantity: 0.5, mealNames: ['White Chicken Chili'] })
    expect(await buyNames()).toEqual(['Coffee', 'Eggs', 'Milk', 'Paper towels'])
  })

  it('pressing several at once keeps them all', async () => {
    const trip = await paste('White Chicken Chili')
    await Promise.all([
      setItem(trip, { name: 'garlic', inPantry: true }), setItem(trip, { name: 'yellow onion', inPantry: true }),
      setItem(trip, { name: 'garlic', isRecurring: true }), setItem(trip, { name: 'sour cream', isRecurring: true }),
    ])
    const after = await reload(trip)
    expect(after.staples.filter(staple => staple.canUndo).map(staple => staple.name).sort()).toEqual(['garlic', 'yellow onion'])
    expect(after.recurringItems.filter(buy => buy.canUndo && buy.ticked)).toHaveLength(2)
  })

  it('an added ingredient is bought on this trip only', async () => {
    const trip = await paste('Baked Ziti\n\tbasil')
    await updateLine(trip, 'Baked Ziti', { addExtra: '2 lb rice' })
    await updateLine(trip, 'Baked Ziti', { removeExtra: 'basil' })
    const built = must(await service.buildTrip(home, trip.id))
    expect(itemNamed(built, 'rice')).toMatchObject({ quantity: 2, unit: 'lb', mealNames: ['Baked Ziti'] })
    expect(names(built)).not.toContain('basil')
    const stored = await db.recipe.findUniqueOrThrow({ where: { id: recipe('baked-ziti') } })
    expect(stored.ingredients).toHaveLength(4)
    must(await service.finishTrip(home, trip.id))
    expect((await paste('Baked Ziti')).lines[0].extraItems).toEqual([])
  })
})

describe('polling', () => {
  it('sends the trip only after a change, and says when it is finished', async () => {
    expect(await service.getActiveTripSnapshot(home)).toMatchObject({ changed: true, trip: null })
    const trip = await activeTrip('Baked Ziti')

    let since: Date | undefined
    const poll = async () => {
      const snapshot = await service.getActiveTripSnapshot(home, since)
      // As the client gets it and sends it back.
      since = new Date(JSON.parse(JSON.stringify(snapshot.version)) as string)
      return snapshot
    }
    expect(await poll()).toMatchObject({ changed: true, trip: { id: trip.id } })
    expect(await poll()).toMatchObject({ changed: false })

    const changes: [string, () => Promise<unknown>][] = [
      ['check-off', () => updateItem(trip, 'ricotta', { isChecked: true })],
      ['added item', () => service.addItem(home, trip.id, { name: 'Candles' })],
      ['deleted item', async () => service.removeItem(home, trip.id, itemNamed(await reload(trip), 'Candles').id)],
      ['servings', () => updateLine(trip, 'Baked Ziti', { servings: 4 })],
      ['universal item', () => service.createUniversalItem(home, { name: 'Batteries' })],
      ['section order', () => service.setSectionOrder(home, ['FROZEN'])],
    ]
    for (const [what, change] of changes) {
      await change()
      expect(await poll(), what).toMatchObject({ changed: true, trip: { id: trip.id } })
      expect(await poll(), `after ${what}`).toMatchObject({ changed: false })
    }
    must(await service.finishTrip(home, trip.id))
    expect(await poll()).toMatchObject({ changed: true, trip: null })
  })
})

describe('households', () => {
  it('see and change only their own data', async () => {
    const other = `${home}-other`
    await seedHousehold(db, other)
    const trip = await activeTrip('White Chicken Chili')
    const item = itemNamed(trip, 'garlic')
    const attempts: Promise<Result<unknown>>[] = [
      service.getTrip(other, trip.id),
      service.updateTrip(other, trip.id, { label: 'Mine' }),
      service.finishTrip(other, trip.id),
      service.rebuildList(other, trip.id),
      service.addLines(other, trip.id, 'Baked Ziti'),
      service.updateLine(other, trip.id, trip.lines[0].id, { servings: 1 }),
      service.removeLine(other, trip.id, trip.lines[0].id),
      service.addItem(other, trip.id, { name: 'Candles' }),
      service.updateItem(other, trip.id, item.id, { isChecked: true }, USER),
      service.removeItem(other, trip.id, item.id),
    ]
    for (const result of await Promise.all(attempts)) expect(result).toMatchObject({ reason: 'not_found' })
    expect(await reload(trip)).toEqual(trip)

    expect(await service.getActiveTripSnapshot(other)).toMatchObject({ trip: null })
    expect(await service.listTrips(other)).toEqual({ active: null, review: null, history: [] })
    // The same recipe names exist in both; each household gets its own.
    const theirs = must(await service.createReviewTrip(other, { text: 'White Chicken Chili' }))
    expect(theirs.lines[0].recipe?.id).toBe(seedId('white-chicken-chili', other))
    expect(await service.updateLine(other, theirs.id, theirs.lines[0].id, { recipeId: recipe('baked-ziti') }))
      .toMatchObject({ reason: 'not_found' })
    must(await service.buildTrip(other, theirs.id))
    expect(await tripCount('ACTIVE')).toBe(1)
  })
})

describe('at the same moment', () => {
  /** A second trip under review; pasting would replace the first. */
  async function twoReviewTrips(): Promise<[string, string]> {
    const first = await paste('White Chicken Chili\nBaked Ziti')
    const second = await db.shoppingTrip.create({
      data: {
        householdId: home,
        recipes: {
          create: {
            position: 0, sourceLine: 'White Chicken Chili', kind: 'RECIPE', status: 'MATCHED',
            recipeId: recipe('white-chicken-chili'),
          },
        },
      },
    })
    return [first.id, second.id]
  }

  // Repeated, because a race doesn't show every time.
  it.each([1, 2, 3, 4, 5])('two builds leave one active trip (%i)', async () => {
    const trips = await twoReviewTrips()
    const results = await Promise.all(trips.map(id => service.buildTrip(home, id, {}, ai)))
    expect(results.filter(result => result.ok)).toHaveLength(1)
    expect(results.find(result => !result.ok)).toMatchObject({ reason: 'needs_confirmation' })
    expect(await tripCount('ACTIVE')).toBe(1)
    expect(await tripCount('REVIEW')).toBe(1)
  })

  it.each([1, 2, 3, 4, 5])('two confirmed builds finish one of the trips (%i)', async () => {
    const trips = await twoReviewTrips()
    const results = await Promise.all(
      trips.map(id => service.buildTrip(home, id, { confirmFinishActive: true }, ai))
    )
    expect(results.every(result => result.ok)).toBe(true)
    expect(await tripCount('ACTIVE')).toBe(1)
    expect(await tripCount('FINISHED')).toBe(1)
  })

  it('building one trip twice makes one list', async () => {
    const { id } = await paste('White Chicken Chili')
    const results = await Promise.all([1, 2, 3].map(() => service.buildTrip(home, id, { confirmFinishActive: true }, ai)))
    expect(results.filter(result => result.ok)).toHaveLength(1)
    const trip = must(await service.getTrip(home, id))
    expect(trip.status).toBe('ACTIVE')
    expect(new Set(names(trip)).size).toBe(trip.items!.length)
  })

  it('two pastes leave one trip under review', async () => {
    await Promise.all([paste('Baked Ziti'), paste('Miso Glazed Cod')])
    expect(await tripCount('REVIEW')).toBe(1)
  })

  it('two shoppers\' changes are all kept', async () => {
    const trip = await activeTrip('White Chicken Chili')
    const shopping = trip.items!.filter(item => !item.isStaple)
    await Promise.all([
      ...shopping.map((item, i) => service.updateItem(home, trip.id, item.id, { isChecked: true }, `shopper-${i % 2}`)),
      service.addItem(home, trip.id, { name: 'Candles' }),
      service.addLines(home, trip.id, 'Baked Ziti'),
    ].map(async change => must<unknown>(await change)))
    const after = await reload(trip)
    for (const { id } of shopping) expect(after.items?.find(item => item.id === id)?.isChecked).toBe(true)
    expect(names(after)).toEqual(expect.arrayContaining(['Candles', 'ricotta']))
    expect(after.lines).toHaveLength(2)
  })

  it('one change sent several times at once is saved once', async () => {
    const trip = await activeTrip('White Chicken Chili')
    const added = await Promise.all([1, 2, 3].map(async () =>
      must(await service.addItem(home, trip.id, { name: 'Candles' }, { id: `the-same-change-${home}` }))))
    expect(new Set(added.map(item => item.id)).size).toBe(1)
    expect(names(await reload(trip)).filter(name => name === 'Candles')).toHaveLength(1)
    expect(await db.savedItemChange.count({ where: { householdId: home } })).toBe(1)
  })
})

describe('changes made without a connection', () => {
  const MINUTE = 60_000
  let changes = 0
  const from = (device: string, minutesAgo: number, seen?: service.SeenItem): service.SentChange =>
    ({ id: `${home}-change-${++changes}`, device, ageMs: minutesAgo * MINUTE, isLate: true, seen })

  it('an item added, edited and checked off offline arrives in order, also when each is sent twice', async () => {
    const trip = await activeTrip('White Chicken Chili')
    const add = from('phone-one', 10)
    const edit = from('phone-one', 9)
    const check = from('phone-one', 8)
    for (let n = 0; n < 2; n++) {
      must(await service.addItem(home, trip.id, { name: 'Candles' }, add))
      must(await service.updateItem(home, trip.id, add.id, { quantity: 3 }, USER, edit))
      must(await service.updateItem(home, trip.id, add.id, { isChecked: true }, USER, check))
    }
    expect(itemNamed(await reload(trip), 'Candles')).toMatchObject({ id: add.id, quantity: 3, isChecked: true })
    expect(names(await reload(trip)).filter(name => name === 'Candles')).toHaveLength(1)
  })

  it('the later of two check-offs wins, whichever phone gets its connection back first', async () => {
    const trip = await activeTrip('White Chicken Chili')
    const [first, second] = trip.items!.filter(item => !item.isStaple && item.stockCheck === 'NONE')
    const set = async (item: { id: string }, isChecked: boolean, sent: service.SentChange) =>
      must(await service.updateItem(home, trip.id, item.id, { isChecked }, USER, sent)).isChecked
    await set(first, true, from('phone-one', 5))
    expect(await set(first, false, from('phone-two', 3))).toBe(false)
    await set(second, false, from('phone-two', 3))
    expect(await set(second, true, from('phone-one', 5))).toBe(false)
  })

  it('refuses an edit of what the other shopper changed or removed, with the reason', async () => {
    const trip = await activeTrip('White Chicken Chili')
    const candles = must(await service.addItem(home, trip.id, { name: 'Candles', quantity: 1 }))
    must(await service.updateItem(home, trip.id, candles.id, { quantity: 4 }, 'shopper-2'))
    const edit = () => service.updateItem(home, trip.id, candles.id, { quantity: 2 }, USER, from('phone-one', 5, { quantity: 1 }))
    expect(await edit()).toMatchObject({ reason: 'changed_elsewhere' })
    must(await service.removeItem(home, trip.id, candles.id))
    expect(await edit()).toMatchObject({ reason: 'not_found' })
    must(await service.finishTrip(home, trip.id))
    expect(await edit()).toMatchObject({ reason: 'wrong_status' })
  })

  it('takes a list from before change times were kept', async () => {
    const trip = await activeTrip('White Chicken Chili')
    const [item] = trip.items!.filter(entry => !entry.isStaple && entry.stockCheck === 'NONE')
    await db.groceryItem.update({ where: { id: item.id }, data: { isChecked: true, checkChangedAt: null } })
    expect(must(await service.updateItem(home, trip.id, item.id, { isChecked: false }, USER, from('phone-one', 5))).isChecked).toBe(false)
  })

  it('forgets old change ids when a trip is finished', async () => {
    const trip = await activeTrip('White Chicken Chili')
    const [old, recent] = [from('phone-one', 1), from('phone-one', 1)]
    must(await service.addItem(home, trip.id, { name: 'Candles' }, old))
    must(await service.addItem(home, trip.id, { name: 'Foil' }, recent))
    await db.savedItemChange.updateMany({ where: { changeId: old.id }, data: { createdAt: new Date(0) } })
    must(await service.finishTrip(home, trip.id))
    expect((await db.savedItemChange.findMany({ where: { householdId: home } })).map(change => change.changeId)).toEqual([recent.id])
  })
})
