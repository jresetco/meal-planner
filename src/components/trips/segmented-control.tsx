'use client'

import { cn } from '@/lib/utils'

export interface Segment<V extends string> {
  value: V
  label: string
  testId?: string
}

/** A few choices side by side, one of them pressed. */
export function SegmentedControl<V extends string>({ label, options, value, onChange, disabled = false, className }: {
  /** Read out by screen readers, e.g. "What this line is". */
  label: string
  options: Segment<V>[]
  value: V | null
  onChange: (value: V) => void
  disabled?: boolean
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
            'min-h-9 flex-1 px-3 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50 sm:whitespace-nowrap',
            option.value === value
              ? 'bg-green-100 font-semibold text-green-800'
              : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
          )}
        >
          {option.label}
        </button>
      ))}
    </span>
  )
}
