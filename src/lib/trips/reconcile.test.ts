import { describe, expect, it } from 'vitest'
import { reconcileDerivedItems, type ExistingItem } from './reconcile'
import { deriveItems } from './compose'
import type { NormalizedIngredient, StapledItem } from './types'

const derived = (overrides: Partial<StapledItem> = {}): StapledItem => ({
  origin: 'RECIPE', sourceKey: 'beef|weight', name: 'beef', quantity: 1, unit: 'lb', section: 'MEAT_POULTRY',
  mealNames: ['Chili'], isOptional: false, isStaple: false, stockCheck: 'NONE', ...overrides,
})
const existing = (overrides: Partial<ExistingItem> = {}): ExistingItem => ({
  ...derived(), id: 'item', isChecked: false, userEditedName: false, userEditedQuantity: false, userMovedSection: false,
  derivedQuantity: 1, derivedUnit: 'lb', needsMore: false, noLongerNeeded: false, ...overrides,
})

// Every refreshable field differs from the existing item.
const changed = derived({
  name: 'Beef', quantity: 24, unit: 'oz', section: 'FROZEN', mealNames: ['Chili', 'Tacos'], isOptional: true,
})
const refreshed = {
  name: 'Beef', quantity: 24, unit: 'oz', section: 'FROZEN', mealNames: ['Chili', 'Tacos'], isOptional: true,
  derivedQuantity: 24, derivedUnit: 'oz',
}
const updateFor = (item: ExistingItem, next = changed) => {
  const result = reconcileDerivedItems([item], [next])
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
    expect(reconcileDerivedItems([existing()], [derived()])).toEqual({ create: [], update: [], remove: [] })
  })

  it('creates new items and removes ones no recipe needs', () => {
    const rice = derived({ sourceKey: 'rice|volume', name: 'rice' })
    expect(reconcileDerivedItems([existing()], [rice])).toEqual({ create: [rice], update: [], remove: ['item'] })
  })

  describe('an item nothing needs any more', () => {
    const bought = existing({ isChecked: true, noLongerNeeded: true, mealNames: [] })

    it('is removed when unchecked, even if edited', () => {
      const item = existing({ userEditedName: true, userEditedQuantity: true })
      expect(reconcileDerivedItems([item], [])).toEqual({ create: [], update: [], remove: ['item'] })
    })

    it('stays when checked, marked once', () => {
      expect(reconcileDerivedItems([existing({ isChecked: true })], [])).toEqual({
        create: [], remove: [], update: [{ id: 'item', data: { noLongerNeeded: true, mealNames: [] } }],
      })
      expect(reconcileDerivedItems([bought], [])).toEqual({ create: [], update: [], remove: [] })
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
      ['amount-edited', { userEditedQuantity: true, quantity: 5 }],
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
    it('keeps an edited amount and unit', () => {
      expect(updateFor(existing({ userEditedQuantity: true, quantity: 5 }))).toEqual({ ...without('quantity', 'unit'), needsMore: true })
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
      const item = existing({ userEditedName: true, userEditedQuantity: true, userMovedSection: true })
      expect(updateFor(item)).toEqual({
        mealNames: ['Chili', 'Tacos'], isOptional: true, derivedQuantity: 24, derivedUnit: 'oz', needsMore: true,
      })
    })
  })

  it('matches a renamed item by its key, not its name', () => {
    const item = existing({ userEditedName: true, name: 'Something else' })
    expect(reconcileDerivedItems([item], [derived()])).toEqual({ create: [], update: [], remove: [] })
  })

  it('applies staple changes to undecided items', () => {
    expect(updateFor(existing(), derived({ isStaple: true }))).toEqual({ isStaple: true })
    expect(updateFor(existing(), derived({ stockCheck: 'PENDING' }))).toEqual({ stockCheck: 'PENDING' })
  })

  it('leaves items without a source key alone', () => {
    expect(reconcileDerivedItems([existing({ sourceKey: null })], [])).toEqual({ create: [], update: [], remove: [] })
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
    expect(reconcileDerivedItems(saved(derive([quiche], [eggs])), derive([], [eggs]))).toEqual({
      create: [], remove: [],
      update: [{ id: 'item0', data: { origin: 'RECURRING', quantity: 18, derivedQuantity: 18, mealNames: ['Recurring'] } }],
    })
  })

  it('adds a new recipe to an existing recurring item', () => {
    expect(reconcileDerivedItems(saved(derive([], [eggs])), derive([quiche], [eggs]))).toEqual({
      create: [], remove: [],
      update: [{ id: 'item0', data: { origin: 'RECIPE', quantity: 22, derivedQuantity: 22, mealNames: ['Quiche', 'Recurring'] } }],
    })
  })

  it('takes off only the recurring amount when the buy is unticked', () => {
    expect(reconcileDerivedItems(saved(derive([quiche], [eggs])), derive([quiche]))).toEqual({
      create: [], remove: [],
      update: [{ id: 'item0', data: { quantity: 4, derivedQuantity: 4, mealNames: ['Quiche'] } }],
    })
    expect(reconcileDerivedItems(saved(derive([], [eggs])), []).remove).toEqual(['item0'])
  })

  it('changes nothing on a rebuild with the same recipes and buys', () => {
    const items = derive([quiche], [eggs])
    expect(reconcileDerivedItems(saved(items), items)).toEqual({ create: [], update: [], remove: [] })
  })

  describe('an item without an amount', () => {
    const plain = recipe('Salad', ing('olive oil', null))
    const measured = recipe('Pasta', ing('olive oil', 2, 'tbsp'))

    it('stays the same row when a recipe with an amount joins or leaves', () => {
      const joined = reconcileDerivedItems(saved(derive([plain])), derive([plain, measured]))
      expect(joined).toMatchObject({
        create: [], remove: [], update: [{ id: 'item0', data: { sourceKey: 'olive oil|volume', quantity: 2, unit: 'tbsp' } }],
      })
      const left = reconcileDerivedItems(saved(derive([plain, measured])), derive([plain]))
      expect(left).toMatchObject({
        create: [], remove: [], update: [{ id: 'item0', data: { sourceKey: 'olive oil|count:none', quantity: null, unit: null } }],
      })
    })

    it('keeps an amount the user typed', () => {
      const items = saved(derive([plain]), { quantity: 1, userEditedQuantity: true })
      const { update } = reconcileDerivedItems(items, derive([plain, measured]))
      expect(update).toEqual([{ id: 'item0', data: {
        sourceKey: 'olive oil|volume', mealNames: ['Pasta', 'Salad'], derivedQuantity: 2, derivedUnit: 'tbsp',
      } }])
    })
  })

  it('does not carry a row over between two measured amounts', () => {
    const cups = saved(derive([recipe('A', ing('spinach', 2, 'cup'))]))
    const { create, remove } = reconcileDerivedItems(cups, derive([recipe('B', ing('spinach', 1, 'bunch'))]))
    expect([create.length, remove]).toEqual([1, ['item0']])
  })
})
