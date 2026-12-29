import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Starts the app's Paprika sync and shows its progress; open rows are matched again afterwards. */
export function ResyncButton({ index, progress, onResync, children }: {
  index: number
  /** Null when no sync is running. */
  progress: string | null
  onResync: () => void
  /** A short lead-in, e.g. "Saved it in Paprika just now?" */
  children?: string
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      {children && <span className="text-muted-foreground">{children}</span>}
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid={`resync-${index}`}
        disabled={progress !== null}
        onClick={onResync}
      >
        {progress !== null && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Re-sync and retry
      </Button>
      <span role="status" data-testid={`resync-status-${index}`} className="text-muted-foreground">{progress}</span>
    </div>
  )
}
