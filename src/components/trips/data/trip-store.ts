import { listName } from '@/lib/trips/food'
import type { LeftoverAnswer } from '@/lib/trips/leftovers'
import { sendChange, tripsApi } from './api'
import { orEarlierFinish } from './finish-attempt'
import { explainRefusal, seenBefore, withQueued, withStored } from './offline/changes'
import { createOutbox, memoryStorage, type Outbox, type Outcome } from './offline/outbox'
import type { ApiFailure, ApiResult } from './request'
import { createStore } from './store'
import {
  dropItem, synonymsOf, withDetails, withHouseholdItem, withItems, withLine, withoutLine,
} from './trip-changes'
import type { BuildOptions, HouseholdItemChange, ItemChange, LineChange, NewItem, Trip, TripChange } from './types'

interface Options {
  onStart?: () => void
  onFailure?: (failure: ApiFailure) => void
  /** Sends the changes to items. Shared by the whole page, so that they survive leaving the screen. */
  outbox?: Outbox
  /** Where the trip is kept for when there is no connection. */
  device?: { readTrip: (id: string) => Promise<Trip | null>; keepTrip: (trip: Trip) => Promise<void> }
}

/** After this long without an answer, the trip kept on the device is shown. */
const PATIENCE_MS = 1_500

let nextDraft = 1

/**
 * One trip and everything that can be done to it. Used through `useTrip`.
 *
 * Changes to items go through the outbox and work without a connection. All
 * other changes wait until the outbox is empty, and fail when it can't be: the
 * server's answer would lack the unsent changes, or make them impossible.
 */
export function createTripStore(
  tripId: string,
  { onStart, onFailure, outbox = createOutbox({ storage: memoryStorage(), send: sendChange }), device }: Options = {}
) {
  const store = createStore<Trip>(() => tripsApi.get(tripId), {
    onStart,
    onFailure,
    onData: trip => void device?.keepTrip(trip),
    overlay: trip => withQueued(trip, outbox.getChanges()),
    before: outbox.flush,
  })
  /** Ids the server gave to recurring buys that were first shown under a temporary one. */
  const storedIds = new Map<string, string>()
  const storedId = (id: string) => storedIds.get(id) ?? id

  /** A change that the server answers with the whole trip. */
  const change = (send: () => Promise<ApiResult<Trip>>, optimistic?: (trip: Trip) => Trip) =>
    store.mutate<Trip>({ send, optimistic, commit: (_, trip) => trip })

  /** A refusal while the user waits for the answer. Without a connection there is none. */
  const answered = async (itemName: string, outcome: Promise<Outcome>): Promise<Outcome> => {
    const result = await outcome
    if (!result.ok) onFailure?.({ ...result, message: `${itemName}: ${explainRefusal(result)}` })
    return result
  }

  const showKept = async () => {
    const kept = await device?.readTrip(tripId)
    if (kept) store.assume(kept)
  }

  return {
    ...store,
    /** Load the trip and follow the outbox. Returns what ends that. */
    open() {
      const unsubscribe = outbox.subscribe(event => {
        if (event?.change.tripId !== tripId) return store.touch()
        if (event.type === 'saved') return store.commit(trip => withStored(trip, event.item))
        store.touch()
        // The list, or the whole trip, isn't what it was.
        if (event.failure.reason !== 'validation') void store.refresh()
      })
      const timer = setTimeout(showKept, PATIENCE_MS)
      void store.refresh().then(result => {
        clearTimeout(timer)
        if (!result.ok && (result.reason === 'network' || result.reason === 'server')) void showKept()
      })
      return () => {
        clearTimeout(timer)
        unsubscribe()
      }
    },
    /** A React key for an item, also accepted wherever an item id is. An added item keeps its id when it is stored. */
    rowId: (itemId: string) => itemId,
    /** Label, dates, ticked recurring buys (`recurringItemIds`) and loose items. */
    updateTrip: (input: TripChange) => change(
      () => tripsApi.update(tripId, {
        ...input, ...(input.recurringItemIds && { recurringItemIds: input.recurringItemIds.map(storedId) }),
      }),
      trip => withDetails(trip, input)
    ),
    discardEdits: () => change(() => tripsApi.discardEdits(tripId)),
    /** Every line with that ingredient shows it at once. */
    setHouseholdItem: (input: HouseholdItemChange) => {
      const draftId = `new-${nextDraft++}`
      return change(async () => {
        const result = await tripsApi.setHouseholdItem(tripId, input)
        if (result.ok && input.isRecurring) {
          // A tick set meanwhile names the new buy by its temporary id.
          const synonyms = synonymsOf(result.data)
          const isIt = (buy: { name: string }) => listName(buy.name, synonyms) === listName(input.name, synonyms)
          const buy = result.data.recurringItems.find(isIt)
          if (buy) storedIds.set(draftId, buy.id)
        }
        return result
      }, trip => withHouseholdItem(trip, input, draftId))
    },
    addLines: (text: string) => change(() => tripsApi.addLines(tripId, text)),
    updateLine: (lineId: string, input: LineChange) =>
      change(() => tripsApi.updateLine(tripId, lineId, input), trip => withLine(trip, lineId, input)),
    removeLine: (lineId: string) =>
      change(() => tripsApi.removeLine(tripId, lineId), trip => withoutLine(trip, lineId)),
    resolveLines: () => change(() => tripsApi.resolve(tripId)),
    /** `isEarlier`: the list was built by an earlier request that got no answer, with the choices made then. */
    async build(input?: BuildOptions) {
      let isEarlier = false
      const result = await change(async () => {
        const answer = await tripsApi.build(tripId, input)
        if (answer.ok || !input?.finishActive) return answer
        const earlier = await orEarlierFinish(answer, input.finishActive.tripId, tripId)
        isEarlier = earlier.ok
        return earlier
      })
      return { result, isEarlier }
    },
    rebuild: () => change(() => tripsApi.rebuild(tripId)),
    /** A trip with another `finishId` was finished by an earlier request that got no answer, with the choices made then. */
    finish: (leftovers?: LeftoverAnswer[], finishId?: string) => change(async () => {
      const answer = await tripsApi.finish(tripId, leftovers, finishId)
      return answer.ok ? answer : orEarlierFinish(answer, tripId)
    }),
    reopen: () => change(() => tripsApi.reopen(tripId)),

    /** Resolves to the stored item, or to null when that has to wait for a connection. */
    addItem: (input: NewItem) => {
      onStart?.()
      const itemName = input.name.trim()
      return answered(itemName, outbox.add({ tripId, itemName, input }))
    },
    /** The same for a change. */
    updateItem: (itemId: string, input: ItemChange) => {
      onStart?.()
      const item = store.getState().data?.items?.find(shown => shown.id === itemId)
      const itemName = item?.name ?? 'An item'
      return answered(itemName, outbox.add({ tripId, itemId, itemName, input, seen: item && seenBefore(item, input) }))
    },
    removeItem: (itemId: string) => {
      const remove = (trip: Trip) =>
        withItems(trip, items => dropItem(items, item => item.id === itemId))
      return store.mutate({ send: () => tripsApi.removeItem(tripId, itemId), optimistic: remove, commit: remove })
    },
  }
}

export type TripStore = ReturnType<typeof createTripStore>
