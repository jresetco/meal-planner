import { tripsApi } from './api'
import type { ApiFailure, ApiResult } from './request'
import { createStore } from './store'
import { changeItem, draftItem, dropItem, withDetails, withItems, withLine, withoutLine } from './trip-changes'
import type { BuildOptions, ItemChange, LineChange, NewItem, Trip, TripChange } from './types'

let nextDraft = 1

/** One trip and everything that can be done to it. Used through `useTrip`. */
export function createTripStore(
  tripId: string,
  options: { onStart?: () => void; onFailure?: (failure: ApiFailure) => void } = {}
) {
  const store = createStore<Trip>(() => tripsApi.get(tripId), options)
  /** Ids the server gave to items that were first shown under a temporary one. */
  const storedIds = new Map<string, string>()
  const storedId = (itemId: string) => storedIds.get(itemId) ?? itemId
  const draftIds = new Map<string, string>()

  /** A change that the server answers with the whole trip. */
  const change = (send: () => Promise<ApiResult<Trip>>, optimistic?: (trip: Trip) => Trip) =>
    store.mutate<Trip>({ send, optimistic, commit: (_, trip) => trip })

  return {
    ...store,
    /** A React key that stays the same when an added item gets its stored id. Accepted wherever an item id is. */
    rowId: (itemId: string) => draftIds.get(itemId) ?? itemId,
    /** Label, dates, ticked recurring buys (`recurringItemIds`) and loose items. */
    updateTrip: (input: TripChange) => change(() => tripsApi.update(tripId, input), trip => withDetails(trip, input)),
    addLines: (text: string) => change(() => tripsApi.addLines(tripId, text)),
    updateLine: (lineId: string, input: LineChange) =>
      change(() => tripsApi.updateLine(tripId, lineId, input), trip => withLine(trip, lineId, input)),
    removeLine: (lineId: string) =>
      change(() => tripsApi.removeLine(tripId, lineId), trip => withoutLine(trip, lineId)),
    resolveLines: () => change(() => tripsApi.resolve(tripId)),
    build: (input?: BuildOptions) => change(() => tripsApi.build(tripId, input)),
    rebuild: () => change(() => tripsApi.rebuild(tripId)),
    finish: () => change(() => tripsApi.finish(tripId)),
    reopen: () => change(() => tripsApi.reopen(tripId)),

    addItem: (input: NewItem) => {
      const draft = draftItem(`new-${nextDraft++}`, input)
      return store.mutate({
        send: async () => {
          const result = await tripsApi.addItem(tripId, input)
          if (result.ok) {
            storedIds.set(draft.id, result.data.id)
            draftIds.set(result.data.id, draft.id)
          }
          return result
        },
        optimistic: trip => withItems(trip, items => [...items, draft]),
        commit: (trip, item) => withItems(trip, items => [...items, item]),
      })
    },
    updateItem: (itemId: string, input: ItemChange) =>
      store.mutate({
        send: () => tripsApi.updateItem(tripId, storedId(itemId), input),
        optimistic: trip => withItems(trip, items =>
          items.map(item => (item.id === itemId || item.id === storedId(itemId) ? changeItem(item, input) : item))),
        commit: (trip, stored) => withItems(trip, items => items.map(item => (item.id === stored.id ? stored : item))),
      }),
    removeItem: (itemId: string) => {
      const remove = (trip: Trip) =>
        withItems(trip, items => dropItem(items, item => item.id === itemId || item.id === storedId(itemId)))
      return store.mutate({ send: () => tripsApi.removeItem(tripId, storedId(itemId)), optimistic: remove, commit: remove })
    },
  }
}

export type TripStore = ReturnType<typeof createTripStore>
