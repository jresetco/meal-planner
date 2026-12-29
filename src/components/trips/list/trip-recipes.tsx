'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Line } from '../data/types'
import { ServingsStepper } from '../servings-stepper'
import { Tag } from '../tags'
import { countLabel, lineName, lineStatus, lineYield } from '../trip-view'

/** Shown on narrow screens until expanded. */
const COLLAPSED = 3

/** The trip's recipes and meals. Without handlers they are read-only. */
export function TripRecipes({ lines, onServings, onRemove, onResolve }: {
  lines: Line[]
  onServings?: (line: Line, servings: number) => void
  onRemove?: (line: Line) => void
  /** For a meal that still needs a choice. */
  onResolve?: (line: Line) => void
}) {
  const [isExpanded, setIsExpanded] = useState(false)
  if (lines.length === 0) return null
  return (
    <ul aria-label="Recipes on this trip" className="flex flex-col gap-1.5 md:flex-row md:flex-wrap md:gap-2">
      {lines.map((line, index) => {
        const name = lineName(line)
        const servings = line.servings ?? lineYield(line)
        return (
          <li
            key={line.id}
            data-testid={`recipe-chip-${index}`}
            className={cn(
              'flex min-h-11 min-w-0 max-w-full items-center gap-2 rounded-lg border bg-card py-1 pl-3 pr-1 text-sm',
              !isExpanded && index >= COLLAPSED && line.isReady && 'max-md:hidden'
            )}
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
            ) : onServings ? (
              <ServingsStepper
                index={index}
                idPrefix="chip-servings"
                servings={line.servings}
                writtenYield={lineYield(line)}
                onChange={next => onServings(line, next)}
              />
            ) : (
              servings !== null && (
                <span className="shrink-0 pr-2 text-muted-foreground">{countLabel(servings, 'serving')}</span>
              )
            )}
            {onRemove && (
              <Button
                variant="ghost"
                size="icon"
                data-testid={`chip-remove-${index}`}
                data-focus-id={`chip-remove-${line.id}`}
                aria-label={`Remove ${name}`}
                className="h-11 w-11 shrink-0 md:h-9 md:w-9 text-muted-foreground print:hidden"
                onClick={() => onRemove(line)}
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </li>
        )
      })}
      {lines.length > COLLAPSED && (
        <li className="md:hidden print:hidden">
          <Button
            variant="ghost"
            data-testid="chips-toggle"
            aria-expanded={isExpanded}
            className="h-11 w-full"
            onClick={() => setIsExpanded(!isExpanded)}
          >
            {isExpanded ? 'Show fewer' : `Show all (${lines.length})`}
          </Button>
        </li>
      )}
    </ul>
  )
}
