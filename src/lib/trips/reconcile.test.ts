import { describe, expect, it } from 'vitest'
import { reconcileDerivedItems, type ExistingItem } from './reconcile'
import { deriveItems } from './compose'
import type { NormalizedIngredient, StapledItem } from './types'

const derived = (overrides: Partial<StapledItem> = {}): StapledItem => ({
  origin: 'RECIPE', sourceKey: 'beef|food', name: 'beef', quantity: 1, unit: 'lb', section: 'MEAT_POULTRY',
  mealNames: ['Chili'], isOptional: false, isStaple: false, stockCheck: 'NONE',
  sources: [{ recipe: 'Chili', name: 'beef', quantity: overrides.quantity ?? 1, unit: overrides.unit ?? 'lb' }], ...overrides,
})
const existing = (overrides: Partial<ExistingItem> = {}): ExistingItem => ({
  ...derived(), id: 'item', isChecked: false, userEditedName: false, userEditedQuantity: false, userMovedSection: false,
  derivedQuantity: 1, derivedUnit: 'lb', needsMore: false, noLongerNeeded: false, sources: null, ...overrides,
})

/** The result without the amounts per recipe, which have tests of their own. */
function reconcile(...args: Parameters<typeof reconcileDerivedItems<StapledItem>>) {
  const { create, update, remove } = reconcileDerivedItems(...args)
  const changes = update.map(({ id, data }) => {
    const rest = { ...data }
    delete rest.sources
    return { id, data: rest }
  })
  return { create, remove, update: changes.filter(({ data }) => Object.keys(data).length > 0) }
}

// Every refreshable field differs from the existing item.
const changed = derived({
  name: 'Beef', quantity: 24, unit: 'oz', section: 'FROZEN', mealNames: ['Chili', 'Tacos'], isOptional: true,
})
const refreshed = {
  name: 'Beef', quantity: 24, unit: 'oz', section: 'FROZEN', mealNames: ['Chili', 'Tacos'], isOptional: true,
  derivedQuantity: 24, derivedUnit: 'oz',
}
const updateFor = (item: ExistingItem, next = changed) => {
  const result = reconcile([item], [next])
  expect(result.create).toEqual([])
  expect(result.remove).toEqual([])
  return result.update[0]?.data
}
const without = (...keys: (keyof typeof refreshed)[]) =>
  Object.fromEntries(Object.entries(refreshed).filter(([key]) => !keys.includes(key as keyof typeof refreshed)))

describe('reconcileDerivedItems', () => {
  it('refreshes every derived field of an untouched item', () => {
    expect(updateFor(existing())).toEqual(refreshed)
  })

  it('writes nothing when nothing changed', () => {
    expect(reconcile([existing()], [derived()])).toEqual({ create: [], update: [], remove: [] })
  })

  it('creates new items and removes ones no recipe needs', () => {
    const rice = derived({ sourceKey: 'rice|food', name: 'rice' })
    expect(reconcile([existing()], [rice])).toEqual({ create: [rice], update: [], remove: ['item'] })
  })

  describe('an item nothing needs any more', () => {
    const bought = existing({ isChecked: true, noLongerNeeded: true, mealNames: [] })

    it('is removed when unchecked, even if edited', () => {
      const item = existing({ userEditedName: true, userEditedQuantity: true })
      expect(reconcile([item], [])).toEqual({ create: [], update: [], remove: ['item'] })
    })

    it('stays when checked, marked once', () => {
      expect(reconcile([existing({ isChecked: true })], [])).toEqual({
        create: [], remove: [], update: [{ id: 'item', data: { noLongerNeeded: true, mealNames: [] } }],
      })
      expect(reconcile([bought], [])).toEqual({ create: [], update: [], remove: [] })
    })

    it('is a normal match when the need returns, and needs more only for a larger amount', () => {
      expect(updateFor(bought, derived())).toEqual({ noLongerNeeded: false, mealNames: ['Chili'] })
      expect(updateFor(bought, derived({ quantity: 2 })))
        .toEqual({ noLongerNeeded: false, mealNames: ['Chili'], derivedQuantity: 2, needsMore: true })
    })
  })

  describe('a need that rises', () => {
    const more = derived({ quantity: 2 })

    it.each([
      ['checked', { isChecked: true }],
      ['amount-edited', { userEditedQuantity: true, quantity: 1.5 }],
      ['HAVE', { stockCheck: 'HAVE' as const }],
    ])('marks a %s item and leaves its amount', (_case, overrides) => {
      expect(updateFor(existing(overrides), more)).toEqual({ derivedQuantity: 2, needsMore: true })
    })

    it('only refreshes an untouched item', () => {
      for (const item of [existing(), existing({ stockCheck: 'NEED' })]) {
        expect(updateFor(item, more)).toEqual({ quantity: 2, derivedQuantity: 2 })
      }
    })

    it('is not seen in a fall, an unknown earlier amount, or another unit for the same amount', () => {
      const checked = existing({ isChecked: true })
      expect(updateFor(checked, derived({ quantity: 0.5 }))).not.toHaveProperty('needsMore')
      expect(updateFor({ ...checked, derivedQuantity: null }, more)).not.toHaveProperty('needsMore')
      expect(updateFor(checked, derived({ quantity: 16, unit: 'oz' }))).not.toHaveProperty('needsMore')
    })

    it('keeps the mark and the amount on the next rebuild', () => {
      expect(updateFor(existing({ isChecked: true, needsMore: true, derivedQuantity: 2 }), more)).toBeUndefined()
    })
  })

  describe('user edits that survive', () => {
    it('keeps an edited amount and unit, and asks for more only when it is not enough', () => {
      expect(updateFor(existing({ userEditedQuantity: true, quantity: 5 }))).toEqual(without('quantity', 'unit'))
      expect(updateFor(existing({ userEditedQuantity: true, quantity: 0.5 })))
        .toEqual({ ...without('quantity', 'unit'), needsMore: true })
    })

    it('keeps an edited name', () => {
      expect(updateFor(existing({ userEditedName: true, name: 'Ground chuck' }))).toEqual(without('name'))
    })

    it('keeps a moved section', () => {
      expect(updateFor(existing({ userMovedSection: true, section: 'DELI_CHEESE' }))).toEqual(without('section'))
    })

    it('keeps check-offs, who checked, and hides', () => {
      const item = { ...existing(), isChecked: true, checkedByUserId: 'user', isHidden: true }
      const data = updateFor(item)
      expect(data).toEqual({ ...without('quantity', 'unit'), needsMore: true })
      for (const field of ['isChecked', 'checkedByUserId', 'isHidden']) expect(data).not.toHaveProperty(field)
    })

    it.each(['HAVE', 'NEED'] as const)('keeps the stock decision %s', stockCheck => {
      expect(updateFor(existing({ stockCheck }), derived({ stockCheck: 'PENDING' }))).toBeUndefined()
      expect(updateFor(existing({ stockCheck }), derived({ stockCheck: 'NONE' }))).toBeUndefined()
    })

    it('still refreshes the meal names when everything else was edited', () => {
      const item = existing({ userEditedName: true, userEditedQuantity: true, quantity: 1, userMovedSection: true })
      expect(updateFor(item)).toEqual({
        mealNames: ['Chili', 'Tacos'], isOptional: true, derivedQuantity: 24, derivedUnit: 'oz', needsMore: true,
      })
    })
  })

  it('matches a renamed item by its key, not its name', () => {
    const item = existing({ userEditedName: true, name: 'Something else' })
    expect(reconcile([item], [derived()])).toEqual({ create: [], update: [], remove: [] })
  })

  it('applies staple changes to undecided items', () => {
    expect(updateFor(existing(), derived({ isStaple: true }))).toEqual({ isStaple: true })
    expect(updateFor(existing(), derived({ stockCheck: 'PENDING' }))).toEqual({ stockCheck: 'PENDING' })
  })

  it('leaves items without a source key alone', () => {
    expect(reconcile([existing({ sourceKey: null })], [])).toEqual({ create: [], update: [], remove: [] })
  })
})

describe('reconcile across rebuilds', () => {
  const ing = (name: string, quantity: number | null, unit: string | null = null): NormalizedIngredient =>
    ({ name, quantity, unit, section: 'OTHER', optional: false })
  const recipe = (recipeName: string, ...ingredients: NormalizedIngredient[]) =>
    ({ recipeName, origin: 'RECIPE' as const, ingredients })
  const derive = (recipes: ReturnType<typeof recipe>[], recurring: Parameters<typeof deriveItems>[1] = []) =>
    deriveItems(recipes, recurring, { synonyms: new Map(), sectionOverrides: new Map(), staples: [] })
  const saved = (items: StapledItem[], overrides: Partial<ExistingItem> = {}) =>
    items.map((item, i) => existing({
      ...item, id: `item${i}`, derivedQuantity: item.quantity, derivedUnit: item.unit, ...overrides,
    }))

  const quiche = recipe('Quiche', ing('eggs', 4))
  const eggs = { name: 'eggs', quantity: 18, unit: null, section: 'OTHER' as const }

  it('keeps the recurring amount when the recipe sharing its key is removed', () => {
    expect(reconcile(saved(derive([quiche], [eggs])), derive([], [eggs]))).toEqual({
      create: [], remove: [],
      update: [{ id: 'item0', data: { origin: 'RECURRING', quantity: 18, derivedQuantity: 18, mealNames: ['Recurring'] } }],
    })
  })

  it('adds a new recipe to an existing recurring item', () => {
    expect(reconcile(saved(derive([], [eggs])), derive([quiche], [eggs]))).toEqual({
      create: [], remove: [],
      update: [{ id: 'item0', data: { origin: 'RECIPE', quantity: 22, derivedQuantity: 22, mealNames: ['Quiche', 'Recurring'] } }],
    })
  })

  it('takes off only the recurring amount when the buy is unticked', () => {
    expect(reconcile(saved(derive([quiche], [eggs])), derive([quiche]))).toEqual({
      create: [], remove: [],
      update: [{ id: 'item0', data: { quantity: 4, derivedQuantity: 4, mealNames: ['Quiche'] } }],
    })
    expect(reconcile(saved(derive([], [eggs])), []).remove).toEqual(['item0'])
  })

  it('changes nothing on a rebuild with the same recipes and buys', () => {
    const items = derive([quiche], [eggs])
    expect(reconcile(saved(items), items)).toEqual({ create: [], update: [], remove: [] })
  })

  describe('an item without an amount', () => {
    const plain = recipe('Salad', ing('olive oil', null))
    const measured = recipe('Pasta', ing('olive oil', 2, 'tbsp'))

    it('stays the same row when a recipe with an amount joins or leaves', () => {
      const joined = reconcile(saved(derive([plain])), derive([plain, measured]))
      expect(joined).toMatchObject({
        create: [], remove: [], update: [{ id: 'item0', data: { quantity: 2, unit: 'tbsp' } }],
      })
      const left = reconcile(saved(derive([plain, measured])), derive([plain]))
      expect(left).toMatchObject({
        create: [], remove: [], update: [{ id: 'item0', data: { quantity: null, unit: null } }],
      })
    })

    it('keeps an amount the user typed', () => {
      const items = saved(derive([plain]), { quantity: 1, userEditedQuantity: true })
      const { update } = reconcile(items, derive([plain, measured]))
      expect(update).toEqual([{ id: 'item0', data: {
        mealNames: ['Salad', 'Pasta'], derivedQuantity: 2, derivedUnit: 'tbsp',
      } }])
    })
  })

  it('keeps the row when the amount changes to another kind of unit', () => {
    const cups = saved(derive([recipe('A', ing('spinach', 2, 'cup'))]), { isChecked: true })
    const { create, remove, update } = reconcile(cups, derive([recipe('B', ing('spinach', 1, 'bag'))]))
    expect([create, remove]).toEqual([[], []])
    // Two cups are a bag, so nothing more is needed.
    expect(update[0].data).not.toHaveProperty('needsMore')
  })

  it('does not ask for more while the store amount is the same', () => {
    const row = (cups: number) => derive([recipe('A', ing('chopped cilantro', cups, 'cup'))])
    const bought = saved(row(0.25), { isChecked: true })
    expect(reconcile(bought, row(0.5)).update[0].data).not.toHaveProperty('needsMore')
    expect(reconcile(bought, row(4)).update[0].data).toMatchObject({ needsMore: true })
  })

  it('stores the amounts per recipe, and only when they changed', () => {
    const items = derive([quiche])
    const [row] = saved(items, { sources: null })
    const { update } = reconcileDerivedItems([row], items)
    expect(update).toEqual([{ id: 'item0', data: { sources: [{ recipe: 'Quiche', name: 'eggs', quantity: 4, unit: null }] } }])
    expect(reconcileDerivedItems([{ ...row, sources: items[0].sources }], items).update).toEqual([])
  })
})

describe('rows from before foods were recognized', () => {
  const ing = (name: string, quantity: number | null, unit: string | null = null): NormalizedIngredient =>
    ({ name, quantity, unit, section: 'PRODUCE', optional: false })
  const derive = (ingredients: NormalizedIngredient[], synonyms = new Map<string, string>()) =>
    deriveItems([{ recipeName: 'Chili', origin: 'RECIPE', ingredients }], [], { synonyms, sectionOverrides: new Map(), staples: [] })
  /** As the old code stored them. */
  const old = (id: string, name: string, sourceKey: string, quantity: number | null, unit: string | null, overrides: Partial<ExistingItem> = {}) =>
    existing({
      id, name, sourceKey, quantity, unit, derivedQuantity: quantity, derivedUnit: unit, section: 'PRODUCE', ...overrides,
    })
  const garlic = [ing('garlic', 3, 'clove'), ing('garlic minced', 1, 'tbsp')]
  const oldGarlic = (first: Partial<ExistingItem> = {}, second: Partial<ExistingItem> = {}) => [
    old('a', 'garlic', 'garlic|count:clove', 3, 'clove', first),
    old('b', 'garlic minced', 'garlic minced|volume', 1, 'tbsp', second),
  ]

  it('keep their check-off, edits, hide and section under the new key', () => {
    const row = old('a', 'chopped fresh cilantro', 'chopped fresh cilantro|volume', 0.5, 'cup', {
      isChecked: true, isHidden: true, userEditedName: true, name: 'Koriander', userEditedQuantity: true, quantity: 2,
      userMovedSection: true, section: 'ASIAN_STORE',
    })
    const { create, remove, update } = reconcile([row], derive([ing('chopped fresh cilantro', 0.5, 'cup')]))
    expect([create, remove]).toEqual([[], []])
    expect(update).toEqual([{ id: 'a', data: { sourceKey: 'cilantro|food' } }])
  })

  it('become one row, bought only when all were', () => {
    const merged = (first: Partial<ExistingItem>, second: Partial<ExistingItem>) => {
      const { create, remove, update, replacedBy } = reconcileDerivedItems(oldGarlic(first, second), derive(garlic))
      expect(create).toEqual([])
      expect(remove).toEqual(['b'])
      expect([...replacedBy]).toEqual([['b', 'a']])
      return update[0]
    }
    const bought = { isChecked: true, checkedByUserId: 'user' }
    expect(merged(bought, bought)).toMatchObject({ id: 'a', data: { sourceKey: 'garlic|food' } })
    expect(merged(bought, bought).data).not.toHaveProperty('isChecked')
    expect(merged(bought, bought).data).not.toHaveProperty('needsMore')
    expect(merged(bought, {}).data).toMatchObject({ isChecked: false, checkedByUserId: null })
    expect(merged({}, bought).data).not.toHaveProperty('isChecked')
  })

  it('stay hidden only when all were, and a hidden one does not hold up a bought one', () => {
    const fold = (first: Partial<ExistingItem>, second: Partial<ExistingItem>) => {
      const rows = oldGarlic(first, second)
      const { update } = reconcile(rows, derive(garlic))
      const { id, data } = update[0]
      return { ...rows.find(row => row.id === id), ...data }
    }
    expect(fold({ isHidden: true }, { isHidden: true })).toMatchObject({ isHidden: true })
    expect(fold({ isHidden: true }, {})).toMatchObject({ id: 'b', isHidden: false, isChecked: false })
    expect(fold({ isHidden: true }, { isChecked: true })).toMatchObject({ id: 'b', isHidden: false, isChecked: true })
  })

  it('keep what the user typed on any of them', () => {
    const { update } = reconcile(oldGarlic({}, {
      userEditedName: true, name: 'Garlic (organic)', userEditedQuantity: true, quantity: 2, unit: 'head',
      userMovedSection: true, section: 'COSTCO',
    }), derive(garlic))
    expect(update[0]).toMatchObject({ id: 'a', data: {
      name: 'Garlic (organic)', userEditedName: true, quantity: 2, unit: 'head', userEditedQuantity: true,
      section: 'COSTCO', userMovedSection: true,
    } })
    // Two heads are enough for all of it.
    expect(update[0].data).not.toHaveProperty('needsMore')
  })

  it('need it when one of them was answered so', () => {
    const { update } = reconcile(oldGarlic({ stockCheck: 'HAVE' }, { stockCheck: 'NEED' }), derive(garlic))
    expect(update[0].data).toMatchObject({ stockCheck: 'NEED' })
  })

  it('are found by the kind of unit where that says which food it is', () => {
    const rows = [
      old('fresh', 'thyme', 'thyme|count:sprig', 3, 'sprig', { isChecked: true }),
      old('dried', 'thyme', 'thyme|volume', 1, 'tsp'),
      old('canned', 'tomatoes', 'tomato|count:can', 2, 'can', { isChecked: true }),
      old('raw', 'tomatoes', 'tomato|count:none', 2, null),
    ]
    const { create, remove, update } = reconcile(rows, derive([
      ing('thyme', 3, 'sprig'), ing('thyme', 1, 'tsp'), ing('tomatoes', 2, 'can'), ing('tomatoes', 2),
    ]))
    expect([create, remove]).toEqual([[], []])
    expect(update.map(({ id, data }) => [id, data.sourceKey])).toEqual([
      ['fresh', 'fresh thyme|food'], ['dried', 'dried thyme|food'], ['canned', 'canned tomato|food'], ['raw', 'tomato|food'],
    ])
    for (const { data } of update) expect(data).not.toHaveProperty('needsMore')
  })

  it('split where one line named two foods, and both keep the check-off', () => {
    const row = old('a', 'salt and pepper', 'salt and pepper|count:none', null, null, { isChecked: true, checkedByUserId: 'user' })
    const { create, remove, update } = reconcile([row], derive([ing('salt and pepper', null)]))
    expect(remove).toEqual([])
    expect(update).toMatchObject([{ id: 'a', data: { sourceKey: 'salt|food', name: 'salt' } }])
    expect(create).toMatchObject([{ sourceKey: 'black pepper|food', carried: { isChecked: true, checkedByUserId: 'user' } }])
  })

  it('become one when the household gives two foods one name', () => {
    const rows = [
      old('a', 'yellow onion', 'yellow onion|food', 1, null, { isChecked: true }),
      old('b', 'onion', 'onion|food', 1, null, { isChecked: true }),
    ]
    const synonyms = new Map([['yellow onion', 'onion']])
    const { create, remove } = reconcile(rows, derive([ing('yellow onion', 1), ing('onion', 1)], synonyms), synonyms)
    expect([create, remove]).toEqual([[], ['b']])
  })

  it('ask for no more when a recipe gives no number', () => {
    const source = (recipe: string, quantity: number | null) => ({ recipe, name: 'avocado', quantity, unit: null })
    const next = derived({
      sourceKey: 'avocado|food', name: 'avocado', quantity: 1, unit: null, sources: [source('Tacos', 1), source('Bowl', null)],
    })
    const row = old('a', 'avocado', 'avocado|count:none', 1, null, { isChecked: true })
    expect(reconcile([row], [next]).update[0].data).not.toHaveProperty('needsMore')
    // Once the recipes' amounts are known, another recipe counts.
    const known = { ...row, sourceKey: 'avocado|food', sources: [source('Tacos', 1)] }
    expect(reconcile([known], [next]).update[0].data).toMatchObject({ needsMore: true })
  })
})
