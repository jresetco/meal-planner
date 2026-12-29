import { describe, expect, it } from 'vitest'
import type { SavedMeal } from '@/components/trips/data/types'
import { emptyRow, readForm, toForm } from './meal-form'

const meal: SavedMeal = {
  id: 'm1', name: 'Chicken Gyros', servings: 4,
  ingredients: [
    { name: 'pita', quantity: 1.432, unit: 'lb', section: 'BREAD_BAKERY', optional: false },
    { name: 'feta', quantity: null, unit: null, section: 'DELI_CHEESE', optional: true },
  ],
}

describe('readForm', () => {
  it('gives back a saved meal that was not changed', () => {
    const { name, servings, ingredients } = meal
    expect(readForm(toForm(meal))).toEqual({ meal: { name, servings, ingredients } })
  })

  it('lets the server choose the section of a renamed ingredient', () => {
    const form = toForm(meal)
    form.rows[1].name = 'cucumber'
    expect(readForm(form)).toMatchObject({ meal: { ingredients: [{ section: 'BREAD_BAKERY' }, { section: undefined }] } })
  })

  it('reads amounts and skips blank rows', () => {
    const form = { name: ' Tacos ', servings: '3', rows: [{ ...emptyRow(), name: 'beef', amount: '1 1/2 lb' }, emptyRow()] }
    expect(readForm(form)).toEqual({
      meal: { name: 'Tacos', servings: 3, ingredients: [{ name: 'beef', quantity: 1.5, unit: 'lb', optional: false }] },
    })
  })

  it('says what is wrong', () => {
    const row = { ...emptyRow(), name: 'beef', amount: '2-3' }
    expect(readForm({ name: '', servings: '2', rows: [row] })).toEqual({ error: 'Enter a name.' })
    expect(readForm({ name: 'Tacos', servings: '1.5', rows: [row] })).toMatchObject({ error: expect.stringContaining('Servings') })
    expect(readForm({ name: 'Tacos', servings: '2', rows: [row] })).toMatchObject({ rowKey: row.key })
    expect(readForm({ name: 'Tacos', servings: '2', rows: [emptyRow()] })).toEqual({ error: 'Add at least one ingredient.' })
  })
})
