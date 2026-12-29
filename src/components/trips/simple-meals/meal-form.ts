/** What is typed in the simple meal editor, and the meal it stands for. Pure functions. */
import { formatAmount, parseAmount } from '@/components/trips/amounts'
import type { NewSimpleMeal, SavedMeal } from '@/components/trips/data/types'

type SavedIngredient = SavedMeal['ingredients'][number]

export interface IngredientRow {
  /** For React, and to name the row's fields. */
  key: number
  name: string
  amount: string
  /** The saved ingredient this row started as. */
  saved?: SavedIngredient
}

export interface MealForm {
  name: string
  servings: string
  rows: IngredientRow[]
}

let nextKey = 1
export const emptyRow = (): IngredientRow => ({ key: nextKey++, name: '', amount: '' })

export const toForm = (meal?: SavedMeal): MealForm => ({
  name: meal?.name ?? '',
  servings: String(meal?.servings ?? 2),
  rows: meal
    ? meal.ingredients.map(saved => ({
        key: nextKey++, name: saved.name, amount: formatAmount(saved.quantity, saved.unit), saved,
      }))
    : [emptyRow()],
})

function readRow({ name, amount, saved }: IngredientRow): NewSimpleMeal['ingredients'][number] | null {
  // An amount left alone keeps its exact value; the text shown is rounded.
  const parsed = saved && amount === formatAmount(saved.quantity, saved.unit) ? saved : parseAmount(amount)
  if (!parsed) return null
  return {
    name: name.trim(),
    quantity: parsed.quantity,
    unit: parsed.unit,
    optional: saved?.optional ?? false,
    // After a rename the server chooses the section again.
    section: saved && saved.name === name.trim() ? saved.section : undefined,
  }
}

/** The meal to save, or what is wrong. Rows left blank are skipped. `rowKey` is the row to fix. */
export function readForm(form: MealForm): { meal: NewSimpleMeal } | { error: string; rowKey?: number } {
  const name = form.name.trim()
  if (!name) return { error: 'Enter a name.' }
  const servings = Number(form.servings)
  if (!Number.isInteger(servings) || servings < 1 || servings > 100) {
    return { error: 'Servings must be a whole number from 1 to 100.' }
  }

  const ingredients: NewSimpleMeal['ingredients'] = []
  for (const row of form.rows) {
    if (!row.name.trim() && !row.amount.trim()) continue
    if (!row.name.trim()) return { error: 'Enter a name for each ingredient.', rowKey: row.key }
    const ingredient = readRow(row)
    if (!ingredient) {
      return { error: `Enter an amount for ${row.name.trim()} such as "2", "1½ lb" or "3 cans".`, rowKey: row.key }
    }
    ingredients.push(ingredient)
  }
  if (ingredients.length === 0) return { error: 'Add at least one ingredient.' }
  return { meal: { name, servings, ingredients } }
}
