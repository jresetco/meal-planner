'use client'

/**
 * What the screens use. Every hook loads on mount and returns
 * `{ data, error, saving, refresh, mutate }`; most add ready-made changes.
 * A failed change is undone and its message shown in `<MessageArea />`.
 *
 * `sync.ts` keeps the trip and the universal list up to date with other devices.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { simpleMealsApi, tripsApi, universalItemsApi } from './api'
import { clearUndo, showError } from './messages'
import { device, outbox } from './offline'
import type { ApiFailure, ApiResult } from './request'
import { createStore, type Store } from './store'
import { createTripStore } from './trip-store'
import type { NewSimpleMeal, NewUniversalItem, SavedMeal, SimpleMealChange, UniversalItemChange, UniversalListItem } from './types'

const byName = (a: SavedMeal, b: SavedMeal) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })

const reporting = {
  onStart: clearUndo,
  onFailure(failure: ApiFailure) {
    // The screen reacts to these two itself: it marks the lines, or asks to confirm.
    if (failure.reason !== 'not_buildable' && failure.reason !== 'needs_confirmation') showError(failure.message)
  },
}

const useStoreState = <T,>({ subscribe, getState }: Store<T>) => useSyncExternalStore(subscribe, getState, getState)

function useStore<T, S extends Store<T>>(store: S & Store<T>) {
  useEffect(() => {
    void store.refresh()
  }, [store])
  return useStoreState<T>(store)
}

/**
 * One trip. The changes are listed in `trip-store.ts`. Those to items of the
 * active trip also work without a connection, and so does loading it.
 */
export function useTrip(id: string) {
  const store = useMemo(() => createTripStore(id, { ...reporting, outbox, device }), [id])
  useEffect(() => store.open(), [store])
  const { data, error, saving } = useStoreState(store)
  return { ...store, trip: data, error, saving }
}

/** Any other data, e.g. `useResource(sectionOrderApi.get)`. Only the first `load` is used. */
export function useResource<T>(load: () => Promise<ApiResult<T>>) {
  const [store] = useState(() => createStore<T>(load, reporting))
  const { data, error, saving } = useStore(store)
  return { data, error, saving, refresh: store.refresh, mutate: store.mutate }
}

/** The active trip, the one under review, and history. */
export const useTripList = () => useResource(tripsApi.list)

let nextDraft = 1

/** The universal list, bought items included, oldest first. */
export function useUniversalItems() {
  const [actions] = useState(() => {
    const store = createStore<UniversalListItem[]>(() => universalItemsApi.list({ includeBought: true }), reporting)
    const storedIds = new Map<string, string>()
    const storedId = (id: string) => storedIds.get(id) ?? id
    const isIt = (id: string) => (item: UniversalListItem) => item.id === id || item.id === storedId(id)
    return {
      ...store,
      addItem: (input: NewUniversalItem) => {
        const now = new Date().toISOString()
        const draft: UniversalListItem = {
          id: `new-${nextDraft++}`, householdId: '', name: input.name.trim(), quantity: input.quantity ?? null,
          unit: input.unit || null, section: input.section ?? 'OTHER', source: 'manual', boughtAt: null,
          boughtOnTripId: null, createdAt: now, updatedAt: now,
        }
        return store.mutate({
          send: async () => {
            const result = await universalItemsApi.create(input)
            if (result.ok) storedIds.set(draft.id, result.data.id)
            return result
          },
          optimistic: items => [...items, draft],
          commit: (items, item) => [...items, item],
        })
      },
      updateItem: (id: string, change: UniversalItemChange) => {
        const { isBought, ...fields } = change
        const boughtAt = isBought === undefined ? {} : { boughtAt: isBought ? new Date().toISOString() : null }
        return store.mutate({
          send: () => universalItemsApi.update(storedId(id), change),
          optimistic: items => items.map(item => (isIt(id)(item) ? { ...item, ...fields, ...boughtAt } : item)),
          commit: (items, stored) => items.map(item => (item.id === stored.id ? stored : item)),
        })
      },
      removeItem: (id: string) => {
        const remove = (items: UniversalListItem[]) => items.filter(item => !isIt(id)(item))
        return store.mutate({ send: () => universalItemsApi.remove(storedId(id)), optimistic: remove, commit: remove })
      },
    }
  })
  const { data, error, saving } = useStore(actions)
  return { ...actions, items: data, error, saving }
}

/** Saved simple meals, A to Z. Adding and editing wait for the server, which fills in units and sections. */
export function useSimpleMeals() {
  const [actions] = useState(() => {
    const store = createStore<SavedMeal[]>(simpleMealsApi.list, reporting)
    return {
      ...store,
      addMeal: (meal: NewSimpleMeal) =>
        store.mutate({
          send: () => simpleMealsApi.create(meal),
          commit: (meals, stored) => [...meals, stored].sort(byName),
        }),
      updateMeal: (id: string, change: SimpleMealChange) =>
        store.mutate({
          send: () => simpleMealsApi.update(id, change),
          commit: (meals, stored) => meals.map(meal => (meal.id === id ? stored : meal)).sort(byName),
        }),
      removeMeal: (id: string) => {
        const remove = (meals: SavedMeal[]) => meals.filter(meal => meal.id !== id)
        return store.mutate({ send: () => simpleMealsApi.remove(id), optimistic: remove, commit: remove })
      },
    }
  })
  const { data, error, saving } = useStore(actions)
  return { ...actions, meals: data, error, saving }
}
