'use client'

import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { addNewIngredients } from '../add-new-ingredients'
import { formatAmount, parseAmount } from '../amounts'
import { CheckInput } from '../blocks'
import { showError, type Line, type LineChange } from '../data'
import { CheckAll, IngredientChecklist } from '../ingredient-checklist'
import type { IngredientMarks } from '../mark-buttons'
import { Tag } from '../tags'
import { countLabel } from '../trip-view'
import { MealLink } from './link-panel'
import {
  excludedAfterAll, excludedAfterToggle, mealChange, mealFactor, mealItems, scaledItems, sourceTag, withToggled, type MealItem,
} from './review-view'

const isSameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** A manual entry's ingredients to tick, add, remove, rename and set amounts for, and whether to save it. */
export function SimpleMealPanel({ index, line, onChange, marks }: {
  index: number
  line: Line
  onChange: (change: LineChange) => Promise<boolean>
  marks: IngredientMarks
}) {
  // Every edit sends all ingredients, so the next edit must build on the ones still being sent.
  const [unsent, setUnsent] = useState<MealItem[] | null>(null)
  const sending = useRef(0)
  const [isEditing, setIsEditing] = useState(false)
  const editor = useRef<HTMLDivElement>(null)

  const items = unsent ?? mealItems(line)
  const savedMeal = line.draftSimpleMeal ?? line.simpleMeal
  const source = sourceTag(line)
  /** For an answer that arrives later; null once the panel is gone. */
  const latest = useRef<MealItem[] | null>(items)
  useEffect(() => {
    latest.current = items
    return () => {
      latest.current = null
    }
  })

  const save = async (next: MealItem[], change: LineChange) => {
    setUnsent(next)
    sending.current++
    const isSaved = await onChange(change)
    sending.current--
    if (sending.current === 0) setUnsent(null)
    return isSaved
  }
  const edit = (next: MealItem[]) => save(next, mealChange(next))

  const toggle = (k: number, included: boolean) => void save(
    withToggled(items, k, included),
    { excludedIngredients: excludedAfterToggle(items, k, included) }
  )
  const toggleAll = (included: boolean) => void save(
    items.map(item => ({ ...item, included })),
    { excludedIngredients: excludedAfterAll(items, included) }
  )
  const add = (lines: string[]) => addNewIngredients(lines, () => latest.current, added => {
    // The list shows amounts for the chosen servings, so that is how a typed one is meant; the editor says otherwise.
    const factor = isEditing ? 1 : mealFactor(line)
    return edit([...(latest.current ?? items), ...added.map(({ name, quantity, unit, optional }): MealItem => ({
      name, unit, optional, included: true, quantity: quantity === null ? null : quantity / factor,
    }))])
  })
  const remove = (k: number) => {
    if (items.length === 1) {
      showError('A manual entry needs at least one ingredient. Untick it, or remove the meal.')
      return
    }
    void edit(items.filter((_, n) => n !== k))
  }

  const finishEditing = () => {
    const invalid = editor.current?.querySelector<HTMLElement>('[aria-invalid=true]')
    if (invalid) invalid.focus()
    else setIsEditing(false)
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground">No ingredients yet. Add what you need to buy.</p>
        )}
        {isEditing && items.length > 0 && (
          <div ref={editor} className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Amounts are for {countLabel(savedMeal?.servings ?? 1, 'serving')}.
            </p>
            {items.map((item, k) => (
              <IngredientFields
                key={k}
                ids={`${index}-${k}`}
                item={item}
                isTaken={name => items.some((other, n) => n !== k && isSameName(other.name, name))}
                onSave={change => void edit(items.map((other, n) => (n === k ? { ...other, ...change } : other)))}
                onRemove={() => remove(k)}
              />
            ))}
          </div>
        )}
        <div>
          {!isEditing && <CheckAll index={index} items={items} onChange={toggleAll} />}
          <IngredientChecklist
            index={index}
            items={isEditing ? [] : scaledItems(items, line)}
            marks={marks}
            onToggle={toggle}
            onRemove={remove}
            onAdd={add}
          />
        </div>
      </div>

      {source && source !== 'Paprika' && (
        <MealLink index={index} line={line} source={source} onSave={sourceUrl => void onChange({ sourceUrl })} />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
          <CheckInput
            data-testid={`save-meal-${index}`}
            checked={line.saveSimpleMeal}
            onChange={event => void onChange({ saveSimpleMeal: event.target.checked })}
          />
          {line.simpleMeal ? 'Save changes for future meals' : 'Save for future meals'}
        </label>
        {!line.saveSimpleMeal && <Tag data-testid={`trip-only-${index}`}>This trip only</Tag>}
        {items.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto"
            data-testid={`simple-edit-${index}`}
            aria-expanded={isEditing}
            onClick={() => (isEditing ? finishEditing() : setIsEditing(true))}
          >
            {isEditing ? 'Done' : 'Edit ingredients'}
          </Button>
        )}
      </div>
    </div>
  )
}

/** One ingredient's name and amount. Each is saved when its field is left. */
function IngredientFields({ ids, item, isTaken, onSave, onRemove }: {
  ids: string
  item: MealItem
  isTaken: (name: string) => boolean
  onSave: (change: Partial<MealItem>) => void
  onRemove: () => void
}) {
  const storedAmount = formatAmount(item.quantity, item.unit)
  const [name, setName] = useSyncedText(item.name)
  const [amount, setAmount] = useSyncedText(storedAmount)
  const [problem, setProblem] = useState<{ field: 'name' | 'amount'; text: string } | null>(null)

  const saveName = () => {
    const next = name.trim()
    if (!next) return setProblem({ field: 'name', text: 'Enter a name.' })
    if (isTaken(next)) return setProblem({ field: 'name', text: `${next} is already in this meal.` })
    if (next !== item.name) onSave({ name: next, section: undefined })
  }
  const saveAmount = () => {
    const next = parseAmount(amount)
    if (!next) return setProblem({ field: 'amount', text: 'Enter an amount such as 2, 1/2 lb or 3 cans.' })
    if (amount.trim() !== storedAmount) onSave(next)
  }
  // Cleared while typing: on blur the line would vanish from under a click on "Done".
  const clearProblem = (field: 'name' | 'amount') => {
    if (problem?.field === field) setProblem(null)
  }
  const errorId = `ing-error-${ids}`
  const fieldProps = (field: 'name' | 'amount') => ({
    'aria-invalid': problem?.field === field,
    'aria-describedby': problem?.field === field ? errorId : undefined,
  })

  return (
    <div>
      <div className="flex gap-2">
        <Input
          aria-label="Ingredient"
          autoComplete="off"
          maxLength={500}
          data-testid={`ing-name-${ids}`}
          className="min-w-0 flex-1"
          value={name}
          onChange={event => {
            setName(event.target.value)
            clearProblem('name')
          }}
          onBlur={saveName}
          onKeyDown={event => event.key === 'Enter' && saveName()}
          {...fieldProps('name')}
        />
        <Input
          aria-label={`Amount of ${item.name}`}
          placeholder="Amount"
          autoComplete="off"
          maxLength={50}
          data-testid={`ing-amount-${ids}`}
          className="w-24 shrink-0 sm:w-32"
          value={amount}
          onChange={event => {
            setAmount(event.target.value)
            clearProblem('amount')
          }}
          onBlur={saveAmount}
          onKeyDown={event => event.key === 'Enter' && saveAmount()}
          {...fieldProps('amount')}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="shrink-0"
          data-testid={`ing-remove-${ids}`}
          aria-label={`Remove ${item.name}`}
          title="Remove"
          onClick={onRemove}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      {problem && <p id={errorId} role="alert" className="mt-1 text-sm text-destructive">{problem.text}</p>}
    </div>
  )
}

/** Text being typed, replaced whenever the stored value changes. */
function useSyncedText(stored: string) {
  const [text, setText] = useState(stored)
  const [last, setLast] = useState(stored)
  if (stored !== last) {
    setLast(stored)
    setText(stored)
  }
  return [text, setText] as const
}
