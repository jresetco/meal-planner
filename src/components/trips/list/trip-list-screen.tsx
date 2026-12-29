'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ErrorBlock, LoadingBlock, TripScreen } from '../blocks'
import { FinishTripDialog } from '../confirm-dialog'
import { clearMessage, showMessage, useTrip, useTripSync } from '../data'
import type { Trip } from '../data/types'
import { SyncNotice } from '../sync-notice'
import { excludedItems, formatTripDates, stockItems, tripName } from '../trip-view'
import { useKeepPlace } from '../use-keep-place'
import { ActiveList, TAB, TAB_LIST } from './active-list'
import { ExcludedItems, ListSections } from './list-sections'
import { checkedByOther, listSections, type Row } from './list-view'
import { StockBlock } from './stock-block'
import { TripProgress } from './trip-progress'
import { TripRecipes } from './trip-recipes'

/** `/trips/[id]`: the grocery list of the active trip, or of a finished one to look at. */
export function TripListScreen({ id, viewerId }: {
  id: string
  /** The signed-in person's user id. */
  viewerId: string
}) {
  const router = useRouter()
  const store = useTrip(id)
  const { trip, error, saving, refresh, finish } = store
  const [isAskingFinish, setIsAskingFinish] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  /** From the moment the trip is being finished here until this screen is left. */
  const [isFinishing, setIsFinishing] = useState(false)
  const keepPlace = useKeepPlace()
  const { problem, hasEnded, currentTrip } = useTripSync(store, id, { isPaused: isFinishing, around: keepPlace })
  const status = trip?.status

  useEffect(() => {
    if (status === 'REVIEW') router.replace(`/trips/${encodeURIComponent(id)}/review`)
  }, [status, id, router])

  // Changes that are still being sent would be lost.
  useEffect(() => {
    if (!saving) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saving])

  if (!trip) {
    return (
      <TripScreen title="Trip">
        {error ? <ErrorBlock error={error} onRetry={() => void refresh()} /> : <LoadingBlock rows={6} />}
        {error && <Link href="/" className="block text-center text-sm underline">All trips</Link>}
      </TripScreen>
    )
  }
  if (trip.status === 'REVIEW') return <TripScreen title={tripName(trip)}><LoadingBlock rows={6} /></TripScreen>
  if (trip.status === 'FINISHED') {
    return (
      <FinishedTrip
        trip={trip}
        reopen={store.reopen}
        viewerId={viewerId}
        note={hasEnded && <EndedElsewhere currentTrip={currentTrip} />}
        notice={<SyncNotice problem={problem} />}
      />
    )
  }

  const confirmFinish = async () => {
    setIsBusy(true)
    setIsFinishing(true)
    const result = await finish()
    setIsBusy(false)
    setIsAskingFinish(false)
    if (!result.ok) return setIsFinishing(false)
    showMessage('Trip finished.')
    router.push('/')
  }

  return (
    <TripScreen
      title={tripName(trip)}
      titleTestId="trip-title"
      isCompact
      description={formatTripDates(trip)}
      actions={
        <Button
          variant="outline"
          data-testid="finish-trip-btn"
          className="max-md:h-11 print:hidden"
          onClick={() => setIsAskingFinish(true)}
        >
          Finish trip
        </Button>
      }
      notice={<SyncNotice problem={problem} />}
    >
      <ActiveList trip={trip} store={store} viewerId={viewerId} />
      <FinishTripDialog
        open={isAskingFinish}
        tripName={tripName(trip)}
        busy={isBusy}
        onConfirm={() => void confirmFinish()}
        onCancel={() => setIsAskingFinish(false)}
      />
    </TripScreen>
  )
}

const ownId = (itemId: string) => itemId

/** Shown when the list that was open here can't be changed any more, with the way to the current one. */
function EndedElsewhere({ currentTrip }: {
  /** Null when there is none, undefined when that isn't known yet. */
  currentTrip: { id: string; name: string } | null | undefined
}) {
  const box = useRef<HTMLDivElement>(null)
  // The page may be scrolled far down the list that has just become read-only.
  useEffect(() => box.current?.focus(), [])
  return (
    <div
      ref={box}
      tabIndex={-1}
      data-testid="ended-elsewhere"
      className="space-y-3 rounded-lg border border-amber-300 bg-amber-100 px-4 py-3 text-sm text-amber-900 focus:outline-none"
    >
      <p>
        <strong className="block text-base">This trip was finished on another device.</strong>
        {currentTrip && `The current trip is ${currentTrip.name}.`}
        {currentTrip === null && 'No trip is active now. Reopen this one to go on with it.'}
      </p>
      <Button asChild className="max-md:h-12 max-md:w-full max-md:text-base">
        {currentTrip
          ? <Link href={`/trips/${currentTrip.id}`} data-testid="current-trip-link">Open the current list</Link>
          : <Link href="/" data-testid="all-trips-link">Go to trips</Link>}
      </Button>
    </div>
  )
}

function FinishedTrip({ trip, reopen, viewerId, note, notice }: {
  trip: Trip
  reopen: ReturnType<typeof useTrip>['reopen']
  viewerId: string
  /** Takes the place of the usual words about a finished trip. */
  note: ReactNode
  notice: ReactNode
}) {
  const [isBusy, setIsBusy] = useState(false)
  const [refusal, setRefusal] = useState('')
  const sections = listSections(trip, ownId)
  const stock: Row[] = stockItems(trip).map(item => ({ key: item.id, item }))
  const excluded = excludedItems(trip)

  const tryReopen = async () => {
    setIsBusy(true)
    setRefusal('')
    const result = await reopen()
    setIsBusy(false)
    if (result.ok || result.reason !== 'reopen_refused') return
    // Said next to the button instead, where it stays.
    clearMessage()
    setRefusal(result.message)
  }

  return (
    <TripScreen
      title={tripName(trip)}
      titleTestId="trip-title"
      isCompact
      description={formatTripDates(trip)}
      actions={
        <Button variant="outline" data-testid="reopen-trip-btn" className="max-md:h-11" disabled={isBusy} onClick={() => void tryReopen()}>
          {isBusy ? 'Reopening…' : 'Reopen'}
        </Button>
      }
      notice={notice}
    >
      {note || (
        <p data-testid="finished-note" className="rounded-lg border bg-card px-4 py-3 text-sm">
          This trip is finished. Reopen it to change the list.
        </p>
      )}
      {refusal && (
        <p role="alert" data-testid="reopen-refused" className="rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-900">
          {refusal}. <Link href="/" className="font-semibold underline">Go to trips</Link>
        </p>
      )}
      <TripProgress trip={trip} />
      <TripRecipes lines={trip.lines} />
      <Tabs defaultValue="list" className="space-y-4">
        <TabsList className={TAB_LIST}>
          <TabsTrigger value="list" data-testid="tab-active" className={TAB}>List</TabsTrigger>
          <TabsTrigger value="excluded" data-testid="tab-excluded" className={TAB}>Excluded by pantry ({excluded.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="list" className="space-y-4 md:space-y-6">
          <StockBlock rows={stock} />
          <ListSections
            sections={sections}
            sectionOrder={trip.sectionOrder}
            checkedBy={item => checkedByOther(trip, item, viewerId)}
          />
          {sections.length === 0 && <Card className="px-5 py-8 text-center text-sm text-muted-foreground">Nothing was on this list.</Card>}
        </TabsContent>
        <TabsContent value="excluded"><ExcludedItems items={excluded} /></TabsContent>
      </Tabs>
    </TripScreen>
  )
}
