import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseOutline } from './parse-lines'
import {
  CANDIDATE_THRESHOLD, MATCH_MARGIN, MATCH_THRESHOLD, MAX_CANDIDATES,
  resolveLines, type Catalog, type ClassifyLine,
} from './resolve'

const named = (...names: string[]) => names.map(name => ({ id: name, name }))
const resolveOne = async (text: string, catalog: Partial<Catalog>, classify?: ClassifyLine) =>
  (await resolveLines(parseOutline(text).meals, { recipes: [], simpleMeals: [], ...catalog }, { classify }))[0]

afterEach(() => vi.restoreAllMocks())

describe('resolveLines', () => {
  it('uses the agreed thresholds', () => {
    expect([MATCH_THRESHOLD, MATCH_MARGIN, CANDIDATE_THRESHOLD, MAX_CANDIDATES]).toEqual([0.85, 0.1, 0.6, 5])
  })

  it('matches a clear winner', async () => {
    expect(await resolveOne('- chicken tikka masala', { recipes: named('Chicken Tikka Masala', 'Beef Stew') })).toEqual({
      sourceLine: '- chicken tikka masala',
      kind: 'RECIPE',
      status: 'MATCHED',
      confidence: 1,
      recipeId: 'Chicken Tikka Masala',
      simpleMealId: null,
      candidateRecipeIds: [],
      draftSimpleMeal: null,
      sourceHint: null,
      extraItems: [],
    })
  })

  it('matches when the lead is exactly the margin', async () => {
    // 1 against 0.9: ten words shared out of ten and ten, versus nine.
    const words = 'ab cd ef gh ij kl mn op qr st'
    const line = await resolveOne(words, { recipes: named(words, words.replace('st', 'zz')) })
    expect(line).toMatchObject({ status: 'MATCHED', recipeId: words })
  })

  it('asks when two candidates are too close, best first', async () => {
    const words = 'ab cd ef gh ij kl mn op qr st uv'
    const close = words.replace('uv', 'zz')
    expect(await resolveOne(words, { recipes: named(close, words) })).toMatchObject({
      kind: 'RECIPE', status: 'NEEDS_PICK', recipeId: null, candidateRecipeIds: [words, close],
    })
  })

  it('asks when two recipes have the same name', async () => {
    const recipes = [{ id: 'a', name: 'Chili' }, { id: 'b', name: 'Chili' }]
    expect(await resolveOne('chili', { recipes })).toMatchObject({ status: 'NEEDS_PICK', candidateRecipeIds: ['a', 'b'] })
  })

  it('asks about a single candidate below the match threshold', async () => {
    const classify = vi.fn()
    expect(await resolveOne('chicken tikka', { recipes: named('Chicken Tikka Masala') }, classify)).toMatchObject({
      status: 'NEEDS_PICK', candidateRecipeIds: ['Chicken Tikka Masala'],
    })
    expect(classify).not.toHaveBeenCalled()
  })

  it('treats a score of exactly 0.6 as a candidate and lower scores as none', async () => {
    // 2 * 3 / (5 + 5) = 0.6
    expect(await resolveOne('ab cd ef gh ij', { recipes: named('ab cd ef xx yy') })).toMatchObject({ status: 'NEEDS_PICK' })
    expect(await resolveOne('chicken soup', { recipes: named('chicken stew') })).toMatchObject({ status: 'UNMATCHED' })
  })

  it('returns at most five candidates', async () => {
    const recipes = ['a1', 'b1', 'c1', 'd1', 'e1', 'f1'].map(x => ({ id: x, name: `Beef Chili ${x}` }))
    expect((await resolveOne('beef chili', { recipes })).candidateRecipeIds).toHaveLength(5)
  })

  describe('with realistic recipe names', () => {
    const recipes = named(
      'Sheet Pan Chicken Fajitas', 'Crispy Baked Salmon with Lemon Dill Sauce', 'Baked Salmon Burgers',
      'Chicken Tikka Masala', 'Slow Cooker Beef Stew', 'Creamy Tuscan Chicken Pasta', 'Turkey Chili'
    )

    it.each([
      ['fajitas', ['Sheet Pan Chicken Fajitas']],
      ['stew', ['Slow Cooker Beef Stew']],
      ['tuscan chicken', ['Creamy Tuscan Chicken Pasta']],
      ['baked salmon', ['Baked Salmon Burgers', 'Crispy Baked Salmon with Lemon Dill Sauce']],
    ])('offers the recipes containing %j without classifying it', async (text, expected) => {
      const classify = vi.fn()
      expect(await resolveOne(text, { recipes }, classify)).toMatchObject({
        status: 'NEEDS_PICK', recipeId: null, candidateRecipeIds: expected,
      })
      expect(classify).not.toHaveBeenCalled()
    })

    it.each([
      ['Sheet Pan Chicken Fajitas', 'Sheet Pan Chicken Fajitas'],
      ['sheet pan chiken fajita', 'Sheet Pan Chicken Fajitas'],
      ['Crispy baked salmon w/ lemon dill sauce', 'Crispy Baked Salmon with Lemon Dill Sauce'],
      ['turkey chilli', 'Turkey Chili'],
    ])('still matches %j outright', async (text, id) => {
      expect(await resolveOne(text, { recipes })).toMatchObject({ status: 'MATCHED', recipeId: id })
    })

    it('needs every word of the line to be in the name', async () => {
      expect(await resolveOne('shrimp fajitas', { recipes })).toMatchObject({ status: 'UNMATCHED' })
    })

    it('returns at most five containing recipes, closest first', async () => {
      const many = named(...['a1 b1 c1', 'a1 b1', 'a1', 'd1 e1 f1', 'g1 h1 i1', 'j1 k1 l1'].map(x => `Tacos ${x}`))
      const { candidateRecipeIds } = await resolveOne('tacos', { recipes: many })
      expect(candidateRecipeIds).toHaveLength(5)
      expect(candidateRecipeIds.slice(0, 2)).toEqual(['Tacos a1', 'Tacos a1 b1'])
    })
  })

  it('prefers an exactly named saved simple meal over a recipe', async () => {
    const line = await resolveOne('taco night', { recipes: named('Taco Night'), simpleMeals: [{ id: 'meal', name: 'Tacos Night' }] })
    expect(line).toMatchObject({ kind: 'SIMPLE_MEAL', status: 'MATCHED', simpleMealId: 'meal', recipeId: null, confidence: 1 })
  })

  it('suggests a close simple meal without listing it as a recipe', async () => {
    const line = await resolveOne('salmon rice', { simpleMeals: named('salmon rice broccoli') })
    expect(line).toMatchObject({
      kind: 'SIMPLE_MEAL', status: 'NEEDS_PICK', simpleMealId: 'salmon rice broccoli', candidateRecipeIds: [],
    })
  })

  describe('with no candidate', () => {
    const ingredients = [{ name: 'salmon', quantity: 1, unit: 'lb', section: 'OTHER' as const, optional: false }]

    it('returns the drafted simple meal from classify', async () => {
      const classify = vi.fn(async () => ({ kind: 'SIMPLE_MEAL' as const, name: 'Salmon', ingredients, servings: 2 }))
      expect(await resolveOne('1. salmon dinner', {}, classify)).toMatchObject({
        kind: 'SIMPLE_MEAL', status: 'MATCHED', simpleMealId: null, confidence: null,
        draftSimpleMeal: { name: 'Salmon', ingredients, servings: 2 },
      })
      expect(classify).toHaveBeenCalledWith('salmon dinner')
    })

    it('is unmatched when classify says so, is missing, or throws', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const unmatched = { kind: 'UNRESOLVED', status: 'UNMATCHED', draftSimpleMeal: null }
      expect(await resolveOne('Beef Wellington', {}, async () => ({ kind: 'UNRESOLVED' }))).toMatchObject(unmatched)
      expect(await resolveOne('Beef Wellington', {})).toMatchObject(unmatched)
      expect(await resolveOne('Beef Wellington', {}, async () => { throw new Error('down') })).toMatchObject(unmatched)
    })
  })

  describe('with a source hint or listed items', () => {
    const items = '\n\tpita\n\t2 cucumbers'
    const ingredients = [
      { name: 'pita', quantity: null, unit: null, section: 'BREAD_BAKERY', optional: false },
      { name: 'cucumbers', quantity: 2, unit: null, section: 'PRODUCE', optional: false },
    ]

    it('looks only among recipes for a Paprika line', async () => {
      const classify = vi.fn()
      const simpleMeals = named('Soba Noodles')
      expect(await resolveOne('Soba Noodles (Paprika?)', { simpleMeals }, classify))
        .toMatchObject({ status: 'UNMATCHED', sourceHint: 'PAPRIKA', simpleMealId: null })
      expect(await resolveOne(`Soba Noodles (Paprika?)${items}`, { simpleMeals }, classify))
        .toMatchObject({ status: 'UNMATCHED', extraItems: ['pita', '2 cucumbers'] })
      expect(await resolveOne('Soba Noodles - Paprika', { simpleMeals, recipes: named('Soba Noodles') }))
        .toMatchObject({ status: 'MATCHED', recipeId: 'Soba Noodles' })
      expect(classify).not.toHaveBeenCalled()
    })

    it('does not guess a web recipe without items', async () => {
      const classify = vi.fn()
      expect(await resolveOne('Dumpling bake (Youtube)', {}, classify)).toMatchObject({ status: 'UNMATCHED', sourceHint: 'WEB' })
      expect(classify).not.toHaveBeenCalled()
      expect(await resolveOne(`Dumpling bake (Youtube)${items}`, {})).toMatchObject({ status: 'MATCHED', sourceHint: 'WEB' })
    })

    it('keeps the items as extras of a recipe, matched or not yet picked', async () => {
      const recipes = named('Greek Chicken Gyros Bowl')
      expect(await resolveOne(`greek chicken gyros bowl${items}`, { recipes }))
        .toMatchObject({ status: 'MATCHED', draftSimpleMeal: null, extraItems: ['pita', '2 cucumbers'] })
      expect(await resolveOne(`gyros${items}`, { recipes }))
        .toMatchObject({ status: 'NEEDS_PICK', draftSimpleMeal: null, extraItems: ['pita', '2 cucumbers'] })
    })

    it('makes a simple meal of exactly the items when no recipe matches', async () => {
      const classify = vi.fn()
      expect(await resolveOne(`Gyros${items}`, { simpleMeals: named('Chicken Gyros Night') }, classify)).toMatchObject({
        kind: 'SIMPLE_MEAL', status: 'MATCHED', simpleMealId: null, draftSimpleMeal: { name: 'Gyros', servings: 2, ingredients },
      })
      expect(classify).not.toHaveBeenCalled()
    })

    it('links the saved meal of that name along with the new items', async () => {
      expect(await resolveOne(`gyros${items}`, { simpleMeals: [{ id: 'meal', name: 'Gyros' }] })).toMatchObject({
        status: 'MATCHED', simpleMealId: 'meal', draftSimpleMeal: { name: 'Gyros', ingredients },
      })
    })

    it('prefers a recipe whose name looks like a meal with items', async () => {
      const recipes = named('Salmon - Garlic, Butter')
      expect(await resolveOne('salmon - garlic, butter', { recipes }))
        .toMatchObject({ status: 'MATCHED', recipeId: 'Salmon - Garlic, Butter', extraItems: [] })
    })
  })

  it('keeps line order, and one failing line does not affect the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const classify: ClassifyLine = async () => { throw new Error('down') }
    const lines = await resolveLines(parseOutline('mystery\nchili').meals, { recipes: named('Chili'), simpleMeals: [] }, { classify })
    expect(lines.map(l => l.status)).toEqual(['UNMATCHED', 'MATCHED'])
  })
})
