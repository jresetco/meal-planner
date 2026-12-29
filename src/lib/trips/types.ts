import { STORE_SECTIONS } from '@/lib/constants'
import type { StoreSection } from '@/types'

// Shared types for the trip modules. Union types mirror the Prisma enums so the
// logic modules stay free of any Prisma import (same approach as src/types).

export type TripStatus = 'REVIEW' | 'ACTIVE' | 'FINISHED'
export type TripRecipeKind = 'RECIPE' | 'SIMPLE_MEAL' | 'UNRESOLVED'
export type TripRecipeStatus = 'MATCHED' | 'NEEDS_PICK' | 'UNMATCHED'
export type GroceryItemOrigin = 'RECIPE' | 'MANUAL' | 'RECURRING' | 'UNIVERSAL'
export type StapleMode = 'ALWAYS_HAVE' | 'CHECK_FIRST'
export type StockCheckState = 'NONE' | 'PENDING' | 'HAVE' | 'NEED'

/** Every store section, in enum order. */
export const ALL_SECTIONS: StoreSection[] = STORE_SECTIONS.map(s => s.value)

export interface NormalizedIngredient {
  name: string
  quantity: number | null
  unit: string | null
  section: StoreSection
  optional: boolean
}

/** Origins of the items computed by the merge; the rest are added directly. */
export type DerivedOrigin = Extract<GroceryItemOrigin, 'RECIPE' | 'RECURRING'>

/** One grocery item computed from the trip's recipes and ticked recurring buys. */
export interface DerivedItem {
  /** RECIPE when any recipe needs it, RECURRING when only recurring buys do. */
  origin: DerivedOrigin
  /** Normalized name + unit family; stable across rebuilds. */
  sourceKey: string
  name: string
  quantity: number | null
  unit: string | null
  section: StoreSection
  mealNames: string[]
  isOptional: boolean
}

/** A derived item after the pantry staples were applied. */
export interface StapledItem extends DerivedItem {
  isStaple: boolean
  stockCheck: 'NONE' | 'PENDING'
}

/** A row ready to be created on a trip's grocery list. */
export interface ListItemDraft extends Omit<StapledItem, 'sourceKey' | 'origin'> {
  origin: GroceryItemOrigin
  sourceKey: string | null
  universalItemId: string | null
}
