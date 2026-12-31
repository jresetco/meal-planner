'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AddIngredient } from '../add-ingredient'
import { addNewIngredients } from '../add-new-ingredients'
import type { Line, LineChange } from '../data'
import { CheckAll, IngredientChecklist } from '../ingredient-checklist'
import type { IngredientMarks } from '../mark-buttons'
import { YIELD_UNKNOWN } from '../servings-stepper'
import { countLabel } from '../trip-view'
import { excludedAfterAll, excludedAfterToggle, splitIngredients } from './review-view'

/** A matched recipe's ingredients, folded away until asked for, with the extra items under their own heading. */
export function RecipeIngredients({ index, line, marks, onChange, action }: {
  index: number
  line: Line
  marks: IngredientMarks
  onChange: (change: LineChange) => Promise<boolean>
  /** The button to choose something else. */
  action: ReactNode
}) {
  const [isOpen, setIsOpen] = useState(false)
  const { own, listed } = splitIngredients(line)
  const leftOff = line.ingredients.filter(item => !item.included).length
  const toggle = (k: number, included: boolean) =>
    void onChange({ excludedIngredients: excludedAfterToggle(line.ingredients, k, included) })
  // Another recipe's name in the list is fine: the extra comes on top. An unticked one would not be bought.
  const taken = [...listed, ...own.filter(item => !item.included)]
  const latest = useRef<typeof taken | null>(taken)
  useEffect(() => {
    latest.current = taken
    return () => {
      latest.current = null
    }
  })
  const add = (lines: string[]) => addNewIngredients(
    lines,
    () => latest.current,
    added => onChange({ addExtra: added.map(item => item.line) })
  )
  const Arrow = isOpen ? ChevronDown : ChevronRight

  return (
    <div className="space-y-3">
      {line.recipe?.writtenYield === null && <p className="text-sm text-amber-800">{YIELD_UNKNOWN}</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-3 max-md:h-11"
          data-testid={`ing-toggle-${index}`}
          aria-expanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
        >
          <Arrow className="mr-1 h-4 w-4" />Ingredients ({own.length})
        </Button>
        <span className="flex-1 text-sm text-muted-foreground">
          {[
            listed.length > 0 && `plus ${countLabel(listed.length, 'extra item')}`,
            leftOff > 0 && `${leftOff} left off`,
          ].filter(Boolean).join(', ')}
        </span>
        <span className="ml-auto">{action}</span>
      </div>
      {isOpen && (
        <div className="space-y-3">
          <div>
            <CheckAll
              index={index}
              items={line.ingredients}
              onChange={included => void onChange({ excludedIngredients: excludedAfterAll(line.ingredients, included) })}
            />
            <IngredientChecklist index={index} items={own} marks={marks} onToggle={toggle} />
          </div>
          {listed.length > 0 && (
            <div data-testid={`extras-${index}`} className="space-y-1">
              <h4 className="text-sm font-semibold">Extra items, on this trip only</h4>
              <IngredientChecklist
                index={index}
                items={listed}
                marks={marks}
                firstIndex={own.length}
                removeIdPrefix="extra-remove"
                onToggle={(k, included) => toggle(own.length + k, included)}
                onRemove={k => void onChange({ removeExtra: listed[k].name })}
              />
            </div>
          )}
          <AddIngredient index={index} onAdd={add} />
        </div>
      )}
    </div>
  )
}
