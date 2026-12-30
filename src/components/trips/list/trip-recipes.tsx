'use client'

import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Line } from '../data/types'
import { FoldIcon, RemoveMealIcon } from '../icons'
import { ServingsStepper } from '../servings-stepper'
import { Tag } from '../tags'
import { countLabel, lineName, lineStatus, lineYield } from '../trip-view'
import { useRecipesOpen } from './use-recipes-open'

const LIST_ID = 'trip-recipes'

/** Where the focus goes when the recipe that had it is gone or folded away. */
export const RECIPES_FOCUS = ['recipes-pick', 'recipes-toggle', 'list']

/**
 * The trip's recipes and meals behind a button that folds them away. Without
 * handlers they are read-only. Printed in full, folded or not.
 */
export function TripRecipes({ tripId, lines, onServings, onRemove, onResolve, actions, children }: {
  tripId: string
  lines: Line[]
  onServings?: (line: Line, servings: number) => void
  onRemove?: (line: Line) => void
  /** For a meal that still needs a choice. */
  onResolve?: (line: Line) => void
  /** Shown at the end of the row with the button. */
  actions?: ReactNode
  /** Shown between that row and the recipes. */
  children?: ReactNode
}) {
  const [isOpen, setIsOpen] = useRecipesOpen(tripId)
  const open = lines.filter(line => !line.isReady)
  const picks = `${open.length} ${open.length === 1 ? 'needs' : 'need'} your pick`
  const PICKS = 'flex min-h-11 items-center rounded-md px-3 text-sm font-semibold md:min-h-10 bg-amber-100 text-amber-900'
  return (
    <>
      {(lines.length > 0 || actions) && (
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {lines.length > 0 && (
            <Button
              variant="outline"
              data-testid="recipes-toggle"
              data-focus-id="recipes-toggle"
              aria-expanded={isOpen}
              aria-controls={LIST_ID}
              className="px-3 max-md:h-11"
              onClick={() => setIsOpen(!isOpen)}
            >
              <FoldIcon aria-hidden className={cn('mr-1.5 h-4 w-4 transition-transform', isOpen && 'rotate-180')} />
              {countLabel(lines.length, 'recipe')}
            </Button>
          )}
          {open.length > 0 && (onResolve ? (
            <button
              type="button"
              data-testid="recipes-pick"
              data-focus-id="recipes-pick"
              aria-label={`${picks}. Choose what ${lineName(open[0])} is`}
              title={`Choose what ${lineName(open[0])} is`}
              className={cn(PICKS, 'border border-amber-300 hover:bg-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2')}
              onClick={() => onResolve(open[0])}
            >
              {picks}
            </button>
          ) : (
            <span data-testid="recipes-pick" className={PICKS}>{picks}</span>
          ))}
          {actions && <div className="ml-auto">{actions}</div>}
        </div>
      )}
      {children}
      {lines.length > 0 && (
        <ul
          id={LIST_ID}
          aria-label="Recipes on this trip"
          className={cn(
            'flex-col gap-1.5 md:flex-row md:flex-wrap md:gap-2 print:flex print:flex-row print:flex-wrap',
            isOpen ? 'flex' : 'hidden'
          )}
        >
          {lines.map((line, index) => {
            const name = lineName(line)
            const servings = line.servings ?? lineYield(line)
            const servingsText = servings !== null && countLabel(servings, 'serving')
            return (
              <li
                key={line.id}
                data-testid={`recipe-chip-${index}`}
                className="flex min-h-11 min-w-0 max-w-full items-center gap-2 rounded-lg border bg-card py-1 pl-3 pr-1 text-sm"
              >
                <span title={name} className="min-w-0 flex-1 truncate">{name}</span>
                {!line.isReady ? (
                  <>
                    <Tag tone="warn" className="shrink-0" data-testid={`chip-status-${index}`}>{lineStatus(line).label}</Tag>
                    {onResolve && (
                      <Button
                        variant="outline"
                        size="sm"
                        data-testid={`chip-resolve-${index}`}
                        aria-label={`Choose what ${name} is`}
                        className="shrink-0 max-md:h-11 print:hidden"
                        onClick={() => onResolve(line)}
                      >
                        Choose
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    {onServings && (
                      <span className="shrink-0 print:hidden">
                        <ServingsStepper
                          index={index}
                          idPrefix="chip-servings"
                          servings={line.servings}
                          writtenYield={lineYield(line)}
                          onChange={next => onServings(line, next)}
                        />
                      </span>
                    )}
                    {servingsText && (
                      <span className={cn('shrink-0 pr-2 text-muted-foreground', onServings && 'hidden print:inline')}>
                        {servingsText}
                      </span>
                    )}
                  </>
                )}
                {onRemove && (
                  <Button
                    variant="ghost"
                    size="icon"
                    data-testid={`chip-remove-${index}`}
                    data-focus-id={`chip-remove-${line.id}`}
                    aria-label={`Remove ${name}`}
                    title="Remove"
                    className="h-11 w-11 shrink-0 md:h-9 md:w-9 text-muted-foreground print:hidden"
                    onClick={() => onRemove(line)}
                  >
                    <RemoveMealIcon className="h-4 w-4" />
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
