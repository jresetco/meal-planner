'use client'

import type { ComponentType } from 'react'
import { PantryIcon, RecurringIcon } from '@/components/household-icons'
import { cn } from '@/lib/utils'
import type { IngredientMark } from './review/review-view'

/** Which ingredients the household keeps or always buys, by any spelling of the name, and what the buttons do. */
export interface IngredientMarks {
  markOf: (name: string) => IngredientMark
  onPantry: (name: string) => void
  onRecurring: (name: string) => void
}

/** "Add to pantry" and "Add to recurring buys" for one ingredient. Pressed while it is one. */
export function MarkButtons({ ids, name, describedBy, marks, disabled }: {
  /** The end of the test ids: the line's number and the ingredient's. */
  ids: string
  name: string
  /** The id of the element with the name, which the buttons' own names leave out. */
  describedBy: string
  marks: IngredientMarks
  disabled: boolean
}) {
  const { isPantry, isRecurring, canUndoPantry, canUndoRecurring } = marks.markOf(name)
  const howToUndo = (canUndo: boolean) => (canUndo ? 'Press again to undo.' : 'Change it in Settings.')
  return (
    <span className="flex shrink-0 md:gap-1">
      <MarkButton
        testId={`ing-pantry-${ids}`}
        label="Add to pantry"
        title={isPantry ? `A pantry staple. ${howToUndo(canUndoPantry)}` : 'Add to pantry'}
        Icon={PantryIcon}
        isOn={isPantry}
        describedBy={describedBy}
        disabled={disabled}
        onClick={() => marks.onPantry(name)}
      />
      <MarkButton
        testId={`ing-recurring-${ids}`}
        label="Add to recurring buys"
        title={isRecurring ? `A recurring buy. ${howToUndo(canUndoRecurring)}` : 'Add to recurring buys'}
        Icon={RecurringIcon}
        isOn={isRecurring}
        describedBy={describedBy}
        disabled={disabled}
        onClick={() => marks.onRecurring(name)}
      />
    </span>
  )
}

function MarkButton({ testId, label, title, Icon, isOn, describedBy, disabled, onClick }: {
  testId: string
  label: string
  title: string
  Icon: ComponentType<{ className?: string }>
  isOn: boolean
  describedBy: string
  disabled: boolean
  onClick: () => void
}) {
  return (
    // The button is as big as a thumb needs on a phone; the colored part inside it stays small.
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      aria-pressed={isOn}
      aria-describedby={describedBy}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className="group flex h-11 w-11 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 md:h-8 md:w-8"
    >
      <span
        className={cn(
          'flex h-8 w-8 items-center justify-center rounded-md',
          isOn
            ? 'bg-green-100 text-green-800 ring-1 ring-inset ring-green-700'
            : 'text-muted-foreground group-hover:bg-accent group-hover:text-accent-foreground'
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
    </button>
  )
}

/** Says what the two icons mean, for a screen that shows them without words. One line, also on a phone. */
export function IconLegend() {
  return (
    <p data-testid="icon-legend" className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span>
        <PantryIcon className="mr-1.5 inline h-4 w-4 align-[-0.2em]" />Pantry staple
        <span className="max-md:hidden">, left off your lists</span>
      </span>
      <span>
        <RecurringIcon className="mr-1.5 inline h-4 w-4 align-[-0.2em]" />Recurring buy
        <span className="max-md:hidden">, on every trip</span>
      </span>
    </p>
  )
}
