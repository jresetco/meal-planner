import { normalizeItemName } from '@/lib/ai/grocery-generator'
import { parseItems } from '../resolve'

/** A line's extra items as typed, and the normalized names left off for this trip. */
export interface Extras {
  extraItems: string[]
  excluded: string[]
}

const nameOf = (text: string): string | undefined => {
  const [item] = parseItems([text])
  return item && normalizeItemName(item.name)
}

/**
 * Add ingredients to a recipe line, or take one off, for this trip only.
 * Returns a message when one can't be added; then none is. `own` are the names of the recipe's
 * ingredients: exclusions go by name, so an added one shares their tick.
 */
export function changeExtras(
  { extraItems, excluded }: Extras,
  own: string[],
  { add, remove }: { add?: string | string[]; remove?: string }
): Extras | string {
  const ownNames = new Set(own.map(normalizeItemName))
  if (remove !== undefined) {
    const name = normalizeItemName(remove)
    extraItems = extraItems.filter(item => nameOf(item) !== name)
    // Otherwise it would be left off when it is added again.
    if (!ownNames.has(name)) excluded = excluded.filter(other => other !== name)
  }
  // Compared with what was there before, so that one paste can hold an ingredient twice, like a recipe.
  const earlier = new Set(extraItems.map(nameOf))
  for (const added of add === undefined ? [] : [add].flat()) {
    const text = added.trim()
    const name = nameOf(text)
    if (!name) return 'Enter the name of an ingredient'
    if (earlier.has(name)) return `"${text}" is already added to this meal`
    if (excluded.includes(name)) return `"${text}" is unticked in this recipe. Tick it instead of adding it`
    extraItems = [...extraItems, text]
  }
  return { extraItems, excluded }
}
