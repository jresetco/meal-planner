import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = await vi.hoisted(async () => (await import('./service/fake-prisma')).createFakePrisma())
vi.mock('@/lib/db', () => ({ default: db.client, prisma: db.client }))

import * as service from './service'
import type { Result, TripDetail } from './service'
import { contentHash, type AiNormalize } from './ingredients'
import { REAL_LIST } from './fixture'
import { compareItems } from './section-order'
import type { ClassifyLine } from './resolve'

const HOME = 'home'
const OTHER = 'other'
const USER = 'user-1'

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Expected success, got ${result.reason}: ${result.message}`)
  return result.data
}

const seedRecipe = (name: string, ingredients: unknown[], data = {}) =>
  db.seed('recipe', { householdId: HOME, name, ingredients, servings: 2, ...data })

const ing = (name: string, quantity: number | null = null, unit: string | null = null) => ({ name, quantity, unit })

const pasteTrip = async (text: string, ai = {}) => must(await service.createReviewTrip(HOME, { text }, ai))

async function activeTrip(text: string, input = {}): Promise<TripDetail> {
  return must(await service.buildTrip(HOME, (await pasteTrip(text)).id, input))
}

const itemNamed = (trip: TripDetail, name: string) => {
  const item = trip.items?.find(i => i.name === name)
  if (!item) throw new Error(`No item "${name}" in ${trip.items?.map(i => i.name).join(', ')}`)
  return item
}
const names = (trip: TripDetail) => trip.items?.map(i => i.name).sort()
const detail = async (id: string) => must(await service.getTrip(HOME, id))
const lineFor = (trip: TripDetail, source: string) => trip.lines.find(l => l.sourceLine === source)!.id

const draftTacos: ClassifyLine = async () => ({
  kind: 'SIMPLE_MEAL', name: 'Taco night', servings: 2,
  ingredients: [{ name: 'taco shells', quantity: 6, unit: null, section: 'ASIAN_MEXICAN', optional: false }],
})

beforeEach(() => {
  db.reset()
  db.seed('household', { id: HOME })
  db.seed('household', { id: OTHER })
  seedRecipe('Beef Chili', [ing('ground beef', 1, 'lb'), ing('onion', 1)])
  seedRecipe('Lentil Soup', [ing('lentils', 2, 'cup'), ing('onion', 2)])
})

describe('review trips', () => {
  it('resolves lines, ticks default recurring buys and needs no AI', async () => {
    const milk = db.seed('recurringGroceryItem', { householdId: HOME, name: 'Milk' })
    db.seed('recurringGroceryItem', { householdId: HOME, name: 'Soap', defaultTicked: false })
    const trip = await pasteTrip('- Beef Chili\nMystery Dish')
    expect(trip.status).toBe('REVIEW')
    expect(trip.lines.map(l => [l.status, l.recipe?.name ?? null])).toEqual([['MATCHED', 'Beef Chili'], ['UNMATCHED', null]])
    expect(trip.recurringItems.filter(r => r.ticked).map(r => r.id)).toEqual([milk])
    expect(trip.canBuild).toBe(false)
    expect(trip.items).toBeNull()
  })

  it('never matches another household\'s recipe', async () => {
    seedRecipe('Secret Stew', [], { householdId: OTHER })
    expect((await pasteTrip('Secret Stew')).lines[0].status).toBe('UNMATCHED')
  })

  it('accepts a blank paste as a trip with no recipes, which builds a list without recipe items', async () => {
    db.seed('universalItem', { householdId: HOME, name: 'AA batteries' })
    const review = await pasteTrip(' \n-\n')
    expect(review.status).toBe('REVIEW')
    expect(review.lines).toEqual([])
    const built = must(await service.buildTrip(HOME, review.id, {}))
    expect(built.status).toBe('ACTIVE')
    expect(names(built)).toEqual(['AA batteries'])
  })

  it('still refuses to add blank text as lines', async () => {
    const review = await pasteTrip('')
    expect(await service.addLines(HOME, review.id, ' \n ')).toMatchObject({ ok: false, reason: 'validation' })
  })

  it('replaces the previous review trip, its lines and its list', async () => {
    const old = await pasteTrip('Beef Chili')
    const list = db.seed('groceryList', {})
    db.seed('groceryItem', { groceryListId: list, name: 'x' })
    db.set('shoppingTrip', old.id, { groceryListId: list })
    const fresh = await pasteTrip('Lentil Soup')
    expect(db.rows('shoppingTrip').map(t => t.id)).toEqual([fresh.id])
    expect(db.rows('tripRecipe').map(l => l.tripId)).toEqual([fresh.id])
    expect(db.rows('groceryList')).toEqual([])
    expect(db.rows('groceryItem')).toEqual([])
  })

  it('leaves another household\'s review trip and the active trip alone', async () => {
    const theirs = db.seed('shoppingTrip', { householdId: OTHER })
    const active = await activeTrip('Beef Chili')
    await pasteTrip('Lentil Soup')
    expect(db.rows('shoppingTrip').map(t => t.id)).toEqual(expect.arrayContaining([theirs, active.id]))
  })

  it('links a drafted meal to the saved meal of the same name', async () => {
    const saved = must(await service.createSimpleMeal(HOME, { name: 'Taco Night', ingredients: [ing('tortillas')] }))
    const trip = await pasteTrip('zzz qqq', { classify: draftTacos })
    expect(trip.lines[0]).toMatchObject({ simpleMeal: { id: saved.id }, draftSimpleMeal: null, isReady: true })
  })

  it('resolves open lines again and keeps finished picks', async () => {
    const trip = await pasteTrip('Beef Chili\nPad Thai')
    const picked = lineFor(trip, 'Beef Chili')
    must(await service.updateLine(HOME, trip.id, picked, { servings: 6 }))
    seedRecipe('Pad Thai', [ing('rice noodles')])
    const again = must(await service.resolveOpenLines(HOME, trip.id))
    expect(again.canBuild).toBe(true)
    expect(again.lines.find(l => l.id === picked)?.servings).toBe(6)
  })

  it('updates a line: pick, servings, URL, simple meal', async () => {
    const curry = seedRecipe('Green Curry', [])
    const trip = await pasteTrip('Mystery Dish')
    const line = trip.lines[0].id
    const update = (input: service.LineInput) => service.updateLine(HOME, trip.id, line, input)
    expect(must(await update({ sourceUrl: 'https://example.com/a' })).lines[0])
      .toMatchObject({ sourceUrl: 'https://example.com/a', status: 'UNMATCHED' })
    expect(must(await update({ recipeId: curry, servings: 4 })).lines[0])
      .toMatchObject({ kind: 'RECIPE', status: 'MATCHED', servings: 4, isReady: true })
    expect(must(await update({ simpleMeal: { name: 'Curry', ingredients: [ing('rice')] } })).lines[0])
      .toMatchObject({ kind: 'SIMPLE_MEAL', recipe: null, draftSimpleMeal: { name: 'Curry' } })
    for (const bad of [
      { servings: 0 }, { sourceUrl: 'javascript:alert(1)' }, { recipeId: curry, simpleMealId: 'x' },
      { simpleMeal: { name: 'Empty', ingredients: [] } },
    ]) expect(await update(bad)).toMatchObject({ reason: 'validation' })
  })

  it('does not let a drafted meal overwrite an unrelated saved one', async () => {
    must(await service.createSimpleMeal(HOME, { name: 'Tacos', ingredients: [ing('tortillas')] }))
    const trip = await pasteTrip('Mystery Dish')
    expect(await service.updateLine(HOME, trip.id, trip.lines[0].id, {
      simpleMeal: { name: 'tacos', ingredients: [ing('beef')] },
    })).toMatchObject({ reason: 'validation' })
  })

  it('treats drafts of one name as one meal', async () => {
    let quantity = 5
    const classify: ClassifyLine = async () => ({
      kind: 'SIMPLE_MEAL', name: quantity++ === 5 ? 'Taco night' : 'taco night', servings: 2,
      ingredients: [{ name: 'taco shells', quantity, unit: null, section: 'ASIAN_MEXICAN', optional: false }],
    })
    const pasted = await pasteTrip('zzz qqq\nyyy vvv', { classify })
    expect(pasted.lines.map(l => l.draftSimpleMeal?.ingredients[0].quantity)).toEqual([6, 6])
    const trip = must(await service.addLines(HOME, pasted.id, 'xxx www', { classify }))
    expect(trip.lines[2].draftSimpleMeal?.ingredients[0].quantity).toBe(6)

    const simpleMeal = { name: 'Taco Night', ingredients: [ing('tortillas', 10)] }
    const edited = must(await service.updateLine(HOME, trip.id, trip.lines[0].id, { simpleMeal }))
    for (const line of edited.lines) {
      expect(line.draftSimpleMeal).toMatchObject({ name: 'Taco Night', ingredients: [{ name: 'tortillas', quantity: 10 }] })
    }

    const built = must(await service.buildTrip(HOME, trip.id))
    const meals = await service.listSimpleMeals(HOME)
    expect(meals).toMatchObject([{ name: 'Taco Night', ingredients: [{ name: 'tortillas' }] }])
    expect(built.lines.map(l => l.simpleMeal?.id)).toEqual([meals[0].id, meals[0].id, meals[0].id])
    expect(built.items).toMatchObject([{ name: 'tortillas', quantity: 30 }])
  })

  it('refuses a new trip with a reversed date range', async () => {
    expect(await service.createReviewTrip(HOME, {
      text: 'Beef Chili', startDate: new Date('2027-01-02'), endDate: new Date('2027-01-01'),
    })).toMatchObject({ ok: false, reason: 'validation' })
    expect(db.rows('shoppingTrip')).toEqual([])
  })

  it('updates trip details and refuses a reversed date range', async () => {
    const trip = await pasteTrip('Beef Chili')
    const startDate = new Date('2027-01-02')
    expect(must(await service.updateTrip(HOME, trip.id, { label: ' Week 1 ', startDate }))).toMatchObject({ label: 'Week 1', startDate })
    expect(await service.updateTrip(HOME, trip.id, { endDate: new Date('2027-01-01') })).toMatchObject({ reason: 'validation' })
  })
})

describe('build', () => {
  it('is refused with unresolved lines', async () => {
    const trip = await pasteTrip('Beef Chili\nMystery Dish')
    const unresolved = lineFor(trip, 'Mystery Dish')
    expect(await service.buildTrip(HOME, trip.id)).toMatchObject({ reason: 'not_buildable', lineIds: [unresolved] })
    expect(db.rows('groceryList')).toEqual([])
  })

  it('without lines makes a list of ticked recurring buys and unbought universal items', async () => {
    const eggs = db.seed('recurringGroceryItem', { householdId: HOME, name: 'Eggs' })
    db.seed('recurringGroceryItem', { householdId: HOME, name: 'Milk' })
    must(await service.createUniversalItem(HOME, { name: 'Foil' }))
    const tape = must(await service.createUniversalItem(HOME, { name: 'Tape' }))
    must(await service.updateUniversalItem(HOME, tape.id, { isBought: true }))
    const trip = await pasteTrip('Mystery Dish')
    expect(must(await service.removeLine(HOME, trip.id, trip.lines[0].id)).canBuild).toBe(true)
    const built = must(await service.buildTrip(HOME, trip.id, { recurringItemIds: [eggs] }))
    expect(built.status).toBe('ACTIVE')
    expect(names(built)).toEqual(['Eggs', 'Foil'])
  })

  it('merges, scales and applies the household\'s staples, synonyms and sections', async () => {
    db.seed('pantryStaple', { householdId: HOME, ingredientName: 'lentils' })
    db.seed('pantryStaple', { householdId: HOME, ingredientName: 'ground beef', mode: 'CHECK_FIRST' })
    db.seed('pantryStaple', { householdId: OTHER, ingredientName: 'onion' })
    db.seed('grocerySectionOverride', { householdId: HOME, ingredientName: 'onion', section: 'DELI_CHEESE' })
    const trip = await pasteTrip('Beef Chili\nLentil Soup')
    must(await service.updateLine(HOME, trip.id, lineFor(trip, 'Beef Chili'), { servings: 4 }))
    const built = must(await service.buildTrip(HOME, trip.id))
    expect(built.status).toBe('ACTIVE')
    expect(itemNamed(built, 'onion')).toMatchObject({
      quantity: 4, section: 'DELI_CHEESE', isStaple: false, mealNames: ['Beef Chili', 'Lentil Soup'],
    })
    expect(itemNamed(built, 'ground beef')).toMatchObject({ quantity: 2, stockCheck: 'PENDING' })
    expect(itemNamed(built, 'lentils').isStaple).toBe(true)
  })

  it('asks before finishing the active trip, then does everything at once', async () => {
    const first = await activeTrip('Beef Chili')
    const milk = db.seed('recurringGroceryItem', { householdId: HOME, name: 'Milk' })
    const eggs = db.seed('recurringGroceryItem', { householdId: HOME, name: 'Eggs' })
    const theirs = db.seed('recurringGroceryItem', { householdId: OTHER, name: 'Beer' })
    const second = await pasteTrip('zzz qqq', { classify: draftTacos })

    expect(await service.buildTrip(HOME, second.id)).toMatchObject({
      reason: 'needs_confirmation', activeTrip: { id: first.id },
    })
    expect((await detail(first.id)).status).toBe('ACTIVE')
    expect(db.rows('simpleMeal')).toEqual([])

    const built = must(await service.buildTrip(HOME, second.id, {
      confirmFinishActive: true, recurringItemIds: [eggs, theirs],
    }))
    expect(await detail(first.id)).toMatchObject({ status: 'FINISHED', finishedAt: expect.any(Date) })
    expect(built.lines[0]).toMatchObject({ simpleMeal: { name: 'Taco night' }, draftSimpleMeal: null })
    expect(db.rows('simpleMeal')).toMatchObject([{ householdId: HOME, normalizedName: 'taco night' }])
    expect(db.rows('shoppingTrip', { id: second.id })[0].recurringItemIds).toEqual([eggs])
    expect(milk).not.toBe(eggs)
    expect(names(built)).toEqual(['Eggs', 'taco shells'])
  })

  it('checks for an active trip inside the transaction', async () => {
    const trip = await pasteTrip('Beef Chili')
    db.hooks.beforeTransaction = () => {
      db.hooks.beforeTransaction = undefined
      db.seed('shoppingTrip', { householdId: HOME, status: 'ACTIVE', label: 'Sneaky' })
    }
    expect(await service.buildTrip(HOME, trip.id)).toMatchObject({
      reason: 'needs_confirmation', activeTrip: { label: 'Sneaky' },
    })
    expect(db.rows('shoppingTrip', { status: 'ACTIVE' })).toHaveLength(1)
    expect(db.rows('groceryList')).toEqual([])
  })

  it('cannot run twice', async () => {
    const trip = await activeTrip('Beef Chili')
    expect(await service.buildTrip(HOME, trip.id)).toMatchObject({ reason: 'wrong_status' })
  })
})

describe('ingredient cache', () => {
  const raw = [{ name: '1 lb salmon' }]
  const buildSalmon = async (aiNormalize?: AiNormalize) => {
    const id = seedRecipe('Baked Salmon', raw, { source: 'PAPRIKA' })
    const trip = await pasteTrip('Baked Salmon')
    return { id, trip: must(await service.buildTrip(HOME, trip.id, {}, { aiNormalize })) }
  }

  it('does not store a parser fallback for raw lines', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    const { trip } = await buildSalmon(async () => { throw new Error('AI is down') })
    expect(itemNamed(trip, 'salmon')).toMatchObject({ quantity: 1, unit: 'lb' })
    expect(db.rows('recipeIngredientCache')).toEqual([])
  })

  it('stores an AI result and uses it until the recipe changes', async () => {
    const aiNormalize = vi.fn<AiNormalize>(async () => [
      { name: 'salmon fillet', quantity: 1, unit: 'lb', section: 'FROZEN_FISH', optional: false },
    ])
    const { id, trip } = await buildSalmon(aiNormalize)
    expect(db.rows('recipeIngredientCache')).toMatchObject([{ recipeId: id, contentHash: contentHash(raw) }])
    must(await service.rebuildList(HOME, trip.id, { aiNormalize }))
    expect(aiNormalize).toHaveBeenCalledTimes(1)
    db.set('recipe', id, { ingredients: [{ name: '2 lb salmon' }] })
    must(await service.rebuildList(HOME, trip.id, { aiNormalize }))
    expect(aiNormalize).toHaveBeenCalledTimes(2)
  })

  it('keeps item names, check-offs and edits when the AI works again after a failed build', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    const id = seedRecipe('Baked Salmon', [{ name: '2 wild salmon fillets' }], { source: 'PAPRIKA', yieldText: 'Serves 2' })
    const review = await pasteTrip('Baked Salmon')
    const trip = must(await service.buildTrip(HOME, review.id, {}, {
      aiNormalize: async () => { throw new Error('AI is down') },
    }))
    const row = itemNamed(trip, 'wild salmon fillets')
    must(await service.updateItem(HOME, trip.id, row.id, { isChecked: true }, USER))

    const aiNormalize = vi.fn<AiNormalize>(async () => [
      { name: 'salmon', quantity: 2, unit: null, section: 'FROZEN_FISH', optional: false },
    ])
    const change = async (input: service.LineInput) =>
      must(await service.updateLine(HOME, trip.id, trip.lines[0].id, input, { aiNormalize }))
    expect((await change({ servings: 4 })).items).toMatchObject([
      { id: row.id, name: 'wild salmon fillets', quantity: 2, needsMore: true, isChecked: true, checkedByUserId: USER },
    ])
    expect(aiNormalize).not.toHaveBeenCalled()

    // Another trip's result in the household cache doesn't change this trip either.
    db.seed('recipeIngredientCache', {
      recipeId: id, contentHash: contentHash([{ name: '2 wild salmon fillets' }]),
      items: [{ name: 'salmon', quantity: 2 }],
    })
    expect(names(await change({ servings: 2 }))).toEqual(['wild salmon fillets'])

    // A changed recipe is normalized again, once. Another name for the same food finds the bought item.
    db.set('recipe', id, { ingredients: [{ name: '3 salmon fillets' }] })
    const after = await change({ servings: 4 })
    expect(after.items).toMatchObject([{ id: row.id, name: 'salmon', isChecked: true, noLongerNeeded: false }])
    await change({ servings: 2 })
    expect(aiNormalize).toHaveBeenCalledTimes(1)
  })

  it('stores the parser result of a structured recipe', async () => {
    await activeTrip('Beef Chili')
    expect(db.rows('recipeIngredientCache')).toHaveLength(1)
  })
})

describe('rebuild', () => {
  it('keeps what the user did when a recipe is removed', async () => {
    seedRecipe('Rice Bowl', [ing('rice', 1, 'cup'), ing('avocado', 1), ing('lime', 1), ing('milk', 1, 'cup')])
    const milk = db.seed('recurringGroceryItem', { householdId: HOME, name: 'milk', quantity: 2, unit: 'cup' })
    const universal = must(await service.createUniversalItem(HOME, { name: 'Foil' }))
    const trip = await activeTrip('Rice Bowl\nLentil Soup', { recurringItemIds: [milk] })
    const edit = async (name: string, input: service.ItemInput) =>
      must(await service.updateItem(HOME, trip.id, itemNamed(trip, name).id, input, USER))

    expect(itemNamed(trip, 'milk').quantity).toBe(3)
    await edit('rice', { isChecked: true, quantity: 5 })
    await edit('avocado', { name: 'Ripe avocados', section: 'OTHER' })
    await edit('lime', { isHidden: true })
    must(await service.addItem(HOME, trip.id, { name: 'Candles' }))

    const after = must(await service.removeLine(HOME, trip.id, lineFor(trip, 'Lentil Soup')))
    expect(names(after)).toEqual(['Candles', 'Foil', 'Ripe avocados', 'lime', 'milk', 'rice'])
    expect(itemNamed(after, 'rice')).toMatchObject({ isChecked: true, checkedByUserId: USER, quantity: 5 })
    expect(itemNamed(after, 'Ripe avocados').section).toBe('OTHER')
    expect(itemNamed(after, 'lime').isHidden).toBe(true)
    expect(itemNamed(after, 'Foil').universalItemId).toBe(universal.id)

    const last = must(await service.removeLine(HOME, trip.id, lineFor(trip, 'Rice Bowl')))
    // Rice was checked off, so it stays; the edited avocados and hidden lime go.
    expect(names(last)).toEqual(['Candles', 'Foil', 'milk', 'rice'])
    expect(itemNamed(last, 'rice')).toMatchObject({ isChecked: true, quantity: 5, noLongerNeeded: true, mealNames: [] })
    expect(itemNamed(last, 'milk')).toMatchObject({ origin: 'RECURRING', quantity: 2, unit: 'cup' })
  })

  describe('when the need for a handled item rises', () => {
    const setup = async (input: service.ItemInput) => {
      const trip = await activeTrip('Beef Chili')
      const id = itemNamed(trip, 'ground beef').id
      const update = async (change: service.ItemInput) => must(await service.updateItem(HOME, trip.id, id, change, USER))
      await update(input)
      const serve = async (servings: number) =>
        itemNamed(must(await service.updateLine(HOME, trip.id, trip.lines[0].id, { servings })), 'ground beef')
      return { update, serve }
    }

    it('marks a checked item until it is checked or unchecked again', async () => {
      const { update, serve } = await setup({ isChecked: true })
      const marked = { isChecked: true, quantity: 1, derivedQuantity: 2, needsMore: true }
      expect(await serve(4)).toMatchObject(marked)
      expect(await update({ name: 'ground beef', section: 'MEAT_POULTRY' })).toMatchObject(marked)
      // Back on the list to buy, it asks for the amount needed now.
      expect(await update({ isChecked: false })).toMatchObject({ needsMore: false, quantity: 2, userEditedQuantity: false })
      await update({ isChecked: true })
      expect((await serve(6)).needsMore).toBe(true)
      expect(await update({ isChecked: true })).toMatchObject({ isChecked: true, needsMore: false, quantity: 3 })
    })

    it('marks an amount-edited item until the amount is edited again', async () => {
      const { update, serve } = await setup({ quantity: 1.5 })
      expect(await serve(4)).toMatchObject({ quantity: 1.5, derivedQuantity: 2, needsMore: true })
      expect(await update({ quantity: 6 })).toMatchObject({ quantity: 6, needsMore: false, userEditedQuantity: true })
      expect(await serve(4)).toMatchObject({ quantity: 6, needsMore: false })
    })

    it('does not mark an item whose edited amount is enough', async () => {
      const { serve } = await setup({ quantity: 5 })
      expect(await serve(4)).toMatchObject({ quantity: 5, derivedQuantity: 2, needsMore: false })
    })

    it('marks an item the user has, until a new stock decision', async () => {
      db.seed('pantryStaple', { householdId: HOME, ingredientName: 'ground beef', mode: 'CHECK_FIRST' })
      const { update, serve } = await setup({ stockCheck: 'HAVE' })
      expect(await serve(4)).toMatchObject({ stockCheck: 'HAVE', quantity: 1, needsMore: true })
      expect(await update({ stockCheck: 'NEED' })).toMatchObject({ stockCheck: 'NEED', quantity: 2, needsMore: false })
    })

    it('does not mark an untouched item', async () => {
      const { serve } = await setup({})
      expect(await serve(4)).toMatchObject({ quantity: 2, derivedQuantity: 2, needsMore: false })
    })
  })

  it('takes a bought item back into use when its need returns', async () => {
    const trip = await activeTrip('Beef Chili\nLentil Soup')
    const row = itemNamed(trip, 'ground beef')
    must(await service.updateItem(HOME, trip.id, row.id, { isChecked: true }, USER))
    const removed = must(await service.removeLine(HOME, trip.id, lineFor(trip, 'Beef Chili')))
    expect(itemNamed(removed, 'ground beef')).toMatchObject({ id: row.id, noLongerNeeded: true })
    const back = must(await service.addLines(HOME, trip.id, 'Beef Chili'))
    expect(itemNamed(back, 'ground beef')).toMatchObject({
      id: row.id, isChecked: true, noLongerNeeded: false, needsMore: false, mealNames: ['Beef Chili'],
    })
  })

  it('follows added lines and servings on an active trip', async () => {
    const trip = await activeTrip('Beef Chili')
    const more = must(await service.addLines(HOME, trip.id, 'Lentil Soup\nMystery Dish'))
    expect(more.lines.map(l => l.position)).toEqual([0, 1, 2])
    expect(itemNamed(more, 'onion').quantity).toBe(3)
    const scaled = must(await service.updateLine(HOME, trip.id, lineFor(more, 'Lentil Soup'), { servings: 4 }))
    expect(itemNamed(scaled, 'onion').quantity).toBe(5)
  })

  it('saves a simple meal added to an active trip and lists its ingredients', async () => {
    const trip = await activeTrip('Beef Chili')
    const more = must(await service.addLines(HOME, trip.id, 'zzz qqq', { classify: draftTacos }))
    expect(names(more)).toContain('taco shells')
    expect(more.lines[1].simpleMeal?.name).toBe('Taco night')
    expect(await service.deleteSimpleMeal(HOME, more.lines[1].simpleMeal!.id)).toMatchObject({ reason: 'validation' })
  })
})

describe('list items', () => {
  it('checks a universal item as bought, and reverses it', async () => {
    const foil = must(await service.createUniversalItem(HOME, { name: 'Foil' }))
    const trip = await activeTrip('Beef Chili')
    const row = itemNamed(trip, 'Foil').id
    const checked = must(await service.updateItem(HOME, trip.id, row, { isChecked: true }, USER))
    expect(checked).toMatchObject({ isChecked: true, checkedByUserId: USER })
    expect(db.rows('universalItem', { id: foil.id })[0]).toMatchObject({ boughtAt: expect.any(Date), boughtOnTripId: trip.id })
    // A second shopper's repeated check-off changes nothing.
    expect(must(await service.updateItem(HOME, trip.id, row, { isChecked: true }, 'user-2')).checkedByUserId).toBe(USER)
    expect(must(await service.updateItem(HOME, trip.id, row, { isChecked: false }, USER)))
      .toMatchObject({ isChecked: false, checkedByUserId: null })
    expect(db.rows('universalItem', { id: foil.id })[0]).toMatchObject({ boughtAt: null, boughtOnTripId: null })
  })

  it('turns a manual item into a universal one', async () => {
    const trip = await activeTrip('Beef Chili')
    const item = must(await service.addItem(HOME, trip.id, { name: 'Light bulbs', quantity: 2 }))
    const kept = must(await service.updateItem(HOME, trip.id, item.id, { keepUntilBought: true }, USER))
    expect(kept.origin).toBe('UNIVERSAL')
    expect(await service.listUniversalItems(HOME)).toMatchObject([{ id: kept.universalItemId, name: 'Light bulbs', quantity: 2 }])
    expect(await service.updateItem(HOME, trip.id, itemNamed(trip, 'onion').id, { keepUntilBought: true }, USER))
      .toMatchObject({ reason: 'validation' })
  })

  it('remembers a moved section under the ingredient\'s own name', async () => {
    const trip = await activeTrip('Beef Chili')
    const onion = itemNamed(trip, 'onion').id
    must(await service.updateItem(HOME, trip.id, onion, { name: 'Vidalias' }, USER))
    const moved = must(await service.updateItem(HOME, trip.id, onion, { section: 'FROZEN' }, USER))
    expect(moved).toMatchObject({ userEditedName: true, userMovedSection: true, userEditedQuantity: false })
    expect(db.rows('grocerySectionOverride')).toMatchObject([{ householdId: HOME, ingredientName: 'onion', section: 'FROZEN' }])
    expect(must(await service.addItem(HOME, trip.id, { name: 'Onions' })).section).toBe('FROZEN')
  })

  it('hides an item, always when asked', async () => {
    const trip = await activeTrip('Beef Chili')
    const input = { isHidden: true, alwaysHide: true }
    expect(must(await service.updateItem(HOME, trip.id, itemNamed(trip, 'onion').id, input, USER)).isHidden).toBe(true)
    expect(db.rows('pantryStaple')).toMatchObject([{ householdId: HOME, ingredientName: 'onion', mode: 'ALWAYS_HAVE' }])
  })

  it('records a stock decision that a rebuild keeps', async () => {
    db.seed('pantryStaple', { householdId: HOME, ingredientName: 'onion', mode: 'CHECK_FIRST' })
    const trip = await activeTrip('Beef Chili')
    must(await service.updateItem(HOME, trip.id, itemNamed(trip, 'onion').id, { stockCheck: 'NEED' }, USER))
    expect(itemNamed(must(await service.rebuildList(HOME, trip.id)), 'onion').stockCheck).toBe('NEED')
    expect(await service.updateItem(HOME, trip.id, itemNamed(trip, 'ground beef').id, { stockCheck: 'HAVE' }, USER))
      .toMatchObject({ reason: 'validation' })
  })

  it('deletes manual items and hides the others', async () => {
    const trip = await activeTrip('Beef Chili')
    const manual = must(await service.addItem(HOME, trip.id, { name: 'Candles' }))
    expect(must(await service.removeItem(HOME, trip.id, manual.id))).toEqual({ deleted: true })
    expect(must(await service.removeItem(HOME, trip.id, itemNamed(trip, 'onion').id))).toEqual({ deleted: false })
    const after = await detail(trip.id)
    expect(names(after)).toEqual(['ground beef', 'onion'])
    expect(itemNamed(after, 'onion').isHidden).toBe(true)
  })

  it('refuses unusable names and amounts', async () => {
    const trip = await activeTrip('Beef Chili')
    expect(await service.addItem(HOME, trip.id, { name: '  ' })).toMatchObject({ reason: 'validation' })
    expect(await service.updateItem(HOME, trip.id, trip.items![0].id, { quantity: -1 }, USER)).toMatchObject({ reason: 'validation' })
  })
})

describe('changes sent again or late', () => {
  const MINUTE = 60_000
  const late = (id: string, ageMs: number, seen?: service.SeenItem) => ({ id, ageMs, isLate: true, seen })

  it('adds an item once, however often it is sent', async () => {
    const trip = await activeTrip('Beef Chili')
    const first = must(await service.addItem(HOME, trip.id, { name: 'Candles' }, { id: 'change-1' }))
    const again = must(await service.addItem(HOME, trip.id, { name: 'Candles' }, late('change-1', MINUTE)))
    expect(again.id).toBe(first.id)
    // Another item of the same name is a change of its own.
    must(await service.addItem(HOME, trip.id, { name: 'Candles' }, { id: 'change-2' }))
    expect(db.rows('groceryItem', { name: 'Candles' })).toHaveLength(2)
  })

  it('recognizes a saved change after the trip was finished, and refuses a new one', async () => {
    const trip = await activeTrip('Beef Chili')
    const added = must(await service.addItem(HOME, trip.id, { name: 'Candles' }, { id: 'change-1' }))
    must(await service.finishTrip(HOME, trip.id))
    expect(must(await service.addItem(HOME, trip.id, { name: 'Candles' }, late('change-1', MINUTE))).id).toBe(added.id)
    expect(await service.addItem(HOME, trip.id, { name: 'Foil' }, late('change-2', MINUTE))).toMatchObject({ reason: 'wrong_status' })
  })

  it('does not repeat a check-off that was undone since', async () => {
    const trip = await activeTrip('Beef Chili')
    const onion = itemNamed(trip, 'onion').id
    must(await service.updateItem(HOME, trip.id, onion, { isChecked: true }, USER, { id: 'change-1' }))
    must(await service.updateItem(HOME, trip.id, onion, { isChecked: false }, 'user-2'))
    expect(must(await service.updateItem(HOME, trip.id, onion, { isChecked: true }, USER, late('change-1', 0))).isChecked).toBe(false)
  })

  it('lets the last check or uncheck win, whichever arrives last', async () => {
    const trip = await activeTrip('Beef Chili')
    const [onion, beef] = [itemNamed(trip, 'onion').id, itemNamed(trip, 'ground beef').id]
    const check = (id: string, isChecked: boolean, sent?: service.SentChange) =>
      service.updateItem(HOME, trip.id, id, { isChecked }, USER, sent)

    // The other shopper checked it after this one had unchecked it offline.
    must(await check(onion, true))
    expect(must(await check(onion, false, late('change-1', MINUTE))).isChecked).toBe(true)
    // Checked long ago, unchecked offline a minute ago.
    must(await check(beef, true, late('change-2', 10 * MINUTE)))
    expect(must(await check(beef, false, late('change-3', MINUTE))).isChecked).toBe(false)
    // An older one that arrives even later changes nothing.
    expect(must(await check(beef, true, late('change-4', 5 * MINUTE)))).toMatchObject({ isChecked: false, checkedByUserId: null })
  })

  it('takes the checks of one device in the order they arrive, however long each was on its way', async () => {
    const trip = await activeTrip('Beef Chili')
    const onion = itemNamed(trip, 'onion').id
    const check = (isChecked: boolean, id: string, ageMs: number, device: string) =>
      service.updateItem(HOME, trip.id, onion, { isChecked }, USER, { id, ageMs, device })
    must(await check(true, 'change-1', 0, 'phone-one'))
    expect(must(await check(false, 'change-2', MINUTE, 'phone-one'))).toMatchObject({ isChecked: false, checkChangedOn: 'phone-one' })
    // From another device the older one is left out.
    must(await check(true, 'change-3', 0, 'phone-one'))
    expect(must(await check(false, 'change-4', MINUTE, 'phone-two')).isChecked).toBe(true)
  })

  it('stores an added item under the id of the change', async () => {
    const trip = await activeTrip('Beef Chili')
    expect(must(await service.addItem(HOME, trip.id, { name: 'Candles' }, { id: 'change-1' })).id).toBe('change-1')
    expect(must(await service.updateItem(HOME, trip.id, 'change-1', { quantity: 2 }, USER, late('change-2', MINUTE))).quantity).toBe(2)
  })

  it('does not mark a universal item as bought by an overtaken check-off', async () => {
    const foil = must(await service.createUniversalItem(HOME, { name: 'Foil' }))
    const trip = await activeTrip('Beef Chili')
    const row = itemNamed(trip, 'Foil').id
    must(await service.updateUniversalItem(HOME, foil.id, { isBought: true }))
    must(await service.updateUniversalItem(HOME, foil.id, { isBought: false }))
    must(await service.updateItem(HOME, trip.id, row, { isChecked: true }, USER, late('change-1', MINUTE)))
    expect(db.rows('universalItem', { id: foil.id })[0].boughtAt).toBeNull()
  })

  it('refuses a late change to an item that was deleted or hidden, but not a prompt one', async () => {
    const trip = await activeTrip('Beef Chili')
    const manual = must(await service.addItem(HOME, trip.id, { name: 'Candles' })).id
    const onion = itemNamed(trip, 'onion').id
    must(await service.removeItem(HOME, trip.id, manual))
    must(await service.updateItem(HOME, trip.id, onion, { isHidden: true }, 'user-2'))
    expect(await service.updateItem(HOME, trip.id, manual, { quantity: 2 }, USER, late('change-1', MINUTE)))
      .toMatchObject({ reason: 'not_found' })
    expect(await service.updateItem(HOME, trip.id, onion, { quantity: 2 }, USER, late('change-2', MINUTE)))
      .toMatchObject({ reason: 'not_found' })
    expect(db.rows('groceryItem', { id: onion })[0].quantity).toBe(1)
    must(await service.updateItem(HOME, trip.id, onion, { quantity: 2 }, USER, { id: 'change-3' }))
    must(await service.updateItem(HOME, trip.id, onion, { isHidden: false }, USER, late('change-4', MINUTE)))
  })

  it('keeps the other shopper\'s edit of the same field, and takes edits of different fields', async () => {
    const trip = await activeTrip('Beef Chili')
    const beef = itemNamed(trip, 'ground beef').id
    const edit = (change: service.ItemInput, sent?: service.SentChange) =>
      service.updateItem(HOME, trip.id, beef, change, USER, sent)
    const seen = { quantity: 1, unit: 'lb' }
    must(await edit({ quantity: 3, unit: 'lb' }))

    expect(await edit({ quantity: 2, unit: 'lb' }, late('change-1', MINUTE, seen))).toMatchObject({ reason: 'changed_elsewhere' })
    expect(db.rows('groceryItem', { id: beef })[0].quantity).toBe(3)
    // Both wanted the same.
    must(await edit({ quantity: 3, unit: 'lb' }, late('change-2', MINUTE, seen)))
    must(await edit({ name: 'Minced beef' }, late('change-3', MINUTE, { name: 'ground beef' })))
    // Edited twice while offline: the second one saw the first, as it was typed.
    must(await edit({ quantity: 4, unit: 'Pounds' }, late('change-4', MINUTE, { quantity: 3, unit: 'lb' })))
    must(await edit({ quantity: 5, unit: 'lb' }, late('change-5', MINUTE, { quantity: 4, unit: 'Pounds' })))
    expect(db.rows('groceryItem', { id: beef })[0]).toMatchObject({ name: 'Minced beef', quantity: 5 })
  })

  it('keeps change ids of households apart', async () => {
    const trip = await activeTrip('Beef Chili')
    must(await service.addItem(HOME, trip.id, { name: 'Candles' }, { id: 'change-1' }))
    expect(await service.addItem(OTHER, trip.id, { name: 'Candles' }, { id: 'change-1' })).toMatchObject({ reason: 'not_found' })
  })
})

describe('finish and reopen', () => {
  it('carries only unbought universal items to the next trip', async () => {
    const eggs = db.seed('recurringGroceryItem', { householdId: HOME, name: 'Eggs' })
    must(await service.createUniversalItem(HOME, { name: 'Foil' }))
    must(await service.createUniversalItem(HOME, { name: 'Tape' }))
    const first = await activeTrip('Beef Chili', { recurringItemIds: [] })
    must(await service.addItem(HOME, first.id, { name: 'Candles' }))
    must(await service.updateItem(HOME, first.id, itemNamed(first, 'Tape').id, { isChecked: true }, USER))
    expect(must(await service.finishTrip(HOME, first.id)).status).toBe('FINISHED')
    expect((await service.listUniversalItems(HOME)).map(i => i.name)).toEqual(['Foil'])

    const second = await activeTrip('Lentil Soup', { recurringItemIds: [eggs] })
    expect(names(second)).toEqual(['Eggs', 'Foil', 'lentils', 'onion'])
  })

  it('makes a finished trip read-only', async () => {
    const trip = await activeTrip('Beef Chili')
    must(await service.finishTrip(HOME, trip.id))
    const item = trip.items![0].id
    const line = trip.lines[0].id
    for (const result of [
      await service.finishTrip(HOME, trip.id),
      await service.updateTrip(HOME, trip.id, { label: 'x' }),
      await service.addItem(HOME, trip.id, { name: 'x' }),
      await service.updateItem(HOME, trip.id, item, { isChecked: true }, USER),
      await service.removeItem(HOME, trip.id, item),
      await service.updateLine(HOME, trip.id, line, { servings: 3 }),
      await service.addLines(HOME, trip.id, 'Lentil Soup'),
      await service.removeLine(HOME, trip.id, line),
      await service.resolveOpenLines(HOME, trip.id),
      await service.rebuildList(HOME, trip.id),
    ]) expect(result).toMatchObject({ ok: false, reason: 'wrong_status' })
  })

  it('refuses to reopen while a trip is active, then updates universal rows', async () => {
    must(await service.createUniversalItem(HOME, { name: 'Foil' }))
    const first = await activeTrip('Beef Chili')
    const second = must(await service.buildTrip(HOME, (await pasteTrip('Lentil Soup')).id, { confirmFinishActive: true }))
    expect(await service.reopenTrip(HOME, first.id)).toMatchObject({ reason: 'reopen_refused' })

    must(await service.updateItem(HOME, second.id, itemNamed(second, 'Foil').id, { isChecked: true }, USER))
    must(await service.createUniversalItem(HOME, { name: 'Tape' }))
    must(await service.finishTrip(HOME, second.id))
    const reopened = must(await service.reopenTrip(HOME, first.id))
    expect(reopened).toMatchObject({ status: 'ACTIVE', finishedAt: null })
    // Foil was bought on the second trip; Tape is still wanted.
    expect(names(reopened)).toEqual(['Tape', 'ground beef', 'onion'])
  })
})

describe('universal items, simple meals and section order', () => {
  it('mirrors universal items on the active trip', async () => {
    const trip = await activeTrip('Beef Chili')
    const foil = must(await service.createUniversalItem(HOME, { name: 'Foil' }))
    expect(names(await detail(trip.id))).toContain('Foil')
    must(await service.updateUniversalItem(HOME, foil.id, { quantity: 2, isBought: true }))
    expect(itemNamed(await detail(trip.id), 'Foil')).toMatchObject({ quantity: 2, isChecked: true })
    must(await service.updateUniversalItem(HOME, foil.id, { isBought: false }))
    must(await service.updateItem(HOME, trip.id, itemNamed(await detail(trip.id), 'Foil').id, { name: 'Tin foil' }, USER))
    expect((await service.listUniversalItems(HOME))[0].name).toBe('Tin foil')
    must(await service.deleteUniversalItem(HOME, foil.id))
    expect(names(await detail(trip.id))).toEqual(['ground beef', 'onion'])
  })

  it('manages simple meals with unique names', async () => {
    const meal = must(await service.createSimpleMeal(HOME, { name: 'Tacos', ingredients: [{ name: 'broccoli' }] }))
    expect(meal).toMatchObject({ servings: 2, ingredients: [{ name: 'broccoli', section: 'PRODUCE', optional: false }] })
    expect(await service.createSimpleMeal(HOME, { name: 'tacos', ingredients: [ing('x')] })).toMatchObject({ reason: 'validation' })
    expect(must(await service.updateSimpleMeal(HOME, meal.id, { name: 'Tacos!', servings: 4 }))).toMatchObject({ name: 'Tacos!', servings: 4 })
    must(await service.deleteSimpleMeal(HOME, meal.id))
    expect(await service.listSimpleMeals(HOME)).toEqual([])
  })

  it('stores a section order and fills in the rest', async () => {
    const order = must(await service.setSectionOrder(HOME, ['PRODUCE', 'FROZEN', 'PRODUCE']))
    expect(order.slice(0, 3)).toEqual(['PRODUCE', 'FROZEN', 'BREAD_BAKERY'])
    expect(await service.getSectionOrder(HOME)).toEqual(order)
    expect((await service.getSectionOrder(OTHER))[0]).toBe('BREAD_BAKERY')
  })
})

describe('lists and snapshot', () => {
  it('lists trips by status', async () => {
    const first = await activeTrip('Beef Chili')
    must(await service.finishTrip(HOME, first.id))
    const second = await activeTrip('Lentil Soup')
    const third = await pasteTrip('Mystery Dish')
    expect(await service.listTrips(HOME)).toMatchObject({
      active: { id: second.id }, review: { id: third.id, mealNames: ['Mystery Dish'] },
      history: [{ id: first.id, mealNames: ['Beef Chili'] }],
    })
  })

  it('reports changes of every kind, and nothing otherwise', async () => {
    const foil = must(await service.createUniversalItem(HOME, { name: 'Foil' }))
    const trip = await activeTrip('Beef Chili\nLentil Soup')
    const manual = must(await service.addItem(HOME, trip.id, { name: 'Candles' }))
    let { version } = await service.getActiveTripSnapshot(HOME)
    const unchanged = async () => expect(await service.getActiveTripSnapshot(HOME, version)).toEqual({ changed: false, version })
    await unchanged()

    const changes: (() => Promise<Result<unknown>>)[] = [
      () => service.updateItem(HOME, trip.id, trip.items![0].id, { isChecked: true }, USER),
      () => service.removeItem(HOME, trip.id, manual.id),
      () => service.updateTrip(HOME, trip.id, { label: 'New' }),
      () => service.removeLine(HOME, trip.id, trip.lines[1].id),
      () => service.updateUniversalItem(HOME, foil.id, { quantity: 3 }),
      () => service.deleteUniversalItem(HOME, foil.id),
    ]
    for (const change of changes) {
      must(await change())
      const snapshot = await service.getActiveTripSnapshot(HOME, version)
      expect(snapshot).toMatchObject({ changed: true, trip: { id: trip.id } })
      version = snapshot.version
      await unchanged()
    }

    must(await service.finishTrip(HOME, trip.id))
    expect(await service.getActiveTripSnapshot(HOME, version)).toMatchObject({ changed: true, trip: null })
  })

  it('reports a deleted universal item when no trip is active', async () => {
    const foil = must(await service.createUniversalItem(HOME, { name: 'Foil' }))
    must(await service.createUniversalItem(HOME, { name: 'Tape' }))
    const { version } = await service.getActiveTripSnapshot(HOME)
    must(await service.deleteUniversalItem(HOME, foil.id))
    expect(await service.getActiveTripSnapshot(HOME, version)).toMatchObject({ changed: true, trip: null })
  })

  it('is empty for a household without trips', async () => {
    await activeTrip('Beef Chili')
    expect(await service.getActiveTripSnapshot(OTHER)).toMatchObject({ changed: true, trip: null })
  })
})

describe('household scoping', () => {
  it('reports everything of another household as not found, and changes nothing', async () => {
    const foil = must(await service.createUniversalItem(HOME, { name: 'Foil' }))
    const meal = must(await service.createSimpleMeal(HOME, { name: 'Tacos', ingredients: [ing('tortillas')] }))
    const active = await activeTrip('Beef Chili')
    const review = await pasteTrip('Lentil Soup')
    const line = active.lines[0].id
    const item = active.items![0].id
    const before = JSON.stringify(['shoppingTrip', 'tripRecipe', 'groceryItem', 'universalItem', 'simpleMeal'].map(m => db.rows(m)))

    const results: Record<string, Result<unknown>> = {
      getTrip: await service.getTrip(OTHER, active.id),
      updateTrip: await service.updateTrip(OTHER, active.id, { label: 'x' }),
      resolveOpenLines: await service.resolveOpenLines(OTHER, review.id),
      addLines: await service.addLines(OTHER, review.id, 'x'),
      updateLine: await service.updateLine(OTHER, active.id, line, { servings: 9 }),
      removeLine: await service.removeLine(OTHER, active.id, line),
      rebuildList: await service.rebuildList(OTHER, active.id),
      buildTrip: await service.buildTrip(OTHER, review.id, { confirmFinishActive: true }),
      finishTrip: await service.finishTrip(OTHER, active.id),
      reopenTrip: await service.reopenTrip(OTHER, active.id),
      addItem: await service.addItem(OTHER, active.id, { name: 'x' }),
      updateItem: await service.updateItem(OTHER, active.id, item, { isChecked: true }, USER),
      removeItem: await service.removeItem(OTHER, active.id, item),
      updateUniversalItem: await service.updateUniversalItem(OTHER, foil.id, { name: 'x' }),
      deleteUniversalItem: await service.deleteUniversalItem(OTHER, foil.id),
      updateSimpleMeal: await service.updateSimpleMeal(OTHER, meal.id, { name: 'x' }),
      deleteSimpleMeal: await service.deleteSimpleMeal(OTHER, meal.id),
    }
    for (const [name, result] of Object.entries(results)) expect([name, result]).toMatchObject([name, { reason: 'not_found' }])
    expect(JSON.stringify(['shoppingTrip', 'tripRecipe', 'groceryItem', 'universalItem', 'simpleMeal'].map(m => db.rows(m)))).toBe(before)

    expect(await service.listTrips(OTHER)).toEqual({ active: null, review: null, history: [] })
    expect(await service.listUniversalItems(OTHER)).toEqual([])
    expect(await service.listSimpleMeals(OTHER)).toEqual([])
  })

  it('refuses another household\'s recipe, simple meal, line and item', async () => {
    const recipeId = seedRecipe('Theirs', [], { householdId: OTHER })
    const simpleMealId = must(await service.createSimpleMeal(OTHER, { name: 'Theirs', ingredients: [ing('x')] })).id
    const trip = await activeTrip('Beef Chili')
    const line = trip.lines[0].id
    const otherList = db.seed('groceryList', {})
    const otherTrip = db.seed('shoppingTrip', { householdId: OTHER, status: 'ACTIVE', groceryListId: otherList })
    const otherItem = db.seed('groceryItem', { groceryListId: otherList, name: 'x' })
    const otherLine = db.seed('tripRecipe', { tripId: otherTrip, position: 0, sourceLine: 'x', kind: 'RECIPE', status: 'MATCHED' })
    for (const result of [
      await service.updateLine(HOME, trip.id, line, { recipeId }),
      await service.updateLine(HOME, trip.id, line, { simpleMealId }),
      await service.updateLine(HOME, trip.id, otherLine, { servings: 2 }),
      await service.removeLine(HOME, trip.id, otherLine),
      await service.updateItem(HOME, trip.id, otherItem, { isChecked: true }, USER),
      await service.removeItem(HOME, trip.id, otherItem),
    ]) expect(result).toMatchObject({ ok: false, reason: 'not_found' })
  })
})

describe('a real pasted list', () => {
  const seedLibrary = () => {
    seedRecipe('White Chicken Chili', [ing('white beans', 2, 'can')])
    seedRecipe('Sushi Crispy Rice (Salmon)', [ing('salmon', 1, 'lb')])
    return db.seed('recurringGroceryItem', { householdId: HOME, name: 'Eggs', section: 'EGGS_DAIRY', defaultTicked: false })
  }
  const looseNamed = (trip: TripDetail, name: string) => trip.looseItems.find(i => i.name === name)!

  it('resolves without AI', async () => {
    const eggs = seedLibrary()
    const trip = await pasteTrip(REAL_LIST)
    expect(trip.lines.map(l => [
      l.sourceLine, l.status, l.sourceHint, l.recipe?.name ?? l.draftSimpleMeal?.ingredients.length ?? null,
    ])).toEqual([
      ['Tofu Stir Fry', 'MATCHED', null, 2],
      ['White Chicken Chili', 'MATCHED', 'PAPRIKA', 'White Chicken Chili'],
      ['Burgers + fries', 'MATCHED', null, 2],
      ['Sushi Crispy Rice (Salmon) - Paprika', 'MATCHED', 'PAPRIKA', 'Sushi Crispy Rice (Salmon)'],
      ['Salads', 'UNMATCHED', null, null],
      ['Chicken Gyros', 'MATCHED', null, 7],
      ['1-pan dumpling bake (Youtube)', 'MATCHED', 'WEB', 1],
      ['Soba Noodles (Paprika?)', 'UNMATCHED', 'PAPRIKA', null],
    ])
    expect(trip.looseItems.map(i => i.name)).toEqual([
      'Eggs', 'Bread', 'Pasta', 'Berries', 'Cuties', 'Yogurt', 'Cottage Cheese', 'Frozen Veggies', 'Quinoa',
      'Frozen Sweet Potatoes',
    ])
    expect(trip.looseItems.every(i => i.disposition === 'RECURRING')).toBe(true)
    expect(looseNamed(trip, 'Eggs')).toMatchObject({ recurringItemId: eggs, group: 'Misc Items' })
    expect(looseNamed(trip, 'Bread')).not.toHaveProperty('recurringItemId')
    expect(looseNamed(trip, 'Frozen Veggies')).toMatchObject({ section: 'COSTCO', group: 'Costco' })
    expect(trip.recurringItems).toMatchObject([{ id: eggs, ticked: true }])
  })

  it('builds the list with each item where the user chose', async () => {
    const eggs = seedLibrary()
    const pasted = await pasteTrip(REAL_LIST)
    for (const name of ['Salads', 'Soba Noodles (Paprika?)']) {
      must(await service.removeLine(HOME, pasted.id, lineFor(pasted, name)))
    }
    const change = (looseItems: service.LooseItemChange[]) => service.updateTrip(HOME, pasted.id, { looseItems })
    const id = (name: string) => looseNamed(pasted, name).id
    must(await change([
      { id: id('Quinoa'), disposition: 'UNIVERSAL' },
      { id: id('Cuties'), disposition: 'TRIP_ONLY', section: 'PRODUCE' },
      { id: id('Pasta'), remove: true },
      { id: id('Yogurt'), name: 'Greek yogurt' },
    ]))
    expect(await change([{ id: 'nope', remove: true }])).toMatchObject({ reason: 'not_found' })
    expect(await change([{ id: id('Bread'), name: 'berries' }])).toMatchObject({ reason: 'validation' })

    const built = must(await service.buildTrip(HOME, pasted.id, { recurringItemIds: [] }))
    expect(itemNamed(built, 'Frozen Veggies')).toMatchObject({ section: 'COSTCO', origin: 'RECURRING' })
    expect(itemNamed(built, 'Quinoa').origin).toBe('UNIVERSAL')
    expect(itemNamed(built, 'Cuties')).toMatchObject({ origin: 'MANUAL', section: 'PRODUCE' })
    expect(itemNamed(built, 'white beans').mealNames).toEqual(['White Chicken Chili'])
    expect(itemNamed(built, 'Pita').mealNames).toEqual(['Chicken Gyros'])
    expect(names(built)).not.toContain('Pasta')
    expect(names(built)).toHaveLength(2 + 1 + 2 + 1 + 7 + 1 + 9)

    const buys = db.rows('recurringGroceryItem', { householdId: HOME })
    expect(buys.map(b => b.name).sort()).toEqual([
      'Berries', 'Bread', 'Cottage Cheese', 'Eggs', 'Frozen Sweet Potatoes', 'Frozen Veggies', 'Greek yogurt',
    ])
    expect(buys.find(b => b.name === 'Bread')).toMatchObject({ defaultTicked: true, isActive: true, section: 'BREAD_BAKERY' })
    expect(built.recurringItems.every(b => b.ticked)).toBe(true)
    expect(buys.filter(b => b.id === eggs)).toHaveLength(1)
    expect(await service.listUniversalItems(HOME)).toMatchObject([{ name: 'Quinoa', boughtAt: null }])

    const gyros = (await service.listSimpleMeals(HOME)).find(m => m.name === 'Chicken Gyros')
    expect(gyros?.ingredients.map(i => i.name)).toEqual([
      'Pita', 'Tzatziki', 'Pickeld onions', 'Cucumbers', 'Chicken', 'Humus', 'Lettuce',
    ])

    must(await service.updateItem(HOME, built.id, itemNamed(built, 'Berries').id, { isChecked: true }, USER))
    const items = (await detail(built.id)).items!
    expect(items.at(-1)?.section).toBe('COSTCO')
    const positions = items.map(i => built.sectionOrder.indexOf(i.section))
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    const produce = items.filter(i => i.section === 'PRODUCE')
    expect(produce).toEqual([...produce].sort(compareItems))
    expect(produce.at(-1)?.name).toBe('Berries')

    expect(await change([{ id: id('Bread'), disposition: 'TRIP_ONLY' }])).toMatchObject({ reason: 'wrong_status' })
  })
})

describe('listed items', () => {
  it('come on top of a recipe\'s ingredients', async () => {
    const trip = await activeTrip('Beef Chili\n\tsour cream\n\tonion')
    expect(names(trip)).toEqual(['ground beef', 'onion', 'sour cream'])
    expect(trip.lines[0].extraItems.map(i => i.name)).toEqual(['sour cream', 'onion'])
    expect(itemNamed(trip, 'sour cream').mealNames).toEqual(['Beef Chili'])
  })

  it('replace the ingredients of a saved meal at build, keeping its servings', async () => {
    const saved = must(await service.createSimpleMeal(HOME, { name: 'Gyros', servings: 4, ingredients: [ing('lamb')] }))
    const review = await pasteTrip('gyros\n\tpita\n\tchicken')
    expect(review.lines[0]).toMatchObject({ simpleMeal: { id: saved.id }, isReady: true, extraItems: [] })
    expect(await service.listSimpleMeals(HOME)).toMatchObject([{ ingredients: [{ name: 'lamb' }] }])
    const built = must(await service.buildTrip(HOME, review.id))
    expect(names(built)).toEqual(['chicken', 'pita'])
    expect(await service.listSimpleMeals(HOME))
      .toMatchObject([{ id: saved.id, name: 'Gyros', servings: 4, ingredients: [{ name: 'pita' }, { name: 'chicken' }] }])
  })

  it('stay with a line that is matched later, and go when the user writes the meal', async () => {
    const trip = await pasteTrip('Soba (Paprika)\n\tscallions')
    expect(trip.lines[0]).toMatchObject({ status: 'UNMATCHED', extraItems: [{ name: 'scallions' }] })
    seedRecipe('Soba', [ing('soba noodles')])
    expect(must(await service.resolveOpenLines(HOME, trip.id)).lines[0])
      .toMatchObject({ status: 'MATCHED', sourceHint: 'PAPRIKA', extraItems: [{ name: 'scallions' }] })
    const simpleMeal = { name: 'Cold soba', ingredients: [ing('soba noodles')] }
    must(await service.updateLine(HOME, trip.id, trip.lines[0].id, { simpleMeal }))
    expect(names(must(await service.buildTrip(HOME, trip.id)))).toEqual(['soba noodles'])
  })
})

describe('loose items', () => {
  const buy = (name: string, data = {}) => db.seed('recurringGroceryItem', { householdId: HOME, name, ...data })

  it('do not list a matching buy twice when it is wanted another way', async () => {
    const eggs = buy('Eggs')
    const trip = await pasteTrip('Misc\n\teggs')
    const looseItems = [{ id: trip.looseItems[0].id, disposition: 'TRIP_ONLY' as const }]
    expect(must(await service.updateTrip(HOME, trip.id, { looseItems })).recurringItems[0].ticked).toBe(false)
    const built = must(await service.buildTrip(HOME, trip.id, { recurringItemIds: [eggs] }))
    expect(built.items).toMatchObject([{ name: 'eggs', origin: 'MANUAL' }])
  })

  it('reuse a buy that was switched off, and ignore other households\' buys', async () => {
    const old = buy('Bread', { isActive: false })
    db.seed('recurringGroceryItem', { householdId: OTHER, name: 'Milk' })
    const trip = await activeTrip('Misc\n\tBread\n\tMilk')
    expect(names(trip)).toEqual(['Bread', 'Milk'])
    expect(db.rows('recurringGroceryItem', { householdId: HOME })).toHaveLength(2)
    expect(db.rows('recurringGroceryItem', { id: old })[0].isActive).toBe(true)
  })

  const saved = () => [
    ...db.rows('recurringGroceryItem').map(b => [b.name, b.section]),
    ...db.rows('grocerySectionOverride').map(o => [o.ingredientName, o.section]),
  ]

  it('go to their store on this trip without changing the saved sections', async () => {
    buy('Eggs', { section: 'EGGS_DAIRY' })
    buy('Frozen Veggies', { section: 'FROZEN' })
    db.seed('grocerySectionOverride', { householdId: HOME, ingredientName: 'egg', section: 'PRODUCE' })
    const before = saved()
    const trip = await activeTrip('Beef Chili\n\nCostco\nEggs\nFrozen Veggies')
    const rebuilt = must(await service.rebuildList(HOME, trip.id))
    for (const { items } of [trip, rebuilt]) {
      expect(items?.filter(i => i.section === 'COSTCO').map(i => i.name)).toEqual(['Eggs', 'Frozen Veggies'])
    }
    expect(saved()).toEqual(before)
    must(await service.finishTrip(HOME, trip.id))
    const next = await activeTrip('Beef Chili')
    expect([itemNamed(next, 'Eggs').section, itemNamed(next, 'Frozen Veggies').section]).toEqual(['PRODUCE', 'FROZEN'])
  })

  it('go to their store when added to an active trip, also after a rebuild', async () => {
    buy('Eggs', { section: 'EGGS_DAIRY' })
    const trip = await activeTrip('Beef Chili')
    must(await service.addLines(HOME, trip.id, 'Costco\nEggs'))
    expect(itemNamed(must(await service.rebuildList(HOME, trip.id)), 'Eggs').section).toBe('COSTCO')
    expect(saved()).toEqual([['Eggs', 'EGGS_DAIRY']])
  })

  it('keep the saved section of an existing buy from the real list', async () => {
    buy('Eggs', { section: 'DELI_CHEESE' })
    const pasted = await pasteTrip(REAL_LIST)
    for (const line of pasted.lines.filter(l => !l.isReady)) must(await service.removeLine(HOME, pasted.id, line.id))
    expect(itemNamed(must(await service.buildTrip(HOME, pasted.id)), 'Eggs').section).toBe('DELI_CHEESE')
    expect(saved()).toContainEqual(['Eggs', 'DELI_CHEESE'])
    // A new buy listed under a store is saved there.
    expect(saved()).toContainEqual(['Frozen Veggies', 'COSTCO'])
  })

  it.each(['RECURRING', 'UNIVERSAL', 'TRIP_ONLY'] as const)(
    'use a remembered section over the guess for a new %s item',
    async disposition => {
      for (const ingredientName of ['bread', 'milk']) {
        db.seed('grocerySectionOverride', { householdId: HOME, ingredientName, section: 'FROZEN' })
      }
      const trip = await pasteTrip('Misc\n\tBread\n\tApples')
      const [bread, apples] = trip.looseItems
      must(await service.updateTrip(HOME, trip.id, {
        looseItems: [{ id: bread.id, disposition }, { id: apples.id, disposition, name: 'Milk' }],
      }))
      const built = must(await service.buildTrip(HOME, trip.id))
      expect(built.items?.map(i => [i.name, i.section])).toEqual([['Bread', 'FROZEN'], ['Milk', 'FROZEN']])
    }
  )

  it('use a section the user picks on the review screen, on this trip only', async () => {
    buy('Eggs', { section: 'EGGS_DAIRY' })
    const trip = await pasteTrip('Misc\n\tEggs')
    must(await service.updateTrip(HOME, trip.id, { looseItems: [{ id: trip.looseItems[0].id, section: 'PRODUCE' }] }))
    expect(itemNamed(must(await service.buildTrip(HOME, trip.id)), 'Eggs').section).toBe('PRODUCE')
    expect(saved()).toEqual([['Eggs', 'EGGS_DAIRY']])
  })

  it('are merged when added to a trip under review', async () => {
    const trip = await pasteTrip('Beef Chili\nMisc\n\tBread')
    const more = must(await service.addLines(HOME, trip.id, 'Costco\nbread\nmilk'))
    expect(more.lines).toHaveLength(1)
    expect(more.looseItems).toMatchObject([
      { id: trip.looseItems[0].id, name: 'Bread', section: 'COSTCO' }, { name: 'milk', section: 'COSTCO' },
    ])
  })

  it('go on the list for this trip only when added to an active trip', async () => {
    const eggs = buy('Eggs', { defaultTicked: false })
    const trip = await activeTrip('Beef Chili')
    const more = must(await service.addLines(HOME, trip.id, 'Misc\n\tEggs\n\tCandles'))
    expect(itemNamed(more, 'Eggs').origin).toBe('RECURRING')
    expect(itemNamed(more, 'Candles').origin).toBe('MANUAL')
    expect(db.rows('recurringGroceryItem').map(b => b.id)).toEqual([eggs])
  })

  it('keep their amounts for this trip, whatever each becomes, without changing a saved buy', async () => {
    buy('Milk', { quantity: 1, unit: 'gallon', section: 'EGGS_DAIRY' })
    const trip = await pasteTrip('Misc\n\t2 gallons milk\n\tEggs (2 dozen)\n\t3 lb apples\n\t2 candles')
    const [milk, eggs, apples, candles] = trip.looseItems
    expect(milk).toMatchObject({ name: 'milk', quantity: 2, unit: 'gallon', recurringItemId: expect.any(String) })
    expect(eggs).toMatchObject({ name: 'Eggs', quantity: 24, unit: null })
    must(await service.updateTrip(HOME, trip.id, {
      looseItems: [{ id: apples.id, disposition: 'UNIVERSAL' }, { id: candles.id, disposition: 'TRIP_ONLY' }],
    }))
    const built = must(await service.buildTrip(HOME, trip.id))
    for (const list of [built, must(await service.rebuildList(HOME, trip.id))]) {
      expect(Object.fromEntries(list.items!.map(i => [i.name.toLowerCase(), [i.quantity, i.unit, i.origin]]))).toEqual({
        milk: [2, 'gallon', 'RECURRING'], eggs: [24, null, 'RECURRING'],
        apples: [3, 'lb', 'UNIVERSAL'], candles: [2, null, 'MANUAL'],
      })
    }
    expect(db.rows('universalItem')).toMatchObject([{ name: 'apples', quantity: 3, unit: 'lb' }])
    expect(db.rows('recurringGroceryItem')).toMatchObject([
      { name: 'Milk', quantity: 1, unit: 'gallon' }, { name: 'Eggs', quantity: null },
    ])
  })

  it('give an item already waiting on the universal list the new amount', async () => {
    db.seed('universalItem', { householdId: HOME, name: 'Batteries', quantity: 2 })
    const trip = await pasteTrip('Misc\n\t8 batteries')
    must(await service.updateTrip(HOME, trip.id, {
      looseItems: [{ id: trip.looseItems[0].id, disposition: 'UNIVERSAL' }],
    }))
    expect(itemNamed(must(await service.buildTrip(HOME, trip.id)), 'Batteries').quantity).toBe(8)
  })

  it('keep their amounts when added to an active trip', async () => {
    buy('Milk', { quantity: 1, unit: 'gallon' })
    const trip = await activeTrip('Beef Chili')
    const more = must(await service.addLines(HOME, trip.id, 'Misc\n\t2 gallons milk\n\t4 candles'))
    expect(itemNamed(more, 'Milk')).toMatchObject({ quantity: 2, unit: 'gallon' })
    expect(itemNamed(more, 'candles')).toMatchObject({ quantity: 4, origin: 'MANUAL' })
  })
})

describe('recipe search', () => {
  it('ranks this household\'s active recipes and describes them', async () => {
    const soup = seedRecipe('Chicken Noodle Soup', [{ name: 'Soup:' }, { name: '1 lb chicken' }, { name: 'noodles' }], {
      source: 'PAPRIKA', yieldText: 'Serves 6',
    })
    seedRecipe('Chicken Curry', [ing('chicken')], { source: 'PAPRIKA', yieldText: null })
    seedRecipe('Old Chicken Soup', [], { isActive: false })
    seedRecipe('Their Chicken Soup', [], { householdId: OTHER })
    const found = await service.searchRecipes(HOME, 'chicken soup')
    expect(found.map(r => r.name)).toEqual(['Chicken Noodle Soup', 'Chicken Curry', 'Lentil Soup'])
    expect(found[0]).toEqual({ id: soup, name: 'Chicken Noodle Soup', source: 'PAPRIKA', writtenYield: 6, ingredientCount: 2 })
    expect(found[1].writtenYield).toBeNull()
    expect((await service.searchRecipes(HOME, 'chick')).map(r => r.name)).toEqual(['Chicken Curry', 'Chicken Noodle Soup'])
    expect(await service.searchRecipes(HOME, 'pancakes')).toEqual([])
    expect(await service.searchRecipes(HOME, '  ')).toEqual([])
  })

  it('returns 8 by default and at most 25', async () => {
    for (let i = 0; i < 30; i++) seedRecipe(`Tacos ${i}`, [])
    expect(await service.searchRecipes(HOME, 'tacos')).toHaveLength(8)
    expect(await service.searchRecipes(HOME, 'tacos', 100)).toHaveLength(25)
  })
})

describe('switching a line\'s outcome', () => {
  const setup = async (text: string, ai = {}) => {
    const trip = await pasteTrip(text)
    const id = trip.lines[0].id
    const update = async (input: service.LineInput) => must(await service.updateLine(HOME, trip.id, id, input, ai)).lines[0]
    return { trip, id, update }
  }

  it('brings back the recipe, its extras and its link', async () => {
    const { trip, update } = await setup('Beef Chili\n\tsour cream')
    const original = trip.lines[0]
    await update({ sourceUrl: 'https://example.com/chili' })
    const simple = await update({ simpleMeal: { name: 'Quick chili', ingredients: [ing('beans')] } })
    expect(simple).toMatchObject({ kind: 'SIMPLE_MEAL', recipe: null, extraItems: [], ingredients: [{ name: 'beans' }] })
    expect(await update({ outcome: 'LINK' })).toMatchObject({
      kind: 'UNRESOLVED', status: 'UNMATCHED', draftSimpleMeal: null, isReady: false,
      sourceUrl: 'https://example.com/chili', chosenOutcome: 'LINK',
    })
    expect(await update({ outcome: 'SIMPLE_MEAL' })).toEqual({ ...simple, sourceUrl: 'https://example.com/chili' })
    expect(await update({ outcome: 'RECIPE' })).toEqual({
      ...original, sourceUrl: 'https://example.com/chili', chosenOutcome: 'RECIPE',
    })
  })

  it('offers the candidates again, or an open line, when no recipe was picked', async () => {
    seedRecipe('Turkey Chili', [])
    const { trip, update } = await setup('chili')
    expect(trip.lines[0].status).toBe('NEEDS_PICK')
    await update({ outcome: 'SIMPLE_MEAL' })
    expect(await update({ outcome: 'RECIPE' }))
      .toMatchObject({ kind: 'RECIPE', status: 'NEEDS_PICK', candidates: [{}, {}] })
    const other = await setup('Mystery Dish')
    expect(await other.update({ outcome: 'RECIPE' })).toMatchObject({ status: 'UNMATCHED', chosenOutcome: 'RECIPE' })
  })

  it('takes any recipe of the household, with an unknown confidence', async () => {
    const curry = seedRecipe('Green Curry', [])
    const { update } = await setup('Beef Chili')
    expect(await update({ recipeId: curry })).toMatchObject({
      kind: 'RECIPE', status: 'MATCHED', confidence: null, recipe: { id: curry },
    })
  })

  describe('to a simple meal', () => {
    it('starts from the items listed with the line', async () => {
      const classify = vi.fn(draftTacos)
      const { update } = await setup('Beef Chili\n\tsour cream\n\tbeans', { classify })
      expect(await update({ outcome: 'SIMPLE_MEAL' })).toMatchObject({
        isReady: true, draftSimpleMeal: { name: 'Beef Chili', ingredients: [{ name: 'sour cream' }, { name: 'beans' }] },
      })
      expect(classify).not.toHaveBeenCalled()
    })

    it('else asks the classifier, and is empty and not ready without an answer', async () => {
      const asked = await setup('Beef Chili', { classify: draftTacos })
      expect(await asked.update({ outcome: 'SIMPLE_MEAL' })).toMatchObject({
        isReady: true, draftSimpleMeal: { name: 'Beef Chili', ingredients: [{ name: 'taco shells' }] },
      })
      const { trip, update } = await setup('Beef Chili')
      expect(await update({ outcome: 'SIMPLE_MEAL' }))
        .toMatchObject({ isReady: false, draftSimpleMeal: { name: 'Beef Chili', ingredients: [] } })
      expect(await service.buildTrip(HOME, trip.id)).toMatchObject({ reason: 'not_buildable' })
      // Resolving again leaves the meal the user started.
      expect(must(await service.resolveOpenLines(HOME, trip.id)).lines[0].kind).toBe('SIMPLE_MEAL')
      expect(await update({ simpleMeal: { ingredients: [ing('beans')] } }))
        .toMatchObject({ isReady: true, draftSimpleMeal: { name: 'Beef Chili', ingredients: [{ name: 'beans' }] } })
      expect(await update({ simpleMeal: { servings: 4 } }))
        .toMatchObject({ draftSimpleMeal: { servings: 4, ingredients: [{ name: 'beans' }] } })
    })

    it('links a saved meal by id, or by the line\'s name', async () => {
      const saved = must(await service.createSimpleMeal(HOME, { name: 'Tacos', ingredients: [ing('tortillas')] }))
      const { update } = await setup('Beef Chili')
      expect(await update({ simpleMealId: saved.id })).toMatchObject({ simpleMeal: { id: saved.id }, draftSimpleMeal: null })
      const tacos = await setup('Tacos')
      await tacos.update({ outcome: 'LINK' })
      expect(await tacos.update({ outcome: 'SIMPLE_MEAL' })).toMatchObject({ simpleMeal: { id: saved.id }, isReady: true })
    })
  })

  it('finds only a recipe for a line waiting for a link', async () => {
    const { trip, update } = await setup('Pad Thai\n\tlimes')
    await update({ outcome: 'LINK', sourceUrl: 'https://example.com/pad-thai' })
    const classify = vi.fn(draftTacos)
    expect(must(await service.resolveOpenLines(HOME, trip.id, { classify })).lines[0].status).toBe('UNMATCHED')
    seedRecipe('Pad Thai', [ing('rice noodles')])
    expect(must(await service.resolveOpenLines(HOME, trip.id, { classify })).lines[0]).toMatchObject({
      status: 'MATCHED', recipe: { name: 'Pad Thai' }, extraItems: [{ name: 'limes' }], sourceHint: null,
    })
    expect(classify).not.toHaveBeenCalled()
  })

  it('refuses contradictory input', async () => {
    const { trip, id } = await setup('Beef Chili')
    expect(await service.updateLine(HOME, trip.id, id, { outcome: 'LINK', simpleMeal: { name: 'x' } }))
      .toMatchObject({ reason: 'validation' })
  })

  it('rebuilds the list of an active trip', async () => {
    const trip = await activeTrip('Beef Chili')
    const switchTo = async (input: service.LineInput) => names(must(await service.updateLine(HOME, trip.id, trip.lines[0].id, input)))
    expect(await switchTo({ simpleMeal: { name: 'Quick chili', ingredients: [ing('beans')] } })).toEqual(['beans'])
    expect(await switchTo({ outcome: 'LINK' })).toEqual([])
    expect(await switchTo({ outcome: 'SIMPLE_MEAL' })).toEqual(['beans'])
    expect(await switchTo({ outcome: 'RECIPE' })).toEqual(['ground beef', 'onion'])
  })
})

describe('simple meals that are not saved', () => {
  it('are used on this trip, also after a rebuild, and can still be saved', async () => {
    const trip = await pasteTrip('Picnic\n\tbread\n\tcheese')
    const line = trip.lines[0].id
    expect(trip.lines[0].saveSimpleMeal).toBe(true)
    must(await service.updateLine(HOME, trip.id, line, { saveSimpleMeal: false }))
    const built = must(await service.buildTrip(HOME, trip.id))
    expect(names(built)).toEqual(['bread', 'cheese'])
    expect(itemNamed(built, 'bread').mealNames).toEqual(['Picnic'])
    const rebuilt = must(await service.rebuildList(HOME, trip.id))
    expect(names(rebuilt)).toEqual(['bread', 'cheese'])
    expect(rebuilt.lines[0]).toMatchObject({ simpleMeal: null, draftSimpleMeal: { name: 'Picnic' } })
    expect(await service.listSimpleMeals(HOME)).toEqual([])

    must(await service.updateLine(HOME, trip.id, line, { saveSimpleMeal: true }))
    expect(await service.listSimpleMeals(HOME)).toMatchObject([{ name: 'Picnic' }])
  })

  it.each([[false, 'lamb'], [true, 'chicken']])('with the flag %s leave the saved meal with %s', async (saveSimpleMeal, expected) => {
    const saved = must(await service.createSimpleMeal(HOME, { name: 'Gyros', ingredients: [ing('lamb')] }))
    const trip = await pasteTrip('Gyros')
    const simpleMeal = { ingredients: [ing('chicken')] }
    expect(must(await service.updateLine(HOME, trip.id, trip.lines[0].id, { simpleMeal, saveSimpleMeal })).lines[0])
      .toMatchObject({ simpleMeal: { id: saved.id }, draftSimpleMeal: { name: 'Gyros' } })
    expect(names(must(await service.buildTrip(HOME, trip.id)))).toEqual(['chicken'])
    expect(await service.listSimpleMeals(HOME)).toMatchObject([{ id: saved.id, ingredients: [{ name: expected }] }])
  })

  it('may share a saved meal\'s name, but not be saved over it', async () => {
    must(await service.createSimpleMeal(HOME, { name: 'Tacos', ingredients: [ing('tortillas')] }))
    const trip = await pasteTrip('Mystery Dish')
    const update = (input: service.LineInput) => service.updateLine(HOME, trip.id, trip.lines[0].id, input)
    must(await update({ simpleMeal: { name: 'Tacos', ingredients: [ing('beef')] }, saveSimpleMeal: false }))
    expect(await update({ saveSimpleMeal: true })).toMatchObject({ reason: 'validation' })
  })
})

describe('excluded ingredients', () => {
  it('and servings belong to an outcome and come back with it', async () => {
    const trip = await pasteTrip('Beef Chili\n\tbeans')
    const update = async (input: service.LineInput) =>
      must(await service.updateLine(HOME, trip.id, trip.lines[0].id, input)).lines[0]
    const state = (line: service.TripLine) =>
      [line.servings, ...line.ingredients.map(i => `${i.name}${i.included ? '' : ' off'}`)]

    await update({ servings: 6, excludedIngredients: ['onion'] })
    expect(state(await update({ outcome: 'SIMPLE_MEAL' }))).toEqual([null, 'beans'])
    await update({ servings: 3, excludedIngredients: ['beans'] })
    expect((await update({ outcome: 'LINK' })).servings).toBeNull()
    expect(state(await update({ outcome: 'RECIPE' }))).toEqual([6, 'ground beef', 'onion off', 'beans'])
    expect(state(await update({ outcome: 'SIMPLE_MEAL' }))).toEqual([3, 'beans off'])
    expect((await update({ outcome: 'RECIPE', servings: 8 })).servings).toBe(8)
  })

  it('stay off the list at build and after a servings change, and can come back', async () => {
    const trip = await pasteTrip('Beef Chili\n\tsour cream\nLentil Soup')
    const line = lineFor(trip, 'Beef Chili')
    const update = async (input: service.LineInput) => must(await service.updateLine(HOME, trip.id, line, input))
    const reviewed = await update({ excludedIngredients: ['Onions', 'Sour Cream'] })
    expect(reviewed.lines[0].ingredients.map(i => [i.name, i.quantity, i.included]))
      .toEqual([['ground beef', 1, true], ['onion', 1, false], ['sour cream', null, false]])
    const built = must(await service.buildTrip(HOME, trip.id))
    expect(names(built)).toEqual(['ground beef', 'lentils', 'onion'])
    // The other recipe still needs its onions.
    expect(itemNamed(built, 'onion')).toMatchObject({ quantity: 2, mealNames: ['Lentil Soup'] })
    const more = await update({ servings: 4 })
    expect(itemNamed(more, 'onion').quantity).toBe(2)
    expect(more.lines[0].ingredients[0]).toMatchObject({ name: 'ground beef', quantity: 2, included: true })
    expect(itemNamed(await update({ excludedIngredients: [] }), 'onion').quantity).toBe(4)
  })

  it('apply to simple meals', async () => {
    const trip = await pasteTrip('Picnic\n\tbread\n\tcheese')
    must(await service.updateLine(HOME, trip.id, trip.lines[0].id, { excludedIngredients: ['cheese'] }))
    expect(names(must(await service.buildTrip(HOME, trip.id)))).toEqual(['bread'])
    expect(await service.listSimpleMeals(HOME)).toMatchObject([{ ingredients: [{ name: 'bread' }, { name: 'cheese' }] }])
  })

  it('stay excluded when the AI would name them differently at build', async () => {
    seedRecipe('Baked Salmon', [{ name: '2 wild salmon fillets' }, { name: '1 lemon' }], { source: 'PAPRIKA' })
    const aiNormalize = vi.fn<AiNormalize>(async () => ['salmon', 'lemon'].map(name => (
      { name, quantity: 1, unit: null, section: 'OTHER' as const, optional: false }
    )))
    const trip = await pasteTrip('Baked Salmon', { aiNormalize })
    expect(trip.lines[0].ingredients.map(i => i.name)).toEqual(['wild salmon fillets', 'lemon'])
    expect(aiNormalize).not.toHaveBeenCalled()
    must(await service.updateLine(HOME, trip.id, trip.lines[0].id, { excludedIngredients: ['wild salmon fillets'] }, { aiNormalize }))
    expect(names(must(await service.buildTrip(HOME, trip.id, {}, { aiNormalize })))).toEqual(['lemon'])
  })
})
