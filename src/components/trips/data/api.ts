/** One function per endpoint. All of them resolve to an `ApiResult`; none throws. */
import type { LeftoverAnswer } from '@/lib/trips/leftovers'
import type { SentChange } from '@/lib/trips/service'
import { noteAiFailure } from './ai-notice'
import type { QueuedChange } from './offline/changes'
import { QUICK, request, type ApiResult } from './request'
import type {
  ActiveSnapshot, BuildOptions, HouseholdItemChange, ItemChange,LineChange, NewItem, NewRecurringItem, NewSimpleMeal, NewTrip,
  NewUniversalItem, ReadIngredient, RecipeSearchResult, RecurringChange, RecurringItem, SavedMeal, SimpleMealChange, Staple,
  StapleMode, StoreSection, Trip, TripChange, TripItem, TripList, UniversalItemChange, UniversalListItem,
} from './types'

type Done = { success: true }

const path = (...parts: string[]) => `/api/${parts.map(encodeURIComponent).join('/')}`
const query = (params: Record<string, string>) => `?${new URLSearchParams(params)}`

/** For the requests that may match meals with the AI: remembers when it couldn't help. */
async function matching(answer: Promise<ApiResult<Trip>>): Promise<ApiResult<Trip>> {
  const result = await answer
  if (result.ok && result.data.aiFailed) noteAiFailure(result.data.id)
  return result
}

export const tripsApi = {
  list: () => request<TripList>('GET', path('trips')),
  /** Creates the trip under review; an earlier one still under review is replaced. */
  create: (trip: NewTrip) => matching(request('POST', path('trips'), trip)),
  get: (id: string) => request<Trip>('GET', path('trips', id), undefined, QUICK),
  update: (id: string, change: TripChange) => request<Trip>('PATCH', path('trips', id), change),
  /** `leftovers`: what becomes of each unbought item. With `finishId`, it can be sent again without harm. */
  finish: (id: string, leftovers?: LeftoverAnswer[], finishId?: string) =>
    request<Trip>('PATCH', path('trips', id), { action: 'finish', leftovers, finishId }, QUICK),
  reopen: (id: string) => request<Trip>('PATCH', path('trips', id), { action: 'reopen' }),
  /** Puts a trip under review back to how its list was first resolved. */
  discardEdits: (id: string) => request<Trip>('PATCH', path('trips', id), { action: 'discard_edits' }),
  /** Saves an ingredient as a pantry staple or recurring buy, or takes that back. */
  setHouseholdItem: (id: string, change: HouseholdItemChange) =>
    request<Trip>('PATCH', path('trips', id, 'household-items'), change),
  build: (id: string, options: BuildOptions = {}) => request<Trip>('POST', path('trips', id, 'build'), options),
  rebuild: (id: string) => request<Trip>('POST', path('trips', id, 'rebuild')),
  /** Try again to match the open lines. */
  resolve: (id: string) => matching(request('POST', path('trips', id, 'resolve'))),

  addLines: (id: string, text: string) => matching(request('POST', path('trips', id, 'recipes'), { text })),
  updateLine: (id: string, lineId: string, change: LineChange) =>
    matching(request('PATCH', path('trips', id, 'recipes', lineId), change)),
  removeLine: (id: string, lineId: string) => request<Trip>('DELETE', path('trips', id, 'recipes', lineId)),

  /** With `sent`, the same change can be sent again without harm. */
  addItem: (id: string, item: NewItem, sent?: SentChange) =>
    request<TripItem>('POST', path('trips', id, 'items'), { ...item, sent }, QUICK),
  updateItem: (id: string, itemId: string, change: ItemChange, sent?: SentChange) =>
    request<TripItem>('PATCH', path('trips', id, 'items', itemId), { ...change, sent }, QUICK),
  removeItem: (id: string, itemId: string) =>
    request<{ deleted: boolean }>('DELETE', path('trips', id, 'items', itemId), undefined, QUICK),

  searchRecipes: (q: string, limit = 8) =>
    request<RecipeSearchResult[]>('GET', path('trips', 'recipe-search') + query({ q, limit: String(limit) })),
  /** Names and amounts of typed lines, one entry per line; null where there is no ingredient. Saves nothing. */
  readIngredients: (lines: string[]) =>
    request<(ReadIngredient | null)[]>('POST', path('trips', 'read-ingredients'), { lines }, QUICK),
  /** For polling: pass the previous answer's `version` as `since`. */
  active: (since?: string, signal?: AbortSignal) =>
    request<ActiveSnapshot>('GET', path('trips', 'active') + (since ? query({ since }) : ''), undefined, { signal }),
}

/** Send a change from the outbox. The server refuses it when someone other than `account` is signed in. */
export function sendChange(
  { id, tripId, itemId, action }: QueuedChange,
  about: Omit<SentChange, 'id' | 'seen'> & { account?: string }
): Promise<ApiResult<TripItem>> {
  const sent = { id, ...about, ...(action.kind === 'change' && { seen: action.seen }) }
  return action.kind === 'add'
    ? tripsApi.addItem(tripId, action.input, sent)
    : tripsApi.updateItem(tripId, itemId, action.input, sent)
}

export const universalItemsApi = {
  list: ({ includeBought = false } = {}, signal?: AbortSignal) =>
    request<UniversalListItem[]>(
      'GET', path('universal-items') + (includeBought ? query({ includeBought: 'true' }) : ''), undefined,
      { ...QUICK, signal }
    ),
  create: (item: NewUniversalItem) => request<UniversalListItem>('POST', path('universal-items'), item, QUICK),
  update: (id: string, change: UniversalItemChange) =>
    request<UniversalListItem>('PATCH', path('universal-items', id), change, QUICK),
  remove: (id: string) => request<Done>('DELETE', path('universal-items', id), undefined, QUICK),
}

export const simpleMealsApi = {
  list: () => request<SavedMeal[]>('GET', path('simple-meals')),
  create: (meal: NewSimpleMeal) => request<SavedMeal>('POST', path('simple-meals'), meal),
  update: (id: string, change: SimpleMealChange) => request<SavedMeal>('PATCH', path('simple-meals', id), change),
  remove: (id: string) => request<Done>('DELETE', path('simple-meals', id)),
}

export const sectionOrderApi = {
  /** Every section. The other-store ones always come last, wherever they are saved. */
  get: () => request<StoreSection[]>('GET', path('settings', 'section-order')),
  save: (sections: StoreSection[]) => request<StoreSection[]>('PUT', path('settings', 'section-order'), { sections }),
}

export const recurringApi = {
  /** Includes switched-off items (`isActive: false`). */
  list: () => request<RecurringItem[]>('GET', path('settings', 'recurring-grocery')),
  /** Adds an item, or overwrites the one of the same name: fields left out are reset. */
  save: (item: NewRecurringItem) => request<RecurringItem>('POST', path('settings', 'recurring-grocery'), item),
  update: (id: string, change: RecurringChange) =>
    request<RecurringItem>('PATCH', path('settings', 'recurring-grocery', id), change),
  remove: (id: string) => request<Done>('DELETE', path('settings', 'recurring-grocery', id)),
}

export const staplesApi = {
  /** Includes removed staples (`isActive: false`); filter them out. */
  list: () => request<Staple[]>('GET', path('settings', 'staples'), undefined, QUICK),
  /** Adds a staple, or changes the mode of the one of that name. */
  save: (ingredientName: string, mode?: StapleMode) =>
    request<Staple>('POST', path('settings', 'staples'), { ingredientName, mode }, QUICK),
  remove: (ingredientName: string) =>
    request<Done>('DELETE', path('settings', 'staples') + query({ name: ingredientName }), undefined, QUICK),
}
