import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '@/lib/utils'

/** The browser's own select, styled like `Input`. On a phone it opens the system's picker. */
export function NativeSelect({ className, ...props }: ComponentPropsWithoutRef<'select'>) {
  return (
    <select
      className={cn(
        'h-10 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
}
