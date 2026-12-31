import type { ComponentProps, ComponentType, ReactNode } from 'react'
import { AlertCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { ApiFailure } from './data/request'
import { MessageArea } from './message-area'
import { RefusedChanges } from './refused-changes'
import { SyncNotice } from './sync-notice'

/** The frame of a trips page: title, buttons on the right, content, and the message area. */
export function TripScreen({ title, titleTestId, description, actions, isCompact = false, notice = <SyncNotice />, children }: {
  title: string
  titleTestId?: string
  description?: ReactNode
  actions?: ReactNode
  /** On a phone, keep the buttons beside the title and cut a very long title short. */
  isCompact?: boolean
  /** Lies over the page, above the message. A screen that polls passes its own `<SyncNotice />`. */
  notice?: ReactNode
  children: ReactNode
}) {
  return (
    // The room at the bottom of a phone's page is for the message, which lies over it.
    <div className="mx-auto max-w-3xl space-y-4 max-md:pb-14 md:space-y-6 print:pb-0">
      <header className={cn('flex flex-wrap items-start justify-between gap-3', isCompact && 'max-md:flex-nowrap')}>
        <div className="min-w-0">
          <h1
            data-testid={titleTestId}
            className={cn('break-words text-xl font-bold tracking-tight md:text-2xl', isCompact && 'max-md:line-clamp-2')}
          >
            {title}
          </h1>
          {description && <div className="mt-1 text-sm text-muted-foreground">{description}</div>}
        </div>
        {actions && <div className={cn('flex flex-wrap gap-2', isCompact && 'max-md:shrink-0')}>{actions}</div>}
      </header>
      <RefusedChanges />
      {children}
      <MessageArea>{notice}</MessageArea>
    </div>
  )
}

/** A section's title with how many it holds ("Recipes 6", "Recurring buys 3 of 7"). */
export function SectionHeading({ title, Icon, count, description, children }: {
  title: string
  /** Shown before the title. */
  Icon?: ComponentType<{ className?: string }>
  count?: number | string
  description?: ReactNode
  /** Shown on the right. */
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold">
          {Icon && <Icon className="mr-2 inline h-5 w-5 align-[-0.2em]" />}
          {title}
          {count !== undefined && <span className="ml-2 text-sm font-medium text-muted-foreground">{count}</span>}
        </h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  )
}

export function LoadingBlock({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" data-testid="loading" className="space-y-3">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-16" />)}
    </div>
  )
}

export function EmptyBlock({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Card data-testid="empty" className="space-y-3 px-5 py-10 text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children && <div className="text-sm text-muted-foreground">{children}</div>}
    </Card>
  )
}

/** For data that could not be loaded. A failed change is shown by the message area instead. */
export function ErrorBlock({ error, onRetry }: { error: ApiFailure; onRetry?: () => void }) {
  return (
    <Card role="alert" data-testid="error" className="space-y-3 px-5 py-10 text-center">
      <AlertCircle className="mx-auto h-6 w-6 text-destructive" />
      <p className="text-sm">{error.message}</p>
      {error.reason === 'unauthorized' ? (
        <Button variant="outline" asChild><a href="/auth/login">Sign in</a></Button>
      ) : (
        onRetry && <Button variant="outline" onClick={onRetry}>Try again</Button>
      )}
    </Card>
  )
}

/** A native checkbox in the app's color. Put it in a label, or give it an `aria-label`. */
export function CheckInput({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  return (
    <input
      type="checkbox"
      className={cn(
        'h-5 w-5 shrink-0 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
}
