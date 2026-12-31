'use client'

import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { AddIngredient } from './add-ingredient'
import { formatAmount } from './amounts'
import { CheckInput } from './blocks'
import type { LineIngredient } from './data/types'
import { CheckAllIcon } from './icons'
import { MarkButtons, type IngredientMarks } from './mark-buttons'

/**
 * A line's ingredients with a tick for each one to buy. Leave out `marks`,
 * `onRemove` or `onAdd` to hide those controls. `k` is the position in `items`.
 */
export function IngredientChecklist({ index, items, marks, onToggle, onRemove, onAdd, firstIndex = 0, removeIdPrefix = 'ing-remove', disabled = false }: {
  /** The line's order on the review screen, for the test ids. */
  index: number
  items: LineIngredient[]
  /** Pantry staples and recurring buys, with a button for each on every ingredient. */
  marks?: IngredientMarks
  onToggle: (k: number, included: boolean) => void
  onRemove?: (k: number) => void
  /** Gets one or more typed lines. Resolves to whether they were added; the field is then cleared. */
  onAdd?: (lines: string[]) => Promise<boolean>
  /** Where the numbering of the checkboxes and marks starts, for a second list under the same line. */
  firstIndex?: number
  removeIdPrefix?: 'ing-remove' | 'extra-remove'
  disabled?: boolean
}) {
  const listId = useId()
  return (
    <div className="space-y-2">
      <ul className="grid lg:grid-cols-2 lg:gap-x-7">
        {items.map((item, k) => {
          const mark = marks?.markOf(item.name)
          const isLeftOff = mark?.isPantry && !mark.isTicked
          const nameId = `${listId}-${k}`
          return (
            <li key={k} className="flex min-h-11 min-w-0 items-center gap-1 border-b text-sm md:min-h-10">
              <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 md:min-h-10">
                <CheckInput
                  data-testid={`ing-check-${index}-${firstIndex + k}`}
                  checked={item.included}
                  disabled={disabled}
                  onChange={event => onToggle(k, event.target.checked)}
                />
                {/* The amount goes below a name that needs the whole width. */}
                <span className={cn('flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2', !item.included && 'text-muted-foreground line-through')}>
                  <span id={nameId} className="min-w-0 break-words">
                    {item.name}
                    {item.optional && <i className="ml-1 text-xs text-muted-foreground">optional</i>}
                  </span>{' '}
                  <span className="text-xs text-muted-foreground">
                    {isLeftOff ? 'pantry staple' : formatAmount(item.quantity, item.unit)}
                  </span>
                </span>
              </label>
              {marks && (
                <MarkButtons
                  ids={`${index}-${firstIndex + k}`}
                  name={item.name}
                  describedBy={nameId}
                  marks={marks}
                  disabled={disabled}
                />
              )}
              {onRemove && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 shrink-0 md:h-9 md:w-9"
                  data-testid={`${removeIdPrefix}-${index}-${k}`}
                  aria-label={`Remove ${item.name}`}
                  title="Remove"
                  disabled={disabled}
                  onClick={() => onRemove(k)}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {onAdd && <AddIngredient index={index} onAdd={onAdd} disabled={disabled} />}
    </div>
  )
}

/** One checkbox for all of a line's ingredients, named after what it will do. Goes above the checklist. */
export function CheckAll({ index, items, onChange, disabled = false }: {
  index: number
  items: { included: boolean }[]
  onChange: (included: boolean) => void
  disabled?: boolean
}) {
  const box = useRef<HTMLInputElement>(null)
  const ticked = items.filter(item => item.included).length
  const isAll = ticked === items.length
  // Can't be set as an attribute, and a click clears it.
  useEffect(() => {
    if (box.current) box.current.indeterminate = ticked > 0 && !isAll
  })
  if (items.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      {/* Looks like a button. The checkbox lies over it unseen, and tells screen readers "partly checked". */}
      <label className="relative flex min-h-11 w-fit items-center rounded-md border bg-background px-3 text-sm font-medium hover:bg-accent has-focus-visible:ring-2 has-focus-visible:ring-ring has-disabled:opacity-50 md:min-h-9">
        <CheckInput
          ref={box}
          data-testid={`ing-all-${index}`}
          className="absolute inset-0 h-full w-full opacity-0"
          checked={isAll}
          disabled={disabled}
          onChange={() => onChange(!isAll)}
        />
        <CheckAllIcon aria-hidden className="mr-2 h-4 w-4" />
        {isAll ? 'Uncheck all' : 'Check all'}
      </label>
      {ticked > 0 && !isAll && (
        <span data-testid={`ing-ticked-${index}`} className="text-sm text-muted-foreground">
          {ticked} of {items.length} checked
        </span>
      )}
    </div>
  )
}
