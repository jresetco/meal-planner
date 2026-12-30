// One line per food, merging by hand and upgrading old rows, against real Postgres.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { connect } from '../../../e2e/support/database'
import { seedHousehold } from '../../../e2e/support/seed'
import * as service from './service'
import type { Result, TripDetail } from './service'

const USER = 'shopper-1'
const db = connect(process.env.DATABASE_URL)
let home: string
let count = 0
beforeEach(async () => {
  home = `merge-${process.pid}-${++count}`
  await seedHousehold(db, home)
})
afterAll(() => db.$disconnect())

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Expected success, got ${result.reason}: ${result.message}`)
  return result.data
}

const SALAD = [
  '1 large avocado - diced', '~2 cups diced cucumbers', 'Juice of 1 lime', '1 cup finely chopped cilantro', '2 cloves garlic', '1 yellow onion',
]
const BOWL = ['Sliced Avocado', 'Cucumbers', 'Fresh lime wedges', 'chopped fresh cilantro', 'garlic minced', '1 onion']

const addRecipe = (name: string, lines: string[]) => db.recipe.create({
  data: {
    householdId: home, name, source: 'PAPRIKA', yieldText: 'Serves 2', servings: 2,
    ingredients: lines.map(line => ({ name: line })),
  },
})
async function build(recipes: Record<string, string[]>): Promise<TripDetail> {
  for (const [name, lines] of Object.entries(recipes)) await addRecipe(name, lines)
  const review = must(await service.createReviewTrip(home, { text: Object.keys(recipes).join('\n') }))
  must(await service.updateTrip(home, review.id, { recurringItemIds: [] }))
  return must(await service.buildTrip(home, review.id, {}))
}
const rows = (trip: TripDetail) => trip.items ?? []
const find = (trip: TripDetail, name: string) => {
  const item = rows(trip).find(row => row.name === name)
  if (!item) throw new Error(`No "${name}" in ${rows(trip).map(row => row.name).join(', ')}`)
  return item
}
const withoutTimes = (trip: TripDetail) => rows(trip).map(row => ({ ...row, updatedAt: null }))
const reload = async (trip: TripDetail) => must(await service.getTrip(home, trip.id))
const rebuild = async (trip: TripDetail) => must(await service.rebuildList(home, trip.id))
const check = async (trip: TripDetail, name: string, isChecked = true) =>
  must(await service.updateItem(home, trip.id, find(trip, name).id, { isChecked }, USER))

describe('one line per food', () => {
  it('joins the reported wordings and keeps every amount', async () => {
    const trip = await build({ 'Test Salad': SALAD, 'Test Bowl': BOWL })
    expect(rows(trip).map(row => row.sourceKey).sort()).toEqual([
      'avocado|food', 'cilantro|food', 'cucumber|food', 'garlic|food', 'lime|food', 'onion|food', 'yellow onion|food',
    ])
    expect(find(trip, 'cilantro')).toMatchObject({
      quantity: 1, unit: 'cup', mealNames: ['Test Salad', 'Test Bowl'],
      sources: [
        { recipe: 'Test Salad', name: 'finely chopped cilantro', quantity: 1, unit: 'cup', line: '1 cup finely chopped cilantro' },
        { recipe: 'Test Bowl', name: 'chopped fresh cilantro', quantity: null, unit: null, line: 'chopped fresh cilantro' },
      ],
    })
  })

  it('matches a pantry staple of the same food, however either is worded', async () => {
    for (const ingredientName of ['garlic', 'chopped cilantro', 'limes']) {
      await db.pantryStaple.create({ data: { householdId: home, ingredientName } })
    }
    const trip = await build({ 'Test Salad': SALAD, 'Test Bowl': BOWL })
    expect(rows(trip).filter(row => row.isStaple).map(row => row.sourceKey).sort())
      .toEqual(['cilantro|food', 'garlic|food', 'lime|food'])
  })

  it('keeps apart what the household buys as a thing of its own', async () => {
    await db.pantryStaple.create({ data: { householdId: home, ingredientName: 'lemon juice' } })
    const trip = await build({ 'Test Dressing': ['2 tbsp lemon juice', '1 lemon'] })
    expect(rows(trip).map(row => [row.sourceKey, row.isStaple]).sort()).toEqual([['lemon juice|food', true], ['lemon|food', false]])
  })
})

describe('a list from before foods were recognized', () => {
  it('keeps what was checked, edited, hidden and moved, and joins the rows of one food', async () => {
    const trip = await build({ 'Test Salad': SALAD, 'Test Bowl': BOWL })
    const { groceryListId } = await db.shoppingTrip.findUniqueOrThrow({ where: { id: trip.id } })
    const listId = groceryListId ?? ''
    await db.groceryItem.deleteMany({ where: { groceryListId: listId } })
    const old = (name: string, family: string, quantity: number | null, unit: string | null, state: object = {}) => ({
      groceryListId: listId, name, sourceKey: `${name.toLowerCase()}|${family}`, quantity, unit,
      derivedQuantity: quantity, derivedUnit: unit, section: 'PRODUCE' as const, mealNames: ['Test Salad'], ...state,
    })
    const bought = { isChecked: true, checkedByUserId: USER }
    await db.groceryItem.createMany({ data: [
      old('large avocado', 'count:none', 1, null, bought),
      old('Sliced Avocado', 'count:none', null, null, bought),
      old('diced cucumbers', 'volume', 2, 'cup', bought),
      old('Cucumbers', 'count:none', null, null),
      old('Juice of 1 lime', 'count:none', null, null, { isHidden: true }),
      old('Fresh lime wedges', 'count:none', null, null, { isHidden: true }),
      old('chopped fresh cilantro', 'count:none', null, null, { userEditedQuantity: true, quantity: 2, unit: 'bunch' }),
      old('garlic', 'count:clove', 2, 'clove', { userMovedSection: true, section: 'COSTCO' }),
      old('garlic minced', 'count:none', null, null),
      old('yellow onion', 'count:none', 1, null, bought),
    ] })
    await db.grocerySectionOverride.create({ data: { householdId: home, ingredientName: 'garlic minced', section: 'COSTCO' } })

    const after = await rebuild(trip)
    const row = (key: string) => rows(after).find(item => item.sourceKey === `${key}|food`)
    expect(rows(after)).toHaveLength(7)
    expect(row('avocado')).toMatchObject({ isChecked: true, checkedByUserId: USER, needsMore: false })
    // One of the two was still to buy.
    expect(row('cucumber')).toMatchObject({ isChecked: false, checkedByUserId: null })
    expect(row('lime')).toMatchObject({ isHidden: true })
    expect(row('cilantro')).toMatchObject({ userEditedQuantity: true, quantity: 2, unit: 'bunch', needsMore: false })
    expect(row('garlic')).toMatchObject({ section: 'COSTCO' })
    expect(row('yellow onion')).toMatchObject({ isChecked: true })
    expect(row('onion')).toMatchObject({ isChecked: false })

    expect(withoutTimes(await rebuild(after))).toEqual(withoutTimes(after))
  })
})

describe('merging by hand', () => {
  const merge = async (trip: TripDetail, from: string, into: string, input: Partial<service.MergeInput> = {}) =>
    must(await service.mergeItems(home, trip.id, { itemId: find(trip, from).id, intoItemId: find(trip, into).id, ...input }))
  const start = () => build({ 'Test Salad': SALAD, 'Test Bowl': BOWL })
  const synonymCount = () => db.ingredientSynonym.count({ where: { householdId: home, fromName: 'yellow onion' } })

  it('puts one row behind the other, and remembers both wordings', async () => {
    const trip = await start()
    const merged = await merge(trip, 'yellow onion', 'onion', { name: 'Onions' })
    expect(find(merged, 'yellow onion').mergedIntoId).toBe(find(merged, 'Onions').id)
    expect(merged.mergeChoices).toMatchObject([{ decision: 'MERGE', isAlways: true, fromKey: 'yellow onion', toKey: 'onion' }])
    expect(await db.itemMergeChoice.findMany({ where: { householdId: home } })).toMatchObject([{
      tripId: trip.id, source: 'HAND', fromName: 'yellow onion', toName: 'onion',
      fromWordings: ['1 yellow onion'], toWordings: ['1 onion'], name: 'Onions', undoneAt: null,
    }])
    expect(await synonymCount()).toBe(1)
  })

  it('counts on this trip after a rebuild, and on the next trip', async () => {
    const trip = await start()
    await merge(trip, 'yellow onion', 'onion')
    const rebuilt = await rebuild(trip)
    expect(rows(rebuilt).filter(row => row.name.includes('onion'))).toMatchObject([
      { sourceKey: 'onion|food', quantity: 2, mealNames: ['Test Salad', 'Test Bowl'] },
    ])
    must(await service.finishTrip(home, trip.id))
    const next = await build({ 'Test Wrap': ['2 yellow onions', '1 onion'] })
    expect(rows(next)).toMatchObject([{ sourceKey: 'onion|food', quantity: 3 }])
  })

  it('is for this trip only when asked, also when a recipe leaves and comes back', async () => {
    const trip = await start()
    await merge(trip, 'yellow onion', 'onion', { isAlways: false })
    expect(await synonymCount()).toBe(0)
    const rebuilt = await rebuild(trip)
    expect(find(rebuilt, 'yellow onion').mergedIntoId).toBe(find(rebuilt, 'onion').id)

    const line = trip.lines.find(l => l.sourceLine === 'Test Salad')
    must(await service.removeLine(home, trip.id, line?.id ?? ''))
    const back = must(await service.addLines(home, trip.id, 'Test Salad'))
    expect(find(back, 'yellow onion').mergedIntoId).toBe(find(back, 'onion').id)

    must(await service.finishTrip(home, trip.id))
    const next = await build({ 'Test Wrap': ['2 yellow onions', '1 onion'] })
    expect(rows(next)).toHaveLength(2)
    expect(next.mergeChoices).toEqual([])
  })

  it('is bought only when both were, and checking it off buys both', async () => {
    const trip = await start()
    await check(trip, 'onion')
    const merged = await merge(trip, 'yellow onion', 'onion')
    expect(find(merged, 'onion').isChecked).toBe(false)
    await check(merged, 'onion')
    expect(find(await reload(trip), 'yellow onion')).toMatchObject({ isChecked: true, checkedByUserId: USER })
    // Undone: what was bought since then stays bought.
    const undone = must(await service.undoMerge(home, trip.id, merged.mergeChoices[0].id))
    expect([find(undone, 'onion').isChecked, find(undone, 'yellow onion').isChecked]).toEqual([true, true])
  })

  it('refuses a change made without a connection to an item merged away meanwhile, so that the user hears of it', async () => {
    const trip = await build({ 'Test Salad': SALAD })
    const onion = find(trip, 'yellow onion')
    must(await service.mergeItems(home, trip.id, { itemId: onion.id, intoItemId: find(trip, 'garlic').id }))
    const late = { id: `${home}-late`, ageMs: 60_000, device: 'phone-1', isLate: true }
    expect(await service.updateItem(home, trip.id, onion.id, { isChecked: true }, USER, late)).toMatchObject({ reason: 'changed_elsewhere' })
    expect(rows(await reload(trip)).filter(row => row.isChecked)).toEqual([])
  })

  it('can be undone at once: everything is as before', async () => {
    const trip = await start()
    await check(trip, 'onion')
    must(await service.updateItem(home, trip.id, find(trip, 'yellow onion').id, { quantity: 4 }, USER))
    const before = await reload(trip)
    const merged = await merge(trip, 'yellow onion', 'onion', { name: 'Big onions' })
    expect(find(merged, 'Big onions')).toMatchObject({ quantity: 5, userEditedQuantity: true })
    const undone = must(await service.undoMerge(home, trip.id, merged.mergeChoices[0].id))
    expect(withoutTimes(undone)).toEqual(withoutTimes(before))
    expect(undone.mergeChoices).toEqual([])
    expect(await synonymCount()).toBe(0)
    // The answer is kept, marked as taken back.
    expect(await db.itemMergeChoice.count({ where: { householdId: home, undoneAt: { not: null } } })).toBe(1)
  })

  it('can be separated after a rebuild made it one row', async () => {
    const trip = await start()
    const merged = await merge(trip, 'yellow onion', 'onion', { name: 'Onions' })
    const rebuilt = await rebuild(trip)
    await check(rebuilt, 'Onions')
    const undone = must(await service.undoMerge(home, trip.id, merged.mergeChoices[0].id))
    expect(find(undone, 'yellow onion')).toMatchObject({ isChecked: true, quantity: 1, mealNames: ['Test Salad'] })
    expect(find(undone, 'onion')).toMatchObject({ isChecked: true, quantity: 1, mealNames: ['Test Bowl'] })
  })

  it('checks off a merged item of the universal list with the row it is part of', async () => {
    const universal = must(await service.createUniversalItem(home, { name: 'Shallots, any kind' }))
    const trip = await start()
    const merged = await merge(trip, 'onion', 'Shallots, any kind', { isAlways: false })
    // The recipe's row stays in front: a rebuild keeps it up to date.
    const kept = rows(merged).find(row => row.sourceKey === 'onion|food')
    expect(rows(merged).find(row => row.universalItemId === universal.id)?.mergedIntoId).toBe(kept?.id)
    must(await service.updateItem(home, trip.id, kept?.id ?? '', { isChecked: true }, USER))
    expect(await db.universalItem.findUnique({ where: { id: universal.id } })).toMatchObject({ boughtOnTripId: trip.id })
  })

  it('remembers what to keep apart', async () => {
    const trip = await start()
    const kept = await merge(trip, 'yellow onion', 'onion', { keepApart: true, source: 'QUESTION' })
    expect(kept.mergeChoices).toMatchObject([{ decision: 'KEEP_APART', fromKey: 'yellow onion', toKey: 'onion' }])
    expect(find(kept, 'yellow onion').mergedIntoId).toBeNull()
  })

  it('makes an item the same as a pantry staple', async () => {
    await db.pantryStaple.create({ data: { householdId: home, ingredientName: 'onion' } })
    const trip = await start()
    expect(find(trip, 'yellow onion').isStaple).toBe(false)
    const merged = must(await service.mergeItems(home, trip.id, {
      itemId: find(trip, 'yellow onion').id, staple: 'onion', source: 'QUESTION',
    }))
    expect(rows(merged).filter(row => row.name.includes('onion'))).toMatchObject([{ sourceKey: 'onion|food', isStaple: true }])
  })

  it('refuses unknown items, an item with itself, and other households', async () => {
    const trip = await start()
    const onion = find(trip, 'onion').id
    expect(await service.mergeItems(home, trip.id, { itemId: onion, intoItemId: 'nope' })).toMatchObject({ reason: 'not_found' })
    expect(await service.mergeItems(home, trip.id, { itemId: onion, intoItemId: onion })).toMatchObject({ reason: 'validation' })
    expect(await service.mergeItems(home, trip.id, { itemId: onion })).toMatchObject({ reason: 'validation' })
    expect(await service.mergeItems('someone-else', trip.id, { itemId: onion, intoItemId: onion })).toMatchObject({ reason: 'not_found' })
    expect(await service.undoMerge(home, trip.id, 'nope')).toMatchObject({ reason: 'not_found' })
  })
})
