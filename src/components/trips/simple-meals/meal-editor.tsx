'use client'

import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { NewSimpleMeal, SavedMeal } from '@/components/trips/data'
import { addNewIngredients } from '../add-new-ingredients'
import { AddIngredientIcon } from '../icons'
import { ingredientLines } from '../ingredient-lines'
import { emptyRow, insertRows, isBlank, readForm, toForm, toRow, type IngredientRow } from './meal-form'

/** Adds a saved meal, or edits `meal`. */
export function MealEditor({ meal, onSave, onClose }: {
  meal?: SavedMeal
  /** Resolves to whether it was saved. A failure shows its own message. */
  onSave: (meal: NewSimpleMeal) => Promise<boolean>
  onClose: () => void
}) {
  const [form, setForm] = useState(() => toForm(meal))
  const [problem, setProblem] = useState<{ error: string; rowKey?: number } | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  /** A row added by the user takes the focus; those there from the start don't. */
  const [addedKey, setAddedKey] = useState<number | null>(null)
  const [isReading, setIsReading] = useState(false)
  /** For an answer that arrives later; null once the editor is closed. */
  const latest = useRef<IngredientRow[] | null>(form.rows)
  useEffect(() => {
    latest.current = form.rows
    return () => {
      latest.current = null
    }
  })

  const change = (part: Partial<typeof form>) => {
    setProblem(null)
    setForm(current => ({ ...current, ...part }))
  }
  const changeRow = (key: number, part: Partial<IngredientRow>) =>
    change({ rows: form.rows.map(row => (row.key === key ? { ...row, ...part } : row)) })
  const addRow = () => {
    const row = emptyRow()
    setAddedKey(row.key)
    change({ rows: [...form.rows, row] })
  }

  /** Several pasted lines become a row each. One line is pasted as usual. */
  const onPaste = async (event: ClipboardEvent, key: number) => {
    const text = event.clipboardData.getData('text')
    const lines = ingredientLines(text)
    if (!text.trim().includes('\n') || lines.length === 0) return
    event.preventDefault()
    setIsReading(true)
    await addNewIngredients(lines, () => latest.current?.filter(row => !isBlank(row)) ?? null, async added => {
      const rows = added.map(({ name, quantity, unit, optional }) => toRow({ name, quantity, unit, optional }))
      setAddedKey(rows.at(-1)?.key ?? null)
      setProblem(null)
      setForm(current => ({ ...current, rows: insertRows(current.rows, key, rows) }))
      return true
    })
    setIsReading(false)
  }

  // Enter goes on to the next ingredient; only the button saves.
  const onRowKeyDown = (event: KeyboardEvent, isLast: boolean) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (isLast) addRow()
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const read = readForm(form)
    if ('error' in read) return setProblem(read)
    setIsSaving(true)
    const isSaved = await onSave(read.meal)
    setIsSaving(false)
    if (isSaved) onClose()
  }

  return (
    <Card className="p-4">
      <form onSubmit={submit} data-testid="meal-editor" aria-label={meal ? `Edit ${meal.name}` : 'New meal'} className="space-y-4">
        <div className="flex flex-wrap gap-3">
          <label className="min-w-0 flex-1 basis-52 text-sm font-medium">
            Name
            <Input
              autoFocus
              autoComplete="off"
              maxLength={200}
              data-testid="meal-name"
              className="mt-1.5 font-normal"
              value={form.name}
              onChange={event => change({ name: event.target.value })}
            />
          </label>
          <label className="w-24 text-sm font-medium">
            Servings
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              data-testid="meal-servings"
              className="mt-1.5 font-normal"
              value={form.servings}
              onChange={event => change({ servings: event.target.value })}
            />
          </label>
        </div>

        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-sm font-medium">
            Ingredients <span className="font-normal text-muted-foreground">paste a list to add several at once</span>
          </legend>
          {form.rows.map((row, k) => {
            const isLast = k === form.rows.length - 1
            const label = row.name.trim() || `ingredient ${k + 1}`
            return (
              <div key={row.key} className="flex gap-2">
                <Input
                  autoFocus={row.key === addedKey}
                  aria-label={`Ingredient ${k + 1}`}
                  placeholder="Ingredient"
                  autoComplete="off"
                  maxLength={500}
                  data-testid={`meal-ing-name-${k}`}
                  className={cn('min-w-0 flex-1', row.key === problem?.rowKey && 'border-red-600')}
                  value={row.name}
                  onChange={event => changeRow(row.key, { name: event.target.value })}
                  onKeyDown={event => onRowKeyDown(event, isLast)}
                  onPaste={event => void onPaste(event, row.key)}
                />
                <Input
                  aria-label={`Amount of ${label}`}
                  placeholder="Amount"
                  autoComplete="off"
                  maxLength={50}
                  data-testid={`meal-ing-amount-${k}`}
                  className={cn('w-24 shrink-0 sm:w-32', row.key === problem?.rowKey && 'border-red-600')}
                  value={row.amount}
                  onChange={event => changeRow(row.key, { amount: event.target.value })}
                  onKeyDown={event => onRowKeyDown(event, isLast)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  data-testid={`meal-ing-remove-${k}`}
                  aria-label={`Remove ${label}`}
                  title="Remove"
                  onClick={() => change({ rows: form.rows.filter(other => other.key !== row.key) })}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            )
          })}
          <Button type="button" variant="outline" size="sm" data-testid="meal-ing-add" onClick={addRow}>
            <AddIngredientIcon className="mr-1 h-4 w-4" />
            Add ingredient
          </Button>
        </fieldset>

        {problem && <p role="alert" className="text-sm text-red-700">{problem.error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" data-testid="meal-cancel" disabled={isSaving} onClick={onClose}>Cancel</Button>
          <Button type="submit" data-testid="meal-save" disabled={isSaving || isReading}>{isSaving ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </Card>
  )
}
