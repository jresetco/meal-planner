// What the review page's buttons do: add an ingredient, save a pantry staple or recurring buy, discard edits.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = await vi.hoisted(async () => (await import('./service/fake-prisma')).createFakePrisma())
vi.mock('@/lib/db', () => ({ default: db.client, prisma: db.client }))

import prisma from '@/lib/db'
import * as service from './service'
import type { Result, TripDetail } from './service'

const HOME = 'home'
const OTHER = 'other'

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Expected success, got ${result.reason}: ${result.message}`)
  return result.data
}

const seedRecipe = (name: string, ingredients: unknown[], data = {}) =>
  db.seed('recipe', { householdId: HOME, name, ingredients, servings: 2, ...data })
const ing = (name: string, quantity: number | null = null, unit: string | null = null) => ({ name, quantity, unit })

const paste = async (text: string) => must(await service.createReviewTrip(HOME, { text }))
const build = async (trip: TripDetail) => must(await service.buildTrip(HOME, trip.id))
const updateLine = (trip: TripDetail, input: service.LineInput, n = 0) =>
  service.updateLine(HOME, trip.id, trip.lines[n].id, input)
const setItem = (trip: TripDetail, input: service.HouseholdItemInput) => service.setHouseholdItem(HOME, trip.id, input)
const discard = (trip: TripDetail) => service.discardEdits(HOME, trip.id)

const names = (trip: TripDetail) => trip.items?.map(item => item.name).sort()
const itemNamed = (trip: TripDetail, name: string) => trip.items?.find(item => item.name === name)
const ticked = (trip: TripDetail) => trip.recurringItems.filter(buy => buy.ticked).map(buy => buy.name)
const buys = () => db.rows('recurringGroceryItem', { householdId: HOME })
const staples = () => db.rows('pantryStaple', { householdId: HOME })

beforeEach(() => {
  db.reset()
  db.seed('household', { id: HOME })
  db.seed('household', { id: OTHER })
  seedRecipe('Beef Chili', [ing('ground beef', 1, 'lb'), ing('onion', 1)])
  seedRecipe('Lentil Soup', [ing('lentils', 2, 'cup'), ing('onion', 2)])
})

describe('an ingredient added to a recipe', () => {
  it('is bought on this trip, with its amount, and never written to the recipe', async () => {
    const trip = await paste('Beef Chili')
    const added = must(await updateLine(trip, { addExtra: ' 2 cups rice ' }))
    expect(added.lines[0].extraItems).toMatchObject([{ name: 'rice', quantity: 2, unit: 'cup' }])
    expect(added.lines[0].ingredients.at(-1)).toMatchObject({ name: 'rice', quantity: 2, included: true })
    expect(itemNamed(await build(trip), 'rice')).toMatchObject({ quantity: 2, unit: 'cup', mealNames: ['Beef Chili'] })
    expect(db.rows('recipe', { name: 'Beef Chili' })[0].ingredients).toHaveLength(2)
  })

  it('comes after the listed ones, which can be removed as well', async () => {
    const trip = await paste('Beef Chili\n\tsour cream\n\t2 limes')
    const extras = (detail: TripDetail) => detail.lines[0].extraItems.map(item => item.name)
    expect(extras(must(await updateLine(trip, { addExtra: 'beans' })))).toEqual(['sour cream', 'limes', 'beans'])
    expect(extras(must(await updateLine(trip, { removeExtra: 'Limes' })))).toEqual(['sour cream', 'beans'])
    // Removed on another device already.
    expect(extras(must(await updateLine(trip, { removeExtra: 'limes' })))).toEqual(['sour cream', 'beans'])
    expect(names(await build(trip))).toEqual(['beans', 'ground beef', 'onion', 'sour cream'])
  })

  it('adds to the amount the recipe needs', async () => {
    const trip = await paste('Beef Chili')
    must(await updateLine(trip, { addExtra: '2 onions' }))
    expect(itemNamed(await build(trip), 'onion')?.quantity).toBe(3)
  })

  it('is refused when it is there already, is unticked in the recipe, or has no name', async () => {
    const trip = await paste('Beef Chili')
    must(await updateLine(trip, { addExtra: 'limes', excludedIngredients: ['onion'] }))
    for (const [addExtra, message] of [['3 Limes', /already/], ['onions', /unticked/], ['  ', /name/]] as const) {
      expect(await updateLine(trip, { addExtra }))
        .toMatchObject({ reason: 'validation', message: expect.stringMatching(message) })
    }
  })

  it('comes with others, all or none', async () => {
    const trip = await paste('Beef Chili')
    must(await updateLine(trip, { addExtra: 'limes' }))
    const extras = (detail: TripDetail) => detail.lines[0].extraItems.map(item => [item.name, item.quantity])
    expect(await updateLine(trip, { addExtra: ['2 cups rice', '3 limes'] })).toMatchObject({ reason: 'validation' })
    expect(extras(must(await service.getTrip(HOME, trip.id)))).toEqual([['limes', null]])
    // One paste can need an ingredient twice.
    expect(extras(must(await updateLine(trip, { addExtra: ['1 tbsp butter', 'beans', '2 tbsp butter'] }))))
      .toEqual([['limes', null], ['butter', 1], ['beans', null], ['butter', 2]])
    expect(itemNamed(await build(trip), 'butter')?.quantity).toBe(3)
  })

  it('can be added again after it was unticked and removed', async () => {
    const trip = await paste('Beef Chili')
    must(await updateLine(trip, { addExtra: 'limes' }))
    must(await updateLine(trip, { excludedIngredients: ['limes', 'onion'] }))
    must(await updateLine(trip, { removeExtra: 'limes' }))
    const again = must(await updateLine(trip, { addExtra: 'limes' }))
    expect(again.lines[0].ingredients.map(item => [item.name, item.included]))
      .toEqual([['ground beef', true], ['onion', false], ['limes', true]])
  })

  it('keeps a number that belongs to the name', async () => {
    const trip = await paste('Beef Chili')
    must(await updateLine(trip, { addExtra: '2% milk' }))
    expect(must(await updateLine(trip, { addExtra: '7up' })).lines[0].extraItems)
      .toMatchObject([{ name: '2% milk', quantity: null }, { name: '7up', quantity: null }])
  })

  it('needs a recipe, and changes the list of an active trip', async () => {
    expect(await updateLine(await paste('Mystery'), { addExtra: 'limes' })).toMatchObject({ reason: 'validation' })
    const trip = await build(await paste('Beef Chili'))
    expect(names(must(await updateLine(trip, { addExtra: 'limes' })))).toContain('limes')
    expect(names(must(await updateLine(trip, { removeExtra: 'limes' })))).not.toContain('limes')
  })
})

describe('a pantry staple saved from an ingredient', () => {
  const staple = (trip: TripDetail, name = 'onion') => trip.staples.find(s => s.name === name)

  it('keeps the ingredient of every meal off the list, and can be undone', async () => {
    const trip = await paste('Beef Chili\nLentil Soup')
    expect(staple(trip)).toBeUndefined()
    const added = must(await setItem(trip, { name: 'Onions (diced)', inPantry: true }))
    expect(staple(added)).toEqual({ name: 'onion', mode: 'ALWAYS_HAVE', canUndo: true })
    expect(staples()).toMatchObject([{ ingredientName: 'onion', isActive: true, mode: 'ALWAYS_HAVE' }])

    expect(staple(must(await setItem(trip, { name: 'onion', inPantry: false })))).toBeUndefined()
    must(await setItem(trip, { name: 'onion', inPantry: true }))
    expect(itemNamed(await build(trip), 'onion')).toMatchObject({ isStaple: true })
    expect(staples()).toHaveLength(1)
  })

  it('goes by the name the ingredient has on the list', async () => {
    db.seed('ingredientSynonym', { householdId: HOME, fromName: 'Onions', toName: 'Yellow Onions' })
    const trip = await paste('Beef Chili')
    expect(trip.synonyms).toEqual([{ from: 'onion', to: 'Yellow Onions' }])
    must(await setItem(trip, { name: 'onion', inPantry: true }))
    expect(itemNamed(await build(trip), 'Yellow Onions')).toMatchObject({ isStaple: true })
  })

  it('reactivates a removed staple of another spelling', async () => {
    const removed = db.seed('pantryStaple', { householdId: HOME, ingredientName: 'onions', isActive: false, mode: 'CHECK_FIRST' })
    const trip = await paste('Beef Chili')
    must(await setItem(trip, { name: 'onion', inPantry: true }))
    expect(staples()).toMatchObject([{ id: removed, isActive: true, mode: 'ALWAYS_HAVE' }])
    must(await setItem(trip, { name: 'onion', inPantry: false }))
    expect(staples()).toMatchObject([{ id: removed, isActive: false }])
  })

  it('turns a "check first" staple into one, and back', async () => {
    db.seed('pantryStaple', { householdId: HOME, ingredientName: 'onion', mode: 'CHECK_FIRST' })
    const trip = await paste('Beef Chili')
    expect(staple(must(await setItem(trip, { name: 'onion', inPantry: true }))))
      .toMatchObject({ mode: 'ALWAYS_HAVE', canUndo: true })
    expect(staple(must(await setItem(trip, { name: 'onion', inPantry: false }))))
      .toMatchObject({ mode: 'CHECK_FIRST', canUndo: false })
  })

  it('is not removed when the button did not add it, or it was changed since', async () => {
    const own = db.seed('pantryStaple', { householdId: HOME, ingredientName: 'onion' })
    const trip = await paste('Beef Chili')
    expect(staple(trip)).toMatchObject({ canUndo: false })
    must(await setItem(trip, { name: 'onion', inPantry: true }))
    expect(await setItem(trip, { name: 'onion', inPantry: false })).toMatchObject({ reason: 'validation' })
    expect(staples()).toMatchObject([{ id: own, isActive: true }])

    must(await setItem(trip, { name: 'ground beef', inPantry: true }))
    const [saved] = db.rows('pantryStaple', { ingredientName: 'ground beef' })
    db.set('pantryStaple', saved.id as string, { mode: 'ALWAYS_HAVE' })
    expect(await setItem(trip, { name: 'ground beef', inPantry: false })).toMatchObject({ reason: 'validation' })
  })

  it('takes the item off the list of an active trip', async () => {
    const trip = await build(await paste('Beef Chili'))
    expect(itemNamed(must(await setItem(trip, { name: 'onion', inPantry: true })), 'onion')?.isStaple).toBe(true)
    expect(itemNamed(must(await setItem(trip, { name: 'onion', inPantry: false })), 'onion')?.isStaple).toBe(false)
  })
})

describe('a recurring buy saved from an ingredient', () => {
  it('has no amount and is ticked, so the list has what the recipe needs', async () => {
    const trip = await paste('Beef Chili')
    const added = must(await setItem(trip, { name: 'ground beef', isRecurring: true }))
    expect(added.recurringItems).toMatchObject([{ name: 'ground beef', quantity: null, unit: null, ticked: true, canUndo: true }])
    const built = await build(trip)
    expect(built.items).toHaveLength(2)
    expect(itemNamed(built, 'ground beef')).toMatchObject({ quantity: 1, unit: 'lb', mealNames: ['Beef Chili', 'Recurring'] })
  })

  it('is deleted and unticked again when undone', async () => {
    const trip = await paste('Beef Chili')
    must(await setItem(trip, { name: 'onion', isRecurring: true }))
    expect(must(await setItem(trip, { name: 'Onions', isRecurring: false })).recurringItems).toEqual([])
    expect(buys()).toEqual([])
    expect(db.rows('shoppingTrip')[0].recurringItemIds).toEqual([])
  })

  it('reactivates a removed one without its amount, which comes back when undone', async () => {
    const old = db.seed('recurringGroceryItem', { householdId: HOME, name: 'Onions', quantity: 5, unit: 'lb', isActive: false })
    const trip = await paste('Beef Chili')
    expect(must(await setItem(trip, { name: 'onion', isRecurring: true })).recurringItems)
      .toMatchObject([{ id: old, quantity: null, unit: null, ticked: true }])
    must(await setItem(trip, { name: 'onion', isRecurring: false }))
    expect(buys()).toMatchObject([{ id: old, quantity: 5, unit: 'lb', isActive: false }])
  })

  it('leaves an existing one as it is', async () => {
    const own = db.seed('recurringGroceryItem', { householdId: HOME, name: 'Onions', quantity: 5, defaultTicked: false })
    const trip = await paste('Beef Chili')
    expect(must(await setItem(trip, { name: 'onion', isRecurring: true })).recurringItems)
      .toMatchObject([{ id: own, quantity: 5, ticked: false, canUndo: false }])
    expect(await setItem(trip, { name: 'onion', isRecurring: false })).toMatchObject({ reason: 'validation' })
    expect(buys()).toMatchObject([{ id: own, isActive: true }])
  })

  it('goes to the section the household chose, else the given one', async () => {
    db.seed('grocerySectionOverride', { householdId: HOME, ingredientName: 'onion', section: 'COSTCO' })
    const trip = await paste('Beef Chili')
    must(await setItem(trip, { name: 'onion', isRecurring: true, section: 'FROZEN' }))
    must(await setItem(trip, { name: 'ground beef', isRecurring: true, section: 'FROZEN' }))
    expect(buys()).toMatchObject([{ section: 'COSTCO' }, { section: 'FROZEN' }])
  })

  it('takes over a loose item of the same name, so that it is not bought twice', async () => {
    const trip = await paste('Beef Chili\nMisc\n\t3 onions')
    const [{ id }] = trip.looseItems
    must(await service.updateTrip(HOME, trip.id, { looseItems: [{ id, disposition: 'TRIP_ONLY' }] }))
    const added = must(await setItem(trip, { name: 'onion', isRecurring: true }))
    expect(added.looseItems).toMatchObject([{ disposition: 'RECURRING', recurringItemId: buys()[0].id }])
    const undone = must(await setItem(trip, { name: 'onion', isRecurring: false }))
    expect(undone.looseItems).toMatchObject([{ disposition: 'TRIP_ONLY' }])
    expect(undone.looseItems[0].recurringItemId).toBeUndefined()

    must(await setItem(trip, { name: 'onion', isRecurring: true }))
    const built = await build(trip)
    expect(built.items?.filter(item => /onion/i.test(item.name))).toMatchObject([{ quantity: 4 }])
  })

  it('is ticked on an active trip, except for an item added by hand', async () => {
    const trip = await build(await paste('Beef Chili'))
    must(await service.addItem(HOME, trip.id, { name: 'Candles' }))
    const beef = must(await setItem(trip, { name: 'ground beef', isRecurring: true }))
    expect(ticked(beef)).toEqual(['ground beef'])
    expect(itemNamed(beef, 'ground beef')).toMatchObject({ quantity: 1, mealNames: ['Beef Chili', 'Recurring'] })
    const candles = must(await setItem(trip, { name: 'Candles', isRecurring: true }))
    expect(candles.recurringItems.map(buy => [buy.name, buy.ticked])).toEqual([['Candles', false], ['ground beef', true]])
    expect(candles.items?.filter(item => item.name === 'Candles')).toHaveLength(1)
    expect(itemNamed(must(await setItem(trip, { name: 'ground beef', isRecurring: false })), 'ground beef')?.mealNames)
      .toEqual(['Beef Chili'])
  })
})

describe('discarding edits', () => {
  /** What the user sees of a trip under review, without ids that change. */
  const shown = ({ label, startDate, endDate, lines, looseItems, recurringItems }: TripDetail) => ({
    label, startDate, endDate, looseItems,
    lines: lines.map(({ id, ...line }) => ({ ...line, hasId: Boolean(id) })),
    ticked: recurringItems.filter(buy => buy.ticked).map(buy => buy.id),
  })

  it('brings back what the app first made of the list, without the AI', async () => {
    db.seed('recurringGroceryItem', { householdId: HOME, name: 'Milk' })
    const soap = db.seed('recurringGroceryItem', { householdId: HOME, name: 'Soap', defaultTicked: false })
    seedRecipe('Soba with Peanuts', [ing('soba')])
    seedRecipe('Soba with Sesame', [ing('soba')])
    const classify = vi.fn(async () => ({
      kind: 'SIMPLE_MEAL' as const, name: 'Taco night', servings: 2,
      ingredients: [{ name: 'taco shells', quantity: 6, unit: null, section: 'ASIAN_MEXICAN' as const, optional: false }],
    }))
    const text = 'Beef Chili\n\tlimes\nLentil Soup\nSoba (Paprika)\nzzz qqq\nMisc\n\tQuinoa\n\t2 candles'
    const trip = must(await service.createReviewTrip(HOME, {
      text, label: 'Week 1', startDate: new Date('2027-01-02'), endDate: new Date('2027-01-08'),
    }, { classify }))
    expect(trip.isEdited).toBe(false)
    expect(trip.lines.map(line => line.status)).toEqual(['MATCHED', 'MATCHED', 'NEEDS_PICK', 'MATCHED'])
    const calls = classify.mock.calls.length

    must(await updateLine(trip, { servings: 9, excludedIngredients: ['onion'], addExtra: 'beans' }))
    must(await updateLine(trip, { removeExtra: 'limes' }))
    must(await service.removeLine(HOME, trip.id, trip.lines[1].id))
    must(await updateLine(trip, { recipeId: trip.lines[2].candidates[0].id }, 2))
    must(await updateLine(trip, { simpleMeal: { ingredients: [ing('tortillas')] }, saveSimpleMeal: false }, 3))
    must(await service.addLines(HOME, trip.id, 'Mystery\nMisc: tape'))
    const [quinoa, candles] = trip.looseItems
    const edited = must(await service.updateTrip(HOME, trip.id, {
      label: 'x', startDate: null, endDate: null, recurringItemIds: [soap],
      looseItems: [{ id: quinoa.id, disposition: 'UNIVERSAL' }, { id: candles.id, remove: true }],
    }))
    expect(edited.isEdited).toBe(true)

    const restored = must(await discard(trip))
    expect(restored.isEdited).toBe(false)
    expect(shown(restored)).toEqual(shown(trip))
    expect(classify).toHaveBeenCalledTimes(calls)
  })

  it('knows every kind of edit, and when it was taken back', async () => {
    db.seed('recurringGroceryItem', { householdId: HOME, name: 'Milk' })
    const trip = await paste('Beef Chili\n\tlimes\nMystery\nMisc\n\tQuinoa')
    const [milk] = trip.recurringItems
    const [quinoa] = trip.looseItems
    const line = (input: service.LineInput, n = 0) => updateLine(trip, input, n)
    const change = (input: service.TripInput) => service.updateTrip(HOME, trip.id, input)
    const edits: [() => Promise<Result<TripDetail>>, () => Promise<Result<TripDetail>>][] = [
      [() => line({ servings: 3 }), () => line({ servings: null })],
      [() => line({ excludedIngredients: ['onion'] }), () => line({ excludedIngredients: [] })],
      [() => line({ addExtra: 'beans' }), () => line({ removeExtra: 'beans' })],
      [() => line({ outcome: 'SIMPLE_MEAL' }), () => line({ outcome: 'RECIPE' })],
      [() => line({ sourceUrl: 'https://example.com/a' }, 1), () => line({ sourceUrl: null }, 1)],
      [() => change({ recurringItemIds: [] }), () => change({ recurringItemIds: [milk.id] })],
      [
        () => change({ looseItems: [{ id: quinoa.id, disposition: 'TRIP_ONLY' }] }),
        () => change({ looseItems: [{ id: quinoa.id, disposition: 'RECURRING' }] }),
      ],
    ]
    for (const [i, [edit, takeBack]] of edits.entries()) {
      expect([i, must(await edit()).isEdited]).toEqual([i, true])
      expect([i, must(await takeBack()).isEdited]).toEqual([i, false])
    }
    // An open line that shows another choice than at first.
    expect(must(await line({ outcome: 'RECIPE' }, 1)).isEdited).toBe(true)
    expect(must(await discard(trip)).lines[1].chosenOutcome).toBeNull()
  })

  it('keeps the staples and recurring buys that were saved, which can still be undone', async () => {
    const trip = await paste('Beef Chili')
    expect(must(await setItem(trip, { name: 'onion', inPantry: true })).isEdited).toBe(false)
    expect(must(await setItem(trip, { name: 'ground beef', isRecurring: true })).isEdited).toBe(true)
    const restored = must(await discard(trip))
    expect(restored.staples).toMatchObject([{ name: 'onion', canUndo: true }])
    expect(restored.recurringItems).toMatchObject([{ name: 'ground beef', ticked: false, canUndo: true }])
    must(await setItem(trip, { name: 'onion', inPantry: false }))
    must(await setItem(trip, { name: 'ground beef', isRecurring: false }))
    expect([staples().filter(s => s.isActive), buys()]).toEqual([[], []])
  })

  it('opens the line of a recipe that was deleted since', async () => {
    const gone = seedRecipe('Pad Thai', [ing('noodles')])
    const hidden = seedRecipe('Green Curry', [ing('basil')])
    const trip = await paste('Pad Thai\nGreen Curry\nBeef Chili')
    const chili = trip.lines[2].recipe!.id
    for (const n of [0, 1]) must(await updateLine(trip, { recipeId: chili }, n))
    await prisma.recipe.delete({ where: { id: gone } })
    // The app deletes a recipe by switching it off.
    db.set('recipe', hidden, { isActive: false })
    const restored = must(await discard(trip))
    expect(restored.lines.map(line => [line.sourceLine, line.status, line.isReady])).toEqual([
      ['Pad Thai', 'UNMATCHED', false], ['Green Curry', 'UNMATCHED', false], ['Beef Chili', 'MATCHED', true],
    ])
    expect(restored.isEdited).toBe(false)
  })

  it('leaves a line alone whose recipe was deleted but is still in use here', async () => {
    const curry = seedRecipe('Green Curry', [ing('basil')])
    const trip = await paste('Green Curry')
    db.set('recipe', curry, { isActive: false })
    expect(must(await service.getTrip(HOME, trip.id)).isEdited).toBe(false)
    must(await updateLine(trip, { servings: 5 }))
    expect(must(await discard(trip)).lines).toMatchObject([{ status: 'MATCHED', servings: null, recipe: { id: curry } }])
  })

  it('opens the line of a simple meal that was deleted since', async () => {
    const meal = must(await service.createSimpleMeal(HOME, { name: 'Tacos', ingredients: [ing('tortillas')] }))
    const trip = await paste('Tacos')
    must(await service.deleteSimpleMeal(HOME, meal.id))
    expect(must(await discard(trip)).lines).toMatchObject([{ kind: 'UNRESOLVED', status: 'UNMATCHED' }])
  })

  it('leaves out a recurring buy that was deleted since', async () => {
    const milk = db.seed('recurringGroceryItem', { householdId: HOME, name: 'Milk' })
    const trip = await paste('Beef Chili\nMisc\n\tmilk')
    await prisma.recurringGroceryItem.delete({ where: { id: milk } })
    must(await updateLine(trip, { servings: 5 }))
    const restored = must(await discard(trip))
    expect(restored.looseItems).toMatchObject([{ name: 'milk', disposition: 'RECURRING' }])
    expect(restored.looseItems[0].recurringItemId).toBeUndefined()
    expect(db.rows('shoppingTrip')[0].recurringItemIds).toEqual([])
  })

  it('is refused without a snapshot, after the build, and for another household', async () => {
    const trip = await paste('Beef Chili')
    expect(await service.discardEdits(OTHER, trip.id)).toMatchObject({ reason: 'not_found' })
    expect(await service.setHouseholdItem(OTHER, trip.id, { name: 'onion', inPantry: true })).toMatchObject({ reason: 'not_found' })
    expect(staples()).toEqual([])

    db.set('shoppingTrip', trip.id, { reviewState: null })
    expect(must(await updateLine(trip, { servings: 5 })).isEdited).toBeNull()
    expect(await discard(trip)).toMatchObject({ reason: 'validation' })
    // The buttons work on such a trip too.
    expect(must(await setItem(trip, { name: 'onion', inPantry: true })).staples).toMatchObject([{ canUndo: true }])

    expect((await build(trip)).isEdited).toBeNull()
    expect(await discard(trip)).toMatchObject({ reason: 'wrong_status' })
  })
})
