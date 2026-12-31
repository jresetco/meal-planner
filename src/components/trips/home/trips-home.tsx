'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyBlock, ErrorBlock, LoadingBlock, TripScreen, formatTripDates, tripName } from '@/components/trips'
import { showError, showMessage, tripsApi, useTripList, type TripListEntry } from '@/components/trips/data'
import { ActiveTripCard } from './active-trip-card'
import { PastTrips } from './past-trips'

export function TripsHome() {
  const { data, error, refresh } = useTripList()
  const [reopeningId, setReopeningId] = useState<string | null>(null)

  const reopen = async (trip: TripListEntry) => {
    setReopeningId(trip.id)
    const result = await tripsApi.reopen(trip.id)
    // Another shopper may have changed the trips, so load them after a refusal too.
    await refresh()
    setReopeningId(null)
    if (result.ok) showMessage(`"${tripName(trip)}" is active again.`)
    else showError(result.message)
  }

  const content = () => {
    if (!data) return error ? <ErrorBlock error={error} onRetry={refresh} /> : <LoadingBlock />
    const { active, review, history } = data
    if (!active && !review && history.length === 0) return <FirstTrip />
    return (
      <>
        {active && <ActiveTripCard key={active.id} trip={active} />}
        {review && <ReviewTripCard trip={review} />}
        {!active && !review && (
          <EmptyBlock title="No active trip">Start a new trip to build a shopping list.</EmptyBlock>
        )}
        {history.length > 0 && (
          <PastTrips trips={history} activeTrip={active} reopeningId={reopeningId} onReopen={reopen} />
        )}
      </>
    )
  }

  return (
    <TripScreen
      title="Trips"
      actions={
        <Button asChild variant={data?.active || data?.review ? 'outline' : 'default'} className="max-md:h-11">
          <Link href="/trips/new" data-testid="new-trip-btn">New trip</Link>
        </Button>
      }
    >
      {content()}
    </TripScreen>
  )
}

function ReviewTripCard({ trip }: { trip: TripListEntry }) {
  return (
    <Card data-testid="review-trip-card" className="flex flex-wrap items-center justify-between gap-4 p-4 md:p-5">
      <div className="min-w-0">
        <h2 className="break-words text-lg font-semibold">{tripName(trip)}</h2>
        <p className="text-sm text-muted-foreground">{formatTripDates(trip)}</p>
        <p className="mt-1 text-sm">Not built yet. Starting a new trip replaces this one.</p>
      </div>
      <Button asChild className="max-md:h-12 max-md:w-full max-md:text-base">
        <Link href={`/trips/${trip.id}/review`} data-testid="continue-review-btn">Continue review</Link>
      </Button>
    </Card>
  )
}

function FirstTrip() {
  return (
    <EmptyBlock title="Plan your first shopping trip">
      <ol className="mx-auto max-w-sm list-decimal space-y-1 pl-5 text-left">
        <li>Paste the meals and items you want, one per line.</li>
        <li>Check the recipes it found and set the servings.</li>
        <li>Build one list, sorted by store section.</li>
      </ol>
      <Button asChild variant="outline" className="mt-5">
        <Link href="/trips/new" data-testid="first-trip-btn">Start your first trip</Link>
      </Button>
    </EmptyBlock>
  )
}
