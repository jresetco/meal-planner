'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { AddMeal } from '../add-meal'
import { AiNotice } from '../ai-notice'
import { EmptyBlock, ErrorBlock, LoadingBlock, SectionHeading, TripScreen } from '../blocks'
import { ConfirmDialog } from '../confirm-dialog'
import { FinishTripDialog } from '../finish-trip-dialog'
import { showError, showMessage, type Line, type Trip } from '../data'
import { DiscardIcon } from '../icons'
import { IconLegend } from '../mark-buttons'
import { countLabel, formatTripDates, tripName } from '../trip-view'
import { ReviewRow } from './review-row'
import { openLines } from './review-view'
import { CarriedOver, LooseItems, RecurringBuys } from './trip-extras'
import { useBuild } from './use-build'
import { useReview, type Review } from './use-review'
import { useIngredientMarks } from './use-staple-notes'

function showLine(lineId: string | undefined) {
  const row = document.getElementById(`line-${lineId}`)
  row?.scrollIntoView({ block: 'center' })
  row?.focus({ preventScroll: true })
}

/** Check how the pasted list was understood, fix what is open, and build the shopping list. */
export function ReviewScreen({ tripId }: { tripId: string }) {
  const router = useRouter()
  const review = useReview(tripId)
  const { trip, error, refresh } = review
  const isBuilt = trip !== null && trip.status !== 'REVIEW'
  /** Says it once the trip turns out to be built, after a build that got no answer. */
  const unsaid = useRef<(() => Promise<void>) | null>(null)
  const sayIfBuilt = useCallback((say: (() => Promise<void>) | null) => {
    unsaid.current = say
  }, [])

  useEffect(() => {
    if (!isBuilt) return
    void unsaid.current?.()
    router.replace(`/trips/${tripId}`)
  }, [isBuilt, router, tripId])

  if (error?.reason === 'not_found') {
    return (
      <TripScreen title="Review">
        <EmptyBlock title="This trip is gone">
          <p>It was probably replaced by a newer list.</p>
          <p className="mt-3"><Button variant="outline" asChild><Link href="/">Back to trips</Link></Button></p>
        </EmptyBlock>
      </TripScreen>
    )
  }
  if (!trip || isBuilt) {
    return (
      <TripScreen title="Review">
        {error && !trip ? <ErrorBlock error={error} onRetry={() => void refresh()} /> : <LoadingBlock rows={5} />}
      </TripScreen>
    )
  }
  return <TripReview trip={trip} review={review} sayIfBuilt={sayIfBuilt} />
}

function TripReview({ trip, review, sayIfBuilt }: {
  trip: Trip
  review: Review
  sayIfBuilt: (say: (() => Promise<void>) | null) => void
}) {
  const { lines } = trip
  const open = openLines(lines)
  const [marked, setMarked] = useState<string[]>([])
  const content = useRef<HTMLDivElement>(null)
  const mealsHeading = useRef<HTMLDivElement>(null)
  const marks = useIngredientMarks(trip, review.setHouseholdItem)
  const [isAskingDiscard, setIsAskingDiscard] = useState(false)
  const [isDiscarding, setIsDiscarding] = useState(false)
  const build = useBuild(review, {
    onOpenLines(lineIds) {
      setMarked(lineIds)
      showLine(lineIds[0])
    },
    sayIfBuilt,
  })

  const startBuild = () => {
    const invalid = content.current?.querySelector<HTMLElement>('[aria-invalid=true]')
    if (invalid) {
      invalid.focus()
      showError('Fix the marked field first. It has not been saved.')
      return
    }
    void build.start()
  }

  const discard = async () => {
    setIsDiscarding(true)
    const result = await review.discardEdits()
    setIsDiscarding(false)
    setIsAskingDiscard(false)
    if (!result.ok) return
    setMarked([])
    showMessage('Edits discarded.')
    // The button that opened the dialog is off now and can't take the focus back.
    setTimeout(() => mealsHeading.current?.focus({ preventScroll: true }))
  }

  // A trip without a label is already called "Week of" its start date.
  const hasMoreDates = trip.endDate !== null || (trip.startDate !== null && trip.label !== null)

  return (
    <TripScreen
      title="Review"
      description={
        <>
          <p>{tripName(trip)}{hasMoreDates && `, ${formatTripDates(trip)}`}</p>
          <Summary lines={lines} />
        </>
      }
      actions={
        <>
          {/* Null for a trip made before its first review was stored. */}
          {trip.isEdited !== null && (
            <Button
              type="button"
              variant="outline"
              className="max-md:h-11"
              data-testid="discard-edits-btn"
              disabled={!trip.isEdited || review.isWaiting || build.isBuilding}
              onClick={() => setIsAskingDiscard(true)}
            >
              <DiscardIcon className="mr-2 h-4 w-4" />Discard edits
            </Button>
          )}
          <Button variant="outline" className="max-md:h-11" asChild>
            <Link href={`/trips/new?from=${trip.id}`}>Back to edit</Link>
          </Button>
        </>
      }
    >
      <AiNotice tripId={trip.id} />
      <div ref={content} inert={build.isBuilding} className="space-y-8">
        <section className="space-y-3">
          <div ref={mealsHeading} tabIndex={-1} className="focus:outline-none">
            <SectionHeading title="Meals" count={lines.length} />
          </div>
          {lines.some(line => line.isReady) && <IconLegend />}
          {lines.length === 0 ? (
            <Card className="p-4 text-sm text-muted-foreground">No meals on this trip.</Card>
          ) : (
            <ul className="space-y-3">
              {lines.map((line, index) => (
                <ReviewRow
                  key={line.id}
                  index={index}
                  line={line}
                  switchingTo={review.switching[line.id]}
                  isMarked={marked.includes(line.id)}
                  syncProgress={review.syncProgress}
                  marks={marks}
                  onOutcome={outcome => void review.switchOutcome(line, outcome)}
                  onPick={match => void review.pickMatch(line, match)}
                  onChange={async change => (await review.updateLine(line.id, change)).ok}
                  onRemove={() => {
                    void review.removeLine(line.id)
                    // The button is gone, and keyboard focus with it.
                    mealsHeading.current?.focus({ preventScroll: true })
                  }}
                  onResync={() => void review.resync()}
                />
              ))}
            </ul>
          )}
          <AddMeal isAdding={review.isAdding} onAdd={async text => (await review.addMeal(text)).ok} />
        </section>
        <LooseItems items={trip.looseItems} onSave={change => void review.updateTrip(change)} />
        <RecurringBuys trip={trip} onSave={change => void review.updateTrip(change)} />
        <CarriedOver />
      </div>

      <div data-bottom-bar className="sticky bottom-0 z-10 -mx-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t bg-gray-50 px-2 py-3">
        <Button
          size="lg"
          data-testid="build-btn"
          disabled={open.length > 0 || review.isWaiting || build.isBuilding}
          onClick={startBuild}
        >
          {build.isBuilding && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {build.isBuilding ? 'Building…' : 'Build list'}
        </Button>
        <span
          role="status"
          data-testid="build-status"
          className={open.length > 0 ? 'text-sm font-medium text-amber-800' : 'text-sm text-muted-foreground'}
        >
          {build.isBuilding ? 'Sorting ingredients into your list.' : buildStatus(trip, open.length, review.isWaiting)}
        </span>
      </div>

      <ConfirmDialog
        open={isAskingDiscard}
        title="Discard your edits?"
        confirmLabel={isDiscarding ? 'Discarding…' : 'Discard edits'}
        destructive
        busy={isDiscarding}
        confirmTestId="confirm-discard-btn"
        cancelTestId="cancel-discard-btn"
        onConfirm={() => void discard()}
        onCancel={() => setIsAskingDiscard(false)}
      >
        The review goes back to how the app first read your list: matches, servings, ticks, meals, ingredients and items.
        Pantry staples and recurring buys you added stay saved. New recurring buys are no longer ticked for this trip.
      </ConfirmDialog>
      <FinishTripDialog
        open={build.activeTrip !== null}
        starting
        trip={build.activeTrip}
        busy={build.isBuilding}
        onConfirm={leftovers => void build.start(leftovers)}
        onCancel={build.cancel}
      />
    </TripScreen>
  )
}

function buildStatus({ lines, looseItems }: Trip, open: number, isWaiting: boolean): string {
  if (open > 0) return `${countLabel(open, 'row still needs', 'rows still need')} attention.`
  if (isWaiting) return 'Waiting for an answer.'
  if (lines.length > 0) return 'Everything is matched.'
  return looseItems.length > 0
    ? 'The list will contain only loose items, recurring buys and universal items.'
    : 'The list will contain only recurring buys and universal items.'
}

/** "8 meals: 3 from Paprika, 3 manual entries, 2 need your pick". The last part goes to the first open row. */
function Summary({ lines }: { lines: Line[] }) {
  const open = openLines(lines)
  const simple = lines.filter(line => line.isReady && !line.recipe).length
  const recipes = lines.length - open.length - simple
  const parts = [
    recipes > 0 && `${recipes} from Paprika`,
    simple > 0 && countLabel(simple, 'manual entry', 'manual entries'),
  ].filter(Boolean).join(', ')
  return (
    <p data-testid="review-summary" className="font-medium text-foreground">
      {lines.length === 0 ? 'No meals on this trip' : `${countLabel(lines.length, 'meal')}: ${parts}`}
      {open.length > 0 && (
        <>
          {parts && ', '}
          <button
            type="button"
            data-testid="review-jump"
            onClick={() => showLine(open[0].id)}
            className="rounded font-semibold text-amber-800 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
          >
            {countLabel(open.length, 'needs', 'need')} your pick
          </button>
        </>
      )}
    </p>
  )
}
