'use client'

import { useId } from 'react'
import { Minus, Plus } from 'lucide-react'

export const YIELD_UNKNOWN = 'Yield not recorded in Paprika. Amounts used as written.'

const MAX_SERVINGS = 100
const BUTTON =
  'flex h-11 w-11 items-center md:h-9 md:w-9 justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 disabled:hover:bg-transparent'

/** Minus, number, plus. Without a known yield nothing can be scaled: it shows "?" and is disabled. */
export function ServingsStepper({ index, idPrefix = 'servings', servings, writtenYield, onChange, disabled = false }: {
  index: number
  /** "servings" on the review screen, "chip-servings" on the trip list. */
  idPrefix?: 'servings' | 'chip-servings'
  /** Chosen servings; null = as written. */
  servings: number | null
  /** From `lineYield(line)`; null = unknown. */
  writtenYield: number | null
  onChange: (servings: number) => void
  disabled?: boolean
}) {
  const reasonId = useId()
  const isUnknown = writtenYield === null
  const value = servings ?? writtenYield ?? 1
  const isOff = disabled || isUnknown
  return (
    <span
      role="group"
      aria-label="Servings"
      aria-describedby={isUnknown ? reasonId : undefined}
      title={isUnknown ? YIELD_UNKNOWN : undefined}
      className="inline-flex shrink-0 items-center rounded-md border bg-background"
    >
      <button
        type="button"
        data-testid={`${idPrefix}-dec-${index}`}
        aria-label="Fewer servings"
        disabled={isOff || value <= 1}
        onClick={() => onChange(value - 1)}
        className={BUTTON}
      >
        <Minus className="h-4 w-4" />
      </button>
      <span
        data-testid={`${idPrefix}-val-${index}`}
        aria-live="polite"
        className="min-w-7 text-center text-sm font-semibold tabular-nums"
      >
        {isUnknown ? '?' : value}
      </span>
      <button
        type="button"
        data-testid={`${idPrefix}-inc-${index}`}
        aria-label="More servings"
        disabled={isOff || value >= MAX_SERVINGS}
        onClick={() => onChange(value + 1)}
        className={BUTTON}
      >
        <Plus className="h-4 w-4" />
      </button>
      {isUnknown && <span id={reasonId} className="sr-only">{YIELD_UNKNOWN}</span>}
    </span>
  )
}
