import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Tag, formatTripDates, tripName, tripProgress } from '@/components/trips'
import { useTrip, type TripListEntry } from '@/components/trips/data'

export function ActiveTripCard({ trip }: { trip: TripListEntry }) {
  // The entry in the list of trips has no items, so the counts come from the trip itself.
  const { trip: detail, error } = useTrip(trip.id)
  const progress = detail && tripProgress(detail)
  return (
    <Card data-testid="active-trip-card" className="flex flex-col gap-4 p-4 md:p-5">
      {/* On a phone the button goes below the progress, across the whole card. */}
      <div className="flex flex-wrap items-start justify-between gap-4 max-md:contents">
        <div className="min-w-0">
          <Tag tone="ok">Active trip</Tag>
          <h2 className="mt-2 break-words text-xl font-semibold">{tripName(trip)}</h2>
          <p className="text-sm text-muted-foreground">{formatTripDates(trip)}</p>
        </div>
        <Button asChild className="max-md:order-last max-md:h-12 max-md:text-base">
          <Link href={`/trips/${trip.id}`} data-testid="open-list-btn">Open list</Link>
        </Button>
      </div>
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-secondary">
        <div className="h-full bg-primary transition-[width]" style={{ width: `${progress?.percent ?? 0}%` }} />
      </div>
      <p data-testid="progress-text" className="text-sm text-muted-foreground">
        {progress
          ? `${progress.done} of ${progress.total} bought`
          : error ? "Couldn't load how much is bought." : 'Loading…'}
      </p>
    </Card>
  )
}
