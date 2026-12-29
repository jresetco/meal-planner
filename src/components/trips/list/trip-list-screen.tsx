'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ErrorBlock, LoadingBlock, TripScreen } from '../blocks'
import { FinishTripDialog } from '../confirm-dialog'
import { clearMessage, showMessage, useTrip } from '../data'
import type { Trip } from '../data/types'
import { excludedItems, formatTripDates, stockItems, tripName } from '../trip-view'
import { ActiveList } from './active-list'
import { ExcludedItems, ListSections } from './list-sections'
import { listSections, type Row } from './list-view'
import { StockBlock } from './stock-block'
import { TripProgress } from './trip-progress'
import { TripRecipes } from './trip-recipes'

/** `/trips/[id]`: the grocery list of the active trip, or of a finished one to look at. */
export function TripListScreen({ id }: { id: string }) {
  const router = useRouter()
  const store = useTrip(id)
  const { trip, error, saving, refresh, finish } = store
  const [isAskingFinish, setIsAskingFinish] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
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
  if (trip.status === 'FINISHED') return <FinishedTrip trip={trip} reopen={store.reopen} />

  const confirmFinish = async () => {
    setIsBusy(true)
    const result = await finish()
    setIsBusy(false)
    setIsAskingFinish(false)
    if (!result.ok) return
    showMessage('Trip finished.')
    router.push('/')
  }

  return (
    <TripScreen
      title={tripName(trip)}
      titleTestId="trip-title"
      description={formatTripDates(trip)}
      actions={
        <Button
          variant="outline"
          data-testid="finish-trip-btn"
          className="print:hidden"
          onClick={() => setIsAskingFinish(true)}
        >
          Finish trip
        </Button>
      }
    >
      <ActiveList trip={trip} store={store} />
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

function FinishedTrip({ trip, reopen }: { trip: Trip; reopen: ReturnType<typeof useTrip>['reopen'] }) {
  const [isBusy, setIsBusy] = useState(false)
  const [refusal, setRefusal] = useState('')
  const sections = listSections(trip, ownId, null)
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
      description={formatTripDates(trip)}
      actions={
        <Button variant="outline" data-testid="reopen-trip-btn" disabled={isBusy} onClick={() => void tryReopen()}>
          {isBusy ? 'Reopening…' : 'Reopen'}
        </Button>
      }
    >
      <p data-testid="finished-note" className="rounded-lg border bg-card px-4 py-3 text-sm">
        This trip is finished. Reopen it to change the list.
      </p>
      {refusal && (
        <p role="alert" data-testid="reopen-refused" className="rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-900">
          {refusal}. <Link href="/" className="font-semibold underline">Go to trips</Link>
        </p>
      )}
      <TripProgress trip={trip} />
      <TripRecipes lines={trip.lines} />
      <Tabs defaultValue="list" className="space-y-4">
        <TabsList className="print:hidden">
          <TabsTrigger value="list" data-testid="tab-active">List</TabsTrigger>
          <TabsTrigger value="excluded" data-testid="tab-excluded">Excluded by pantry ({excluded.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="list" className="space-y-6">
          <StockBlock rows={stock} />
          <ListSections sections={sections} sectionOrder={trip.sectionOrder} />
          {sections.length === 0 && <Card className="px-5 py-8 text-center text-sm text-muted-foreground">Nothing was on this list.</Card>}
        </TabsContent>
        <TabsContent value="excluded"><ExcludedItems items={excluded} /></TabsContent>
      </Tabs>
    </TripScreen>
  )
}
