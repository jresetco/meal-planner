import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { accountId } from '@/lib/account-id'
import { auth } from '@/lib/auth'
import * as service from '@/lib/trips/service'
import * as trips from './route'
import * as activeTrip from './active/route'
import * as recipeSearch from './recipe-search/route'
import * as readIngredients from './read-ingredients/route'
import * as trip from './[id]/route'
import * as resolve from './[id]/resolve/route'
import * as rebuild from './[id]/rebuild/route'
import * as recipes from './[id]/recipes/route'
import * as recipe from './[id]/recipes/[tripRecipeId]/route'
import * as build from './[id]/build/route'
import * as householdItems from './[id]/household-items/route'
import * as items from './[id]/items/route'
import * as merges from './[id]/merges/route'
import * as merge from './[id]/merges/[choiceId]/route'
import * as item from './[id]/items/[itemId]/route'
import * as universalItems from '../universal-items/route'
import * as universalItem from '../universal-items/[id]/route'
import * as simpleMeals from '../simple-meals/route'
import * as simpleMeal from '../simple-meals/[id]/route'
import * as sectionOrder from '../settings/section-order/route'

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/ai/provider', () => ({ getSimpleModel: vi.fn(() => ({})) }))
vi.mock('@/lib/trips/service', async () => {
  const { LineMealSchema, SimpleMealSchema } = await vi.importActual<typeof import('@/lib/trips/service/common')>(
    '@/lib/trips/service/common'
  )
  const names = [
    'listTrips', 'createReviewTrip', 'getActiveTripSnapshot', 'getTrip', 'updateTrip', 'finishTrip',
    'reopenTrip', 'resolveOpenLines', 'rebuildList', 'addLines', 'updateLine', 'removeLine', 'buildTrip', 'addItem',
    'updateItem', 'removeItem', 'listUniversalItems', 'createUniversalItem', 'updateUniversalItem',
    'deleteUniversalItem', 'listSimpleMeals', 'createSimpleMeal', 'updateSimpleMeal', 'deleteSimpleMeal',
    'getSectionOrder', 'setSectionOrder', 'searchRecipes', 'setHouseholdItem', 'discardEdits',
    'mergeItems', 'undoMerge',
  ]
  return { LineMealSchema, SimpleMealSchema, ...Object.fromEntries(names.map(name => [name, vi.fn()])) }
})

type Handler = (request: NextRequest, context: { params: Promise<never> }) => Promise<Response>

const LEFTOVERS = [{
  itemId: 'i1', choice: 'UNIVERSAL', name: 'rice', quantity: 1.5, unit: 'cup', shown: { quantity: 1, unit: 'bag' },
}]
const PARAMS = { id: 't1', tripRecipeId: 'r1', itemId: 'i1', choiceId: 'c1' }
const AI = {
  classify: expect.any(Function), aiNormalize: expect.any(Function), aiStructure: expect.any(Function),
  hasFailed: expect.any(Function),
}

// The body and query carry a household id that must never reach the service.
function call(handler: unknown, body?: object | string, query = '') {
  const request = new NextRequest(`http://localhost/api?householdId=evil${query}`, {
    method: body === undefined ? 'GET' : 'POST',
    body: typeof body === 'object' ? JSON.stringify({ householdId: 'evil', ...body }) : body,
  })
  return (handler as Handler)(request, { params: Promise.resolve(PARAMS) as Promise<never> })
}

const mocked = (name: keyof typeof service) => vi.mocked(service[name] as (...args: unknown[]) => unknown)

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.mocked(auth).mockResolvedValue({
    user: { id: 'u1', householdId: 'h1', email: 'a@b.test', name: 'A' },
  })
})

describe('every handler requires a session', () => {
  const modules = {
    trips, activeTrip, recipeSearch, readIngredients, trip, resolve, rebuild, recipes, recipe, build, items, item,
    universalItems, universalItem, simpleMeals, simpleMeal, sectionOrder, householdItems, merges, merge,
  }
  const handlers = Object.entries(modules).flatMap(([name, routes]) =>
    Object.entries(routes).map(([method, handler]) => [name, method, handler] as const)
  )

  it.each(handlers)('%s %s answers 401', async (_name, _method, handler) => {
    vi.mocked(auth).mockResolvedValue(null)
    const response = await call(handler, {})
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'Unauthorized' })
    for (const value of Object.values(service)) {
      if (vi.isMockFunction(value)) expect(value).not.toHaveBeenCalled()
    }
  })
})

interface Case {
  title: string
  handler: unknown
  fn: keyof typeof service
  body?: object
  query?: string
  args: unknown[]
  /** Whether the service answers with a `Result`. */
  isResult?: boolean
  status?: number
}

const meal = { name: 'Tacos', servings: 2, ingredients: [{ name: 'tortillas', quantity: 8 }] }
const parsedMeal = {
  name: 'Tacos', servings: 2, ingredients: [expect.objectContaining({ name: 'tortillas', quantity: 8 })],
}

const cases: Case[] = [
  { title: 'GET trips', handler: trips.GET, fn: 'listTrips', args: ['h1'] },
  {
    title: 'POST trips', handler: trips.POST, fn: 'createReviewTrip', isResult: true, status: 201,
    body: { text: 'tacos', startDate: '2027-01-02' },
    args: ['h1', { text: 'tacos', startDate: new Date('2027-01-02') }, AI],
  },
  { title: 'GET active', handler: activeTrip.GET, fn: 'getActiveTripSnapshot', args: ['h1', undefined] },
  {
    title: 'GET active since', handler: activeTrip.GET, fn: 'getActiveTripSnapshot',
    query: '&since=2027-01-02T03:04:05.678Z', args: ['h1', new Date('2027-01-02T03:04:05.678Z')],
  },
  {
    title: 'GET recipe search', handler: recipeSearch.GET, fn: 'searchRecipes',
    query: '&q=chicken%20soup&limit=5', args: ['h1', 'chicken soup', 5],
  },
  { title: 'GET recipe search without a query', handler: recipeSearch.GET, fn: 'searchRecipes', args: ['h1', '', undefined] },
  { title: 'GET trip', handler: trip.GET, fn: 'getTrip', isResult: true, args: ['h1', 't1'] },
  {
    title: 'PATCH finish', handler: trip.PATCH, fn: 'finishTrip', isResult: true,
    body: { action: 'finish', householdId: undefined }, args: ['h1', 't1'],
  },
  {
    title: 'PATCH finish with choices', handler: trip.PATCH, fn: 'finishTrip', isResult: true,
    body: { action: 'finish', leftovers: LEFTOVERS, householdId: undefined },
    args: ['h1', 't1', { leftovers: LEFTOVERS, userId: 'u1' }],
  },
  {
    title: 'PATCH finish with an id', handler: trip.PATCH, fn: 'finishTrip', isResult: true,
    body: { action: 'finish', leftovers: LEFTOVERS, finishId: 'f1', householdId: undefined },
    args: ['h1', 't1', { leftovers: LEFTOVERS, userId: 'u1', finishId: 'f1' }],
  },
  {
    title: 'POST build with an id for the finish', handler: build.POST, fn: 'buildTrip', isResult: true,
    body: { finishActive: { tripId: 't0', leftovers: LEFTOVERS, finishId: 'f1' } },
    args: ['h1', 't1', { finishActive: { tripId: 't0', leftovers: LEFTOVERS, userId: 'u1', finishId: 'f1' } }, AI],
  },
  {
    title: 'PATCH reopen', handler: trip.PATCH, fn: 'reopenTrip', isResult: true,
    body: { action: 'reopen', householdId: undefined }, args: ['h1', 't1'],
  },
  {
    title: 'PATCH discard edits', handler: trip.PATCH, fn: 'discardEdits', isResult: true,
    body: { action: 'discard_edits', householdId: undefined }, args: ['h1', 't1'],
  },
  {
    title: 'PATCH household item', handler: householdItems.PATCH, fn: 'setHouseholdItem', isResult: true,
    body: { name: ' onion ', inPantry: true, isRecurring: false, section: 'PRODUCE' },
    args: ['h1', 't1', { name: 'onion', inPantry: true, isRecurring: false, section: 'PRODUCE' }, AI],
  },
  {
    title: 'POST merge', handler: merges.POST, fn: 'mergeItems', isResult: true,
    body: { itemId: 'i1', intoItemId: 'i2', name: ' Onions ', isAlways: false },
    args: ['h1', 't1', { itemId: 'i1', intoItemId: 'i2', name: 'Onions', isAlways: false }, AI],
  },
  {
    title: 'POST keep apart', handler: merges.POST, fn: 'mergeItems', isResult: true,
    body: { itemId: 'i1', staple: 'onion', keepApart: true, source: 'QUESTION' },
    args: ['h1', 't1', { itemId: 'i1', staple: 'onion', keepApart: true, source: 'QUESTION' }, AI],
  },
  { title: 'DELETE merge', handler: merge.DELETE, fn: 'undoMerge', isResult: true, args: ['h1', 't1', 'c1', AI] },
  {
    title: 'PATCH line extras', handler: recipe.PATCH, fn: 'updateLine', isResult: true,
    body: { addExtra: ' 2 cups rice ', removeExtra: 'limes' },
    args: ['h1', 't1', 'r1', { addExtra: '2 cups rice', removeExtra: 'limes' }, AI],
  },
  {
    title: 'PATCH details',handler: trip.PATCH, fn: 'updateTrip', isResult: true,
    body: { label: 'Week', endDate: null, recurringItemIds: ['a'], householdId: undefined },
    args: ['h1', 't1', { label: 'Week', endDate: null, recurringItemIds: ['a'] }],
  },
  {
    title: 'PATCH loose items', handler: trip.PATCH, fn: 'updateTrip', isResult: true,
    body: { looseItems: [{ id: 'l1', disposition: 'UNIVERSAL', section: 'COSTCO' }, { id: 'l2', remove: true }], householdId: undefined },
    args: ['h1', 't1', { looseItems: [{ id: 'l1', disposition: 'UNIVERSAL', section: 'COSTCO' }, { id: 'l2', remove: true }] }],
  },
  { title: 'POST resolve', handler: resolve.POST, fn: 'resolveOpenLines', isResult: true, args: ['h1', 't1', AI] },
  { title: 'POST rebuild', handler: rebuild.POST, fn: 'rebuildList', isResult: true, args: ['h1', 't1', AI] },
  {
    title: 'POST lines', handler: recipes.POST, fn: 'addLines', isResult: true, status: 201,
    body: { text: 'soup' }, args: ['h1', 't1', 'soup', AI],
  },
  {
    title: 'PATCH line', handler: recipe.PATCH, fn: 'updateLine', isResult: true,
    body: { simpleMeal: meal, servings: 4 },
    args: ['h1', 't1', 'r1', { simpleMeal: parsedMeal, servings: 4 }, AI],
  },
  {
    title: 'PATCH line outcome', handler: recipe.PATCH, fn: 'updateLine', isResult: true,
    body: { outcome: 'SIMPLE_MEAL', simpleMeal: { servings: 3 }, saveSimpleMeal: false, excludedIngredients: ['onion'] },
    args: ['h1', 't1', 'r1', {
      outcome: 'SIMPLE_MEAL', simpleMeal: { servings: 3 }, saveSimpleMeal: false, excludedIngredients: ['onion'],
    }, AI],
  },
  { title: 'DELETE line', handler: recipe.DELETE, fn: 'removeLine', isResult: true, args: ['h1', 't1', 'r1', AI] },
  {
    title: 'POST build', handler: build.POST, fn: 'buildTrip', isResult: true,
    body: { confirmFinishActive: true }, args: ['h1', 't1', { confirmFinishActive: true }, AI],
  },
  {
    title: 'POST build with choices for the active trip', handler: build.POST, fn: 'buildTrip', isResult: true,
    body: { finishActive: { tripId: 't0', leftovers: LEFTOVERS } },
    args: ['h1', 't1', { finishActive: { tripId: 't0', leftovers: LEFTOVERS, userId: 'u1' } }, AI],
  },
  {
    title: 'POST item', handler: items.POST, fn: 'addItem', isResult: true, status: 201,
    body: { name: 'milk' }, args: ['h1', 't1', { name: 'milk' }, undefined],
  },
  {
    title: 'PATCH item', handler: item.PATCH, fn: 'updateItem', isResult: true,
    body: { isChecked: true }, args: ['h1', 't1', 'i1', { isChecked: true }, 'u1', undefined],
  },
  {
    title: 'POST item with a change id', handler: items.POST, fn: 'addItem', isResult: true, status: 201,
    body: { name: 'milk', sent: { id: 'change-1' } }, args: ['h1', 't1', { name: 'milk' }, { id: 'change-1' }],
  },
  {
    title: 'PATCH item that waited', handler: item.PATCH, fn: 'updateItem', isResult: true,
    body: { quantity: 2, sent: { id: 'change-1', device: 'device-1', ageMs: 5, isLate: true, seen: { quantity: null } } },
    args: ['h1', 't1', 'i1', { quantity: 2 }, 'u1', {
      id: 'change-1', device: 'device-1', ageMs: 5, isLate: true, seen: { quantity: null },
    }],
  },
  { title: 'DELETE item', handler: item.DELETE, fn: 'removeItem', isResult: true, args: ['h1', 't1', 'i1'] },
  {
    title: 'GET universal', handler: universalItems.GET, fn: 'listUniversalItems',
    query: '&includeBought=true', args: ['h1', { includeBought: true }],
  },
  {
    title: 'POST universal', handler: universalItems.POST, fn: 'createUniversalItem', isResult: true, status: 201,
    body: { name: 'foil' }, args: ['h1', { name: 'foil' }],
  },
  {
    title: 'PATCH universal', handler: universalItem.PATCH, fn: 'updateUniversalItem', isResult: true,
    body: { isBought: true }, args: ['h1', 't1', { isBought: true }],
  },
  {
    title: 'DELETE universal', handler: universalItem.DELETE, fn: 'deleteUniversalItem', isResult: true,
    args: ['h1', 't1'],
  },
  { title: 'GET meals', handler: simpleMeals.GET, fn: 'listSimpleMeals', args: ['h1'] },
  {
    title: 'POST meal', handler: simpleMeals.POST, fn: 'createSimpleMeal', isResult: true, status: 201,
    body: meal, args: ['h1', parsedMeal],
  },
  {
    // Servings must stay unset so the saved value isn't replaced by the default.
    title: 'PATCH meal', handler: simpleMeal.PATCH, fn: 'updateSimpleMeal', isResult: true,
    body: { name: 'Nachos' }, args: ['h1', 't1', { name: 'Nachos' }],
  },
  { title: 'DELETE meal', handler: simpleMeal.DELETE, fn: 'deleteSimpleMeal', isResult: true, args: ['h1', 't1'] },
  { title: 'GET order', handler: sectionOrder.GET, fn: 'getSectionOrder', args: ['h1'] },
  {
    title: 'PUT order', handler: sectionOrder.PUT, fn: 'setSectionOrder', isResult: true,
    body: { sections: ['PRODUCE'] }, args: ['h1', ['PRODUCE']],
  },
]

describe('success paths use the session and return the service data', () => {
  it.each(cases)('$title', async ({ handler, fn, body, query, args, isResult, status = 200 }) => {
    const data = { marker: fn }
    mocked(fn).mockResolvedValue(isResult ? { ok: true, data } : data)

    const response = await call(handler, body, query)

    expect(response.status).toBe(status)
    expect(await response.json()).toEqual(data)
    expect(mocked(fn).mock.calls).toEqual([args])
  })
})

describe('invalid input answers 400 without calling the service', () => {
  it.each([
    ['POST trips', trips.POST, { text: 123 }],
    ['POST trips date', trips.POST, { text: 'a', startDate: 'soon' }],
    ['PATCH trip mixed', trip.PATCH, { action: 'finish', label: 'x', householdId: undefined }],
    ['PATCH trip action', trip.PATCH, { action: 'delete', householdId: undefined }],
    ['PATCH finish choice', trip.PATCH, { action: 'finish', leftovers: [{ ...LEFTOVERS[0], choice: 'EAT' }], householdId: undefined }],
    ['POST build choices without the trip', build.POST, { finishActive: { leftovers: LEFTOVERS } }],
    ['PATCH trip loose item', trip.PATCH, { looseItems: [{ id: 'l1', disposition: 'NEVER' }], householdId: undefined }],
    ['POST lines', recipes.POST, {}],
    ['PATCH line', recipe.PATCH, { servings: 0 }],
    ['PATCH line outcome', recipe.PATCH, { outcome: 'WEB' }],
    ['PATCH line url', recipe.PATCH, { sourceUrl: 'javascript:alert(1)' }],
    ['PATCH line extra', recipe.PATCH, { addExtra: ' ' }],
    ['PATCH line extras', recipe.PATCH, { addExtra: ['rice', ' '] }],
    ['POST read ingredients', readIngredients.POST, { lines: Array(101).fill('rice') }],
    ['PATCH household item', householdItems.PATCH, { name: ' ', inPantry: true }],
    ['POST merge without an item', merges.POST, { intoItemId: 'i2' }],
    ['POST merge with an empty name', merges.POST, { itemId: 'i1', intoItemId: 'i2', name: ' ' }],
    ['POST build', build.POST, { recurringItemIds: 'a' }],
    ['POST item', items.POST, { name: '' }],
    ['PATCH item', item.PATCH, { keepUntilBought: false }],
    ['PATCH item change id', item.PATCH, { isChecked: true, sent: { id: 'x' } }],
    ['PATCH item age', item.PATCH, { isChecked: true, sent: { id: 'change-1', ageMs: -1 } }],
    ['POST universal', universalItems.POST, { name: 'x', quantity: -1 }],
    ['PATCH universal', universalItem.PATCH, { isBought: 'yes' }],
    ['POST meal', simpleMeals.POST, { name: 'x', ingredients: [] }],
    ['PATCH meal', simpleMeal.PATCH, { servings: 0 }],
    ['PUT order', sectionOrder.PUT, { sections: ['ATTIC'] }],
    ['not JSON', build.POST, 'nope'],
  ])('%s', async (_title, handler, body) => {
    const response = await call(handler, body)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Invalid input' })
    for (const value of Object.values(service)) {
      if (vi.isMockFunction(value)) expect(value).not.toHaveBeenCalled()
    }
  })

  it.each(['0', '26', 'many'])('rejects the search limit %s', async limit => {
    expect((await call(recipeSearch.GET, undefined, `&q=soup&limit=${limit}`)).status).toBe(400)
    expect(service.searchRecipes).not.toHaveBeenCalled()
  })

  it('rejects a bad since', async () => {
    expect((await call(activeTrip.GET, undefined, '&since=yesterday')).status).toBe(400)
    expect(service.getActiveTripSnapshot).not.toHaveBeenCalled()
  })
})

it.each([
  ['POST trips', trips.POST, 'createReviewTrip', { text: 'a' }],
  ['POST lines', recipes.POST, 'addLines', { text: 'a' }],
  ['POST resolve', resolve.POST, 'resolveOpenLines', {}],
  ['PATCH line', recipe.PATCH, 'updateLine', { servings: 2 }],
  ['POST build', build.POST, 'buildTrip', {}],
] as const)('%s says when the AI failed', async (_title, handler, fn, body) => {
  mocked(fn).mockImplementation(async (...args) => {
    // The mocked model is no model at all, so the call fails.
    await (args.at(-1) as service.AiHelpers).classify!('a').catch(() => {})
    return { ok: true, data: { id: 't1' } }
  })
  expect(await (await call(handler, body)).json()).toEqual({ id: 't1', aiFailed: true })
})

it('reads typed ingredients without saving anything', async () => {
  const response = await call(readIngredients.POST, { lines: ['2 lb rice', 'Sauce:'] })
  expect(await response.json()).toEqual([{ name: 'rice', quantity: 2, unit: 'lb', optional: false }, null])
})

describe('failures through real handlers', () => {
  it('build answers 409 with the active trip when confirmation is needed', async () => {
    const activeTripInfo = { id: 't0', label: 'Last week' }
    vi.mocked(service.buildTrip).mockResolvedValue({
      ok: false, reason: 'needs_confirmation', message: 'm', activeTrip: activeTripInfo,
    })
    const response = await call(build.POST, {})
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'm', reason: 'needs_confirmation', activeTrip: activeTripInfo })
  })

  it('build answers 422 with the line ids when not buildable', async () => {
    vi.mocked(service.buildTrip).mockResolvedValue({
      ok: false, reason: 'not_buildable', message: 'm', lineIds: ['l1', 'l2'],
    })
    const response = await call(build.POST, {})
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ error: 'm', reason: 'not_buildable', lineIds: ['l1', 'l2'] })
  })

  it('answers a generic 500 when the service throws', async () => {
    vi.mocked(service.listTrips).mockRejectedValue(new Error('database detail'))
    const response = await call(trips.GET)
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Something went wrong' })
  })
})

describe('a change that waited while someone else signed in', () => {
  const session = (email: string) => ({ user: { id: 'u1', householdId: 'h1', email, name: '' } })
  const sent = (email: string) => ({ id: 'change-1', account: accountId(session(email)) })

  it.each([
    ['POST item', items.POST, { name: 'milk' }, 'addItem'],
    ['PATCH item', item.PATCH, { isChecked: true }, 'updateItem'],
  ] as const)('%s is not saved in their name', async (_, handler, body, fn) => {
    vi.mocked(auth).mockResolvedValue(session('one@example.test'))
    mocked(fn).mockResolvedValue({ ok: true, data: {} })
    expect((await call(handler, { ...body, sent: sent('two@example.test') })).status).toBe(401)
    expect(mocked(fn)).not.toHaveBeenCalled()
    expect((await call(handler, { ...body, sent: sent('One@example.test') })).ok).toBe(true)
    expect(mocked(fn).mock.calls[0].at(-1)).toEqual({ id: 'change-1' })
  })
})
