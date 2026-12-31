'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SectionHeading, countLabel, formatTripDates, tripName } from '@/components/trips'
import type { TripListEntry } from '@/components/trips/data'

/** Finished trips, latest first. Reopening is refused, with the reason, while a trip is active. */
export function PastTrips({ trips, activeTrip, reopeningId, onReopen }: {
  trips: TripListEntry[]
  activeTrip: TripListEntry | null
  /** The trip being reopened. */
  reopeningId: string | null
  onReopen: (trip: TripListEntry) => void
}) {
  const [refusedId, setRefusedId] = useState<string | null>(null)
  return (
    <section className="space-y-3">
      <SectionHeading title="Past trips" />
      <ul className="space-y-3">
        {trips.map((trip, n) => (
          <li key={trip.id}>
            <Card data-testid={`history-trip-${n}`} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 basis-52">
                  <h3 className="break-words font-medium">{tripName(trip)}</h3>
                  <p className="text-sm text-muted-foreground">
                    {formatTripDates(trip)} · {countLabel(trip.mealNames.length, 'meal')}
                  </p>
                  {trip.mealNames.length > 0 && (
                    <p className="line-clamp-2 break-words text-sm text-muted-foreground">{trip.mealNames.join(', ')}</p>
                  )}
                </div>
                <div className="flex gap-2 max-md:w-full">
                  <Button asChild variant="outline" size="sm" className="max-md:h-11 max-md:flex-1">
                    <Link
                      href={`/trips/${trip.id}`}
                      data-testid={`view-trip-${n}`}
                      aria-label={`View ${tripName(trip)}`}
                    >
                      View
                    </Link>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="max-md:h-11 max-md:flex-1"
                    data-testid={`reopen-trip-${n}`}
                    aria-label={`Reopen ${tripName(trip)}`}
                    disabled={reopeningId !== null}
                    onClick={() => (activeTrip ? setRefusedId(trip.id) : onReopen(trip))}
                  >
                    {reopeningId === trip.id ? 'Reopening…' : 'Reopen'}
                  </Button>
                </div>
              </div>
              {activeTrip && refusedId === trip.id && (
                <p role="alert" data-testid={`reopen-refused-${n}`} className="mt-3 text-sm font-medium text-amber-800">
                  Finish “{tripName(activeTrip)}” first. Only one trip can be active at a time.
                </p>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </section>
  )
}
