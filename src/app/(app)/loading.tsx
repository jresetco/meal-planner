import { Skeleton } from '@/components/ui/skeleton'

// Shown for every page in this group that has no loading.tsx of its own.
export default function AppLoading() {
  return (
    <div className="mx-auto max-w-3xl space-y-4" role="status" aria-label="Loading">
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-28" />
      <Skeleton className="h-28" />
    </div>
  )
}
