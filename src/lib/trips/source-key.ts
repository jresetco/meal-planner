/**
 * What a list row stands for, across rebuilds. Rows built before foods were
 * recognized have a key of the normalized name and the kind of unit
 * ("garlic minced|count:clove"); they are read here too. Safe in the browser.
 */
import { listName, splitFoods } from './food'

const FOOD = 'food'

/** The key stored on a derived item: "garlic|food". */
export const foodSourceKey = (key: string): string => `${key}|${FOOD}`

/** The name in a source key, whatever its scheme. */
export const sourceKeyName = (sourceKey: string): string => sourceKey.slice(0, sourceKey.lastIndexOf('|'))

/** The name to save an item under for the household: its ingredient's, also when it was renamed on the list. */
export const householdName = ({ name, sourceKey, userEditedName }: {
  name: string
  sourceKey: string | null
  userEditedName: boolean
}): string => (userEditedName && sourceKey ? sourceKeyName(sourceKey) : name)

/** A unit that says the same about the food as the one the old key was made of. */
function oldUnit(sourceKey: string): string | null {
  const family = sourceKey.slice(sourceKey.lastIndexOf('|') + 1)
  return family.startsWith('count:') && family !== 'count:none' ? family.slice('count:'.length) : null
}

export interface KeyedRow {
  name: string
  sourceKey: string | null
  unit?: string | null
}

/** The foods a row is for: one, or two for an old row "salt and pepper". */
export function rowFoods(row: KeyedRow, synonyms: ReadonlyMap<string, string>): string[] {
  if (row.sourceKey === null) return [listName(row.name, synonyms, row.unit)]
  const name = sourceKeyName(row.sourceKey)
  const unit = oldUnit(row.sourceKey)
  if (row.sourceKey.endsWith(`|${FOOD}`)) return [listName(name, synonyms)]
  return splitFoods(name).map(food => listName(food, synonyms, unit))
}

export const rowFood = (row: KeyedRow, synonyms: ReadonlyMap<string, string>): string => rowFoods(row, synonyms)[0]
