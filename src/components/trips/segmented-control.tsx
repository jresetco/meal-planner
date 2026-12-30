'use client'

import type { ComponentType } from 'react'
import { cn } from '@/lib/utils'

export interface Segment<V extends string> {
  value: V
  label: string
  /** Shown before the label. */
  Icon?: ComponentType<{ className?: string }>
  testId?: string
}

/** A few choices side by side, one of them pressed. */
export function SegmentedControl<V extends string>({ label, options, value, onChange, disabled = false, isStackedOnPhone = false, className }: {
  /** Read out by screen readers, e.g. "What this line is". */
  label: string
  options: Segment<V>[]
  value: V | null
  onChange: (value: V) => void
  disabled?: boolean
  /** Puts the icons above the labels on a phone, so that long labels stay on one line. */
  isStackedOnPhone?: boolean
  className?: string
}) {
  return (
    <span
      role="group"
      aria-label={label}
      className={cn('flex w-full divide-x overflow-hidden rounded-md border bg-background sm:inline-flex sm:w-auto', className)}
    >
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          data-testid={option.testId}
          aria-pressed={option.value === value}
          disabled={disabled}
          onClick={() => option.value !== value && onChange(option.value)}
          className={cn(
            'min-h-11 flex-1 px-3 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50 sm:whitespace-nowrap md:min-h-9',
            isStackedOnPhone && 'max-sm:min-h-13 max-sm:px-1',
            option.value === value
              ? 'bg-green-100 font-semibold text-green-800'
              : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
          )}
        >
          {option.Icon && (
            <option.Icon
              className={cn(
                'mr-1 inline h-3.5 w-3.5 align-[-0.15em]',
                isStackedOnPhone && 'max-sm:mx-auto max-sm:mb-1 max-sm:block max-sm:h-4 max-sm:w-4'
              )}
            />
          )}
          {option.label}
        </button>
      ))}
    </span>
  )
}
