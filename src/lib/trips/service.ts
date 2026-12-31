/**
 * Shopping trips: everything the API routes call. This is the only trips code
 * that uses the database. Every function takes the household first and treats
 * another household's data as not found. Expected failures are returned as
 * `{ ok: false, reason, message }`; only unexpected ones throw.
 */
export { LineMealSchema, SimpleMealSchema } from './service/common'
export type { Disposition, LooseItem, LooseItemChange } from './loose-items'
export type { AiHelpers, Failure, LineMealInput, LineOutcome, Result, SimpleMealInput } from './service/common'
export { getActiveTripSnapshot, getSectionOrder, getTrip, listTrips, setSectionOrder } from './service/read'
export type { MergeChoice, RecipeChoice, TripDetail, TripLine, TripSnapshot, TripSummary } from './service/read'
export { searchRecipes } from './service/recipe-search'
export type { RecipeSearchResult } from './service/recipe-search'
export {
  addLines, createReviewTrip, discardEdits, rebuildList, removeLine, resolveOpenLines, updateLine,
} from './service/lines'
export type { LineInput } from './service/lines'
export { setHouseholdItem } from './service/household-items'
export type { HouseholdItemInput } from './service/household-items'
export { buildTrip, finishTrip, reopenTrip, updateTrip } from './service/lifecycle'
export type { BuildInput, TripInput } from './service/lifecycle'
export type { Settlement } from './service/leftovers'
export { addItem, removeItem, updateItem } from './service/items'
export type { ItemInput, NewItemInput, SeenItem, SentChange } from './service/items'
export { mergeItems, undoMerge } from './service/merges'
export type { MergeInput } from './service/merges'
export {
  createSimpleMeal, createUniversalItem, deleteSimpleMeal, deleteUniversalItem,
  listSimpleMeals, listUniversalItems, updateSimpleMeal, updateUniversalItem,
} from './service/library'
export type { SimpleMealView, UniversalItemInput } from './service/library'
