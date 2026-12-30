import { describe, expect, it } from 'vitest'
import { applyStaples, buildUniversalItems, deriveItems } from './compose'
import type { DerivedItem } from './types'

const derived = (overrides: Partial<DerivedItem> = {}): DerivedItem => ({
  origin: 'RECIPE', sourceKey: 'egg|food', name: 'Eggs', quantity: 4, unit: null, section: 'EGGS_DAIRY',
  mealNames: ['Quiche'], isOptional: false, sources: [], ...overrides,
})

describe('applyStaples', () => {
  const apply = (...staples: Parameters<typeof applyStaples>[1]) => applyStaples([derived()], staples)[0]

  it('excludes ALWAYS_HAVE staples and asks about CHECK_FIRST ones', () => {
    expect(apply({ ingredientName: 'egg', mode: 'ALWAYS_HAVE' })).toMatchObject({ isStaple: true, stockCheck: 'NONE' })
    expect(apply({ ingredientName: 'EGGS', mode: 'CHECK_FIRST' })).toMatchObject({ isStaple: false, stockCheck: 'PENDING' })
  })

  it('matches other wordings of the food, also in staples saved earlier', () => {
    expect(apply({ ingredientName: 'large eggs, beaten', mode: 'ALWAYS_HAVE' }).isStaple).toBe(true)
  })

  it('follows the synonyms', () => {
    const synonyms = new Map([['hen fruit', 'eggs']])
    expect(applyStaples([derived()], [{ ingredientName: 'hen fruit', mode: 'ALWAYS_HAVE' }], synonyms)[0].isStaple).toBe(true)
  })

  it('matches whole names only', () => {
    expect(apply({ ingredientName: 'egg noodles', mode: 'ALWAYS_HAVE' })).toMatchObject({ isStaple: false, stockCheck: 'NONE' })
  })

  it('lets ALWAYS_HAVE win when two spellings disagree', () => {
    const always = { ingredientName: 'egg', mode: 'ALWAYS_HAVE' as const }
    const check = { ingredientName: 'eggs', mode: 'CHECK_FIRST' as const }
    expect(apply(always, check).isStaple).toBe(true)
    expect(apply(check, always).isStaple).toBe(true)
  })
})

describe('deriveItems', () => {
  const eggs = { name: 'eggs', quantity: 4, unit: null, section: 'EGGS_DAIRY' as const, optional: false }
  const quiche = { recipeName: 'Quiche', origin: 'RECIPE' as const, ingredients: [eggs] }
  const buy = { name: 'eggs', quantity: 18, unit: null, section: 'EGGS_DAIRY' as const }
  const derive = (mode: 'ALWAYS_HAVE' | 'CHECK_FIRST', recurring: typeof buy[]) =>
    deriveItems([quiche], recurring, {
      synonyms: new Map(), sectionOverrides: new Map(), staples: [{ ingredientName: 'eggs', mode }],
    })

  it('merges recipes and recurring buys, then applies the staples', () => {
    expect(derive('ALWAYS_HAVE', [])).toMatchObject([{ origin: 'RECIPE', quantity: 4, isStaple: true }])
    expect(derive('CHECK_FIRST', [])).toMatchObject([{ quantity: 4, stockCheck: 'PENDING' }])
  })

  it.each(['ALWAYS_HAVE', 'CHECK_FIRST'] as const)('does not hold back a ticked recurring buy that is a %s staple', mode => {
    expect(derive(mode, [buy])).toMatchObject([{ quantity: 22, isStaple: false, stockCheck: 'NONE' }])
  })
})

describe('buildUniversalItems', () => {
  const lamp = { id: 'u1', name: 'Lamp', quantity: 1, unit: null, section: 'OTHER' as const, boughtAt: null }

  it('builds rows for unbought items only', () => {
    expect(buildUniversalItems([lamp, { ...lamp, id: 'u2', boughtAt: new Date() }])).toEqual([{
      sourceKey: null, name: 'Lamp', quantity: 1, unit: null, section: 'OTHER', mealNames: [],
      isOptional: false, isStaple: false, stockCheck: 'NONE', origin: 'UNIVERSAL', universalItemId: 'u1',
    }])
  })

  it('adds each item once, by id and not by name', () => {
    expect(buildUniversalItems([lamp, lamp, { ...lamp, id: 'u2' }]).map(i => i.universalItemId)).toEqual(['u1', 'u2'])
    expect(buildUniversalItems([lamp], ['u1'])).toEqual([])
  })
})
