'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { Line, LineChange } from '../data'
import { ManualEntryIcon, PaprikaIcon, RecipeLinkIcon, RemoveMealIcon } from '../icons'
import type { IngredientMarks } from '../mark-buttons'
import { SegmentedControl } from '../segmented-control'
import { ServingsStepper } from '../servings-stepper'
import { StatusBadge, Tag } from '../tags'
import { countLabel, lineYield } from '../trip-view'
import { LinkPanel } from './link-panel'
import { RecipeIngredients } from './recipe-ingredients'
import { RecipeSearch } from './recipe-search'
import { ResyncButton } from './resync-button'
import {
  lineOutcome, lineTask, mealName, rowTitle, savedTag, sourceTag, splitIngredients, type Outcome,
} from './review-view'
import { SimpleMealPanel } from './simple-meal-panel'

const WAITING: Record<Outcome, string> = {
  RECIPE: 'Loading the recipe…',
  SIMPLE_MEAL: 'Getting the ingredients…',
  LINK: 'Switching…',
}

export interface ReviewRowProps {
  /** The line's order on the screen, for the test ids. */
  index: number
  line: Line
  /** What the row is becoming while it waits for the server; its controls are then off. */
  switchingTo: Outcome | undefined
  /** The build named this row as one to fix. */
  isMarked: boolean
  syncProgress: string | null
  marks: IngredientMarks
  onOutcome: (outcome: Outcome) => void
  onPick: (match: LineChange) => void
  onChange: (change: LineChange) => Promise<boolean>
  onRemove: () => void
  onResync: () => void
}

/** One meal: what it is, for how many, and what to buy for it. */
export function ReviewRow({
  index, line, switchingTo, isMarked, syncProgress, marks, onOutcome, onPick, onChange, onRemove, onResync,
}: ReviewRowProps) {
  // Kept here, so that it is still there after switching away and back.
  const [query, setQuery] = useState(() => mealName(line))
  const [isSearching, setIsSearching] = useState(false)
  const outcome = switchingTo ?? lineOutcome(line)
  const isWaiting = switchingTo !== undefined
  const title = rowTitle(line)
  const task = isWaiting ? null : lineTask(line)
  const isSimple = outcome === 'SIMPLE_MEAL'
  const hasMeal = line.isReady || (isSimple && line.kind === 'SIMPLE_MEAL')
  const tags = [isSimple && !isWaiting ? savedTag(line) : null, sourceTag(line)].filter(tag => tag !== null)

  const pick = (match: LineChange) => {
    setIsSearching(false)
    if (match.simpleMealId) return onPick(match)
    // Another recipe starts as written; what was unticked among the listed items stays so.
    const excludedIngredients = splitIngredients(line).listed.filter(item => !item.included).map(item => item.name)
    onPick({ ...match, servings: null, excludedIngredients })
  }

  return (
    <li
      id={`line-${line.id}`}
      tabIndex={-1}
      data-testid={`review-row-${index}`}
      className="rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Card
        className={cn(
          'space-y-4 p-4',
          // A shadow, because globals.css sets the color of every border.
          !line.isReady && 'shadow-[inset_4px_0_0_var(--color-amber-500)]',
          isMarked && !line.isReady && 'ring-2 ring-destructive'
        )}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            {line.sourceLine.toLowerCase() !== title.toLowerCase() && (
              <p className="break-words text-xs text-muted-foreground">{line.sourceLine}</p>
            )}
            <h3 className="break-words font-semibold leading-snug">{title}</h3>
            <div className="flex flex-wrap gap-1.5">
              <StatusBadge line={line} index={index} />
              {tags.map(tag => <Tag key={tag}>{tag}</Tag>)}
            </div>
            {task && <p className="text-sm font-medium text-amber-800">{task}</p>}
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:items-end">
            <SegmentedControl<Outcome>
              label={`What ${title} is`}
              isStackedOnPhone
              value={outcome}
              disabled={isWaiting}
              onChange={next => {
                setIsSearching(false)
                onOutcome(next)
              }}
              options={[
                { value: 'RECIPE', label: 'Paprika recipe', Icon: PaprikaIcon, testId: `outcome-paprika-${index}` },
                { value: 'SIMPLE_MEAL', label: 'Manual entry', Icon: ManualEntryIcon, testId: `outcome-simple-${index}` },
                { value: 'LINK', label: 'Recipe link', Icon: RecipeLinkIcon, testId: `outcome-link-${index}` },
              ]}
            />
            <div className="flex items-center justify-end gap-2">
              {hasMeal && !isWaiting && (
                <>
                  <span className="text-xs text-muted-foreground">Servings</span>
                  <ServingsStepper
                    index={index}
                    servings={line.servings}
                    writtenYield={lineYield(line)}
                    onChange={servings => void onChange({ servings })}
                  />
                </>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-11 w-11 md:h-9 md:w-9"
                data-testid={`remove-line-${index}`}
                aria-label={`Remove ${title}`}
                title="Remove this meal"
                disabled={isWaiting}
                onClick={onRemove}
              >
                <RemoveMealIcon className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>

        {isWaiting ? (
          <div role="status" data-testid={`row-waiting-${index}`} className="space-y-2 text-sm text-muted-foreground">
            {WAITING[switchingTo]}
            <Skeleton className="h-9" />
          </div>
        ) : isSimple ? (
          <SimpleMealPanel index={index} line={line} onChange={onChange} marks={marks} />
        ) : (
          <>
            {!line.isReady && line.extraItems.length > 0 && (
              <p className="break-words text-sm text-muted-foreground">
                plus {countLabel(line.extraItems.length, 'extra item')} from your list:{' '}
                {line.extraItems.map(item => item.name).join(', ')}
              </p>
            )}
            {line.isReady && (
              <RecipeIngredients
                index={index}
                line={line}
                marks={marks}
                onChange={onChange}
                action={outcome === 'LINK' ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-testid={`link-change-${index}`}
                    onClick={() => onOutcome('LINK')}
                  >
                    Use a different link
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-testid={`recipe-change-${index}`}
                    aria-expanded={isSearching}
                    onClick={() => setIsSearching(!isSearching)}
                  >
                    {isSearching ? 'Keep this recipe' : 'Change recipe'}
                  </Button>
                )}
              />
            )}
            {outcome === 'RECIPE' && (!line.isReady || isSearching) && (
              <RecipeSearch
                index={index}
                line={line}
                query={query}
                onQueryChange={setQuery}
                onPick={pick}
                resync={
                  <ResyncButton index={index} progress={syncProgress} onResync={onResync}>
                    Saved it in Paprika just now?
                  </ResyncButton>
                }
              />
            )}
            {outcome === 'LINK' && !line.isReady && (
              <LinkPanel
                index={index}
                line={line}
                onSave={sourceUrl => void onChange({ sourceUrl })}
                resync={<ResyncButton index={index} progress={syncProgress} onResync={onResync} />}
              />
            )}
          </>
        )}
      </Card>
    </li>
  )
}
