'use client'

import { useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { formatAmount } from './amounts'
import { CheckInput } from './blocks'
import type { LineIngredient } from './data/types'

/**
 * A line's ingredients with a tick for each one to buy. Leave out `onRemove` or
 * `onAdd` to hide those controls. `k` is the position in `items`.
 */
export function IngredientChecklist({ index, items, onToggle, onRemove, onAdd, firstIndex = 0, removeIdPrefix = 'ing-remove', disabled = false }: {
  /** The line's order on the review screen, for the test ids. */
  index: number
  /** `note` replaces the amount, e.g. "pantry staple". */
  items: (LineIngredient & { note?: string })[]
  onToggle: (k: number, included: boolean) => void
  onRemove?: (k: number) => void
  /** Resolves to whether it was added; the field is then cleared. */
  onAdd?: (name: string) => Promise<boolean>
  /** Where the checkbox numbering starts, for a second list under the same line. */
  firstIndex?: number
  removeIdPrefix?: 'ing-remove' | 'extra-remove'
  disabled?: boolean
}) {
  return (
    <div className="space-y-2">
      <ul className="grid md:grid-cols-2 md:gap-x-7">
        {items.map((item, k) => (
          <li key={k} className="flex min-h-10 min-w-0 items-center gap-2 border-b text-sm">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5">
              <CheckInput
                data-testid={`ing-check-${index}-${firstIndex + k}`}
                checked={item.included}
                disabled={disabled}
                onChange={event => onToggle(k, event.target.checked)}
              />
              <span className={cn('min-w-0 break-words', !item.included && 'text-muted-foreground line-through')}>
                {item.name}
                {item.optional && <i className="ml-1 text-xs text-muted-foreground">optional</i>}
              </span>
            </label>
            <span className={cn('shrink-0 text-xs text-muted-foreground', !item.included && 'line-through')}>
              {item.note ?? formatAmount(item.quantity, item.unit)}
            </span>
            {onRemove && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0"
                data-testid={`${removeIdPrefix}-${index}-${k}`}
                aria-label={`Remove ${item.name}`}
                disabled={disabled}
                onClick={() => onRemove(k)}
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {onAdd && <AddIngredient index={index} onAdd={onAdd} disabled={disabled} />}
    </div>
  )
}

function AddIngredient({ index, onAdd, disabled }: {
  index: number
  onAdd: (name: string) => Promise<boolean>
  disabled: boolean
}) {
  const [name, setName] = useState('')
  const [isAdding, setIsAdding] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim() || isAdding) return
    setIsAdding(true)
    if (await onAdd(name.trim())) setName('')
    setIsAdding(false)
  }

  return (
    <form onSubmit={submit} className="flex gap-2">
      <Input
        aria-label="Add ingredient"
        placeholder="Add ingredient"
        autoComplete="off"
        maxLength={500}
        data-testid={`ing-add-${index}`}
        value={name}
        onChange={event => setName(event.target.value)}
      />
      <Button
        type="submit"
        variant="outline"
        data-testid={`ing-add-btn-${index}`}
        disabled={disabled || isAdding || !name.trim()}
      >
        Add
      </Button>
    </form>
  )
}
