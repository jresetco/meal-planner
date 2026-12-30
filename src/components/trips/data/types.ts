/** The trip data as the browser receives it. Types only: nothing here reaches the server code. */
import type { GroceryItem, PantryStaple, RecurringGroceryItem, UniversalItem } from '@prisma/client'
import type { LeftoverAnswer } from '@/lib/trips/leftovers'
import type {
  BuildInput, HouseholdItemInput, ItemInput,LineInput, NewItemInput, RecipeSearchResult, SimpleMealInput, SimpleMealView,
  TripDetail, TripInput, TripLine, TripSnapshot, TripSummary, UniversalItemInput,
} from '@/lib/trips/service'
import type { TypedIngredient } from '@/lib/trips/typed-ingredients'
import type { StoreSection } from '@/types'

/** A server type after JSON: every Date is an ISO string. */
export type Wire<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Wire<U>[]
    : T extends object
      ? { [K in keyof T]: Wire<T[K]> }
      : T

/** `aiFailed`: the AI helper couldn't help with the request this answers. */
export type Trip = Wire<TripDetail> & { aiFailed?: true }
export type Line = Wire<TripLine>
export type LineIngredient = Line['ingredients'][number]
export type LooseItem = Trip['looseItems'][number]
export type Disposition = LooseItem['disposition']
export type TripItem = Wire<GroceryItem>
export type TripListEntry = Wire<TripSummary>
export type TripList = { active: TripListEntry | null; review: TripListEntry | null; history: TripListEntry[] }
export type ActiveSnapshot = Wire<TripSnapshot>
export type UniversalListItem = Wire<UniversalItem>
export type SavedMeal = Wire<SimpleMealView>
export type RecurringItem = Wire<RecurringGroceryItem>
export type Staple = Wire<PantryStaple>
export type { RecipeSearchResult, StoreSection, TypedIngredient as ReadIngredient }

// What the endpoints accept. Dates are "YYYY-MM-DD".
export type NewTrip = {
  text: string
  label?: string | null
  startDate?: string | null
  endDate?: string | null
}
export type TripChange = Wire<TripInput>
export type LineChange = LineInput
export type HouseholdItemChange = HouseholdItemInput
export type BuildOptions = Omit<BuildInput, 'finishActive'> & {
  finishActive?: { tripId: string; leftovers: LeftoverAnswer[]; finishId?: string }
}
export type NewItem = NewItemInput
export type ItemChange = ItemInput
export type NewUniversalItem = UniversalItemInput
export type UniversalItemChange = Partial<UniversalItemInput> & { isBought?: boolean }
export type NewSimpleMeal = SimpleMealInput
export type SimpleMealChange = Partial<SimpleMealInput>
export type RecurringChange = {
  quantity?: number | null
  unit?: string | null
  section?: StoreSection
  notes?: string | null
  isActive?: boolean
  defaultTicked?: boolean
}
export type NewRecurringItem = RecurringChange & { name: string }
export type StapleMode = Staple['mode']
