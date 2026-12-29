'use client'

import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Line, LineChange, LineIngredient } from '../data'
import { IngredientChecklist } from '../ingredient-checklist'
import { YIELD_UNKNOWN } from '../servings-stepper'
import { countLabel } from '../trip-view'
import { excludedAfterToggle, splitIngredients } from './review-view'

/** A matched recipe's ingredients, folded away until asked for, with the listed items under their own heading. */
export function RecipeIngredients({ index, line, noteFor, onChange, action }: {
  index: number
  line: Line
  noteFor: (name: string) => string | undefined
  onChange: (change: LineChange) => Promise<boolean>
  /** The button to choose something else. */
  action: ReactNode
}) {
  const [isOpen, setIsOpen] = useState(false)
  const { own, listed } = splitIngredients(line)
  const leftOff = line.ingredients.filter(item => !item.included).length
  const withNotes = (items: LineIngredient[]) => items.map(item => ({ ...item, note: noteFor(item.name) }))
  const toggle = (k: number, included: boolean) =>
    void onChange({ excludedIngredients: excludedAfterToggle(line.ingredients, k, included) })
  const Arrow = isOpen ? ChevronDown : ChevronRight

  return (
    <div className="space-y-3">
      {line.recipe?.writtenYield === null && <p className="text-sm text-amber-800">{YIELD_UNKNOWN}</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-3"
          data-testid={`ing-toggle-${index}`}
          aria-expanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
        >
          <Arrow className="mr-1 h-4 w-4" />Ingredients ({own.length})
        </Button>
        <span className="flex-1 text-sm text-muted-foreground">
          {[
            listed.length > 0 && `plus ${countLabel(listed.length, 'extra item')} from your list`,
            leftOff > 0 && `${leftOff} left off`,
          ].filter(Boolean).join(', ')}
        </span>
        {action}
      </div>
      {isOpen && (
        <>
          <IngredientChecklist index={index} items={withNotes(own)} onToggle={toggle} />
          {listed.length > 0 && (
            <div data-testid={`extras-${index}`} className="space-y-1">
              <h4 className="text-sm font-semibold">From your list</h4>
              <IngredientChecklist
                index={index}
                items={withNotes(listed)}
                firstIndex={own.length}
                onToggle={(k, included) => toggle(own.length + k, included)}
              />
            </div>
          )}
        </>
      )}
    </div>
  )
}
