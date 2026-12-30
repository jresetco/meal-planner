/** Several ingredients typed or pasted at once. Pure functions. */
import { normalizeItemName } from '@/lib/trips/item-name'
import { splitLines, stripMarkers } from '@/lib/trips/parse-lines'
import type { ReadIngredient } from './data/types'
import { countLabel } from './trip-view'

/** The same limits as the server's. */
export const MAX_LINES = 100
const MAX_LINE_LENGTH = 500
const MAX_INGREDIENTS = 200

const HEADING = /^#+\s|^(?!\d).*:$|^for the [^\d,:]+$|^ingredients$/i
const MORE_BULLETS = /^[■□◆◇◉○►▸➤➢✅∙⁃»]+\s*/

/**
 * The ingredients in a text, one per line, without bullets, checkboxes,
 * numbering, bold markers, headings ("Sauce:") and blank lines.
 */
export const ingredientLines = (text: string): string[] =>
  splitLines(text.replace(/[\u2028\u2029]/g, '\n').replace(/[\u200B\u2060\uFEFF]|\*\*|__/g, ''))
    .map(line => stripMarkers(line.trim().replace(MORE_BULLETS, '')))
    .filter(line => line && !HEADING.test(line))

/** What keeps these lines from being added to a meal that has `count` ingredients, or null. */
export function findLineProblem(lines: string[], count: number): string | null {
  const tooLong = lines.find(line => line.length > MAX_LINE_LENGTH)
  if (tooLong) return `This line is too long for one ingredient: "${tooLong.slice(0, 40)}…"`
  if (lines.length > MAX_LINES) return `That is ${lines.length} ingredients. Add up to ${MAX_LINES} at a time.`
  return count + lines.length > MAX_INGREDIENTS
    ? `A meal can have up to ${MAX_INGREDIENTS} ingredients, and this one has ${count}.`
    : null
}

export interface NewIngredient extends ReadIngredient {
  /** As typed, without its marker. */
  line: string
}

export interface Sorted {
  added: NewIngredient[]
  /** Names that are there already, and names that are there but unticked. */
  repeated: string[]
  unticked: string[]
}

/**
 * Sort out which ingredients are new. Names are compared as the server compares
 * them for the ticks. The same ingredient twice in one paste, with different
 * amounts, is kept twice: the list adds the amounts up.
 */
export function sortNew(ingredients: NewIngredient[], existing: { name: string; included?: boolean }[]): Sorted {
  const known = new Map<string, boolean>()
  for (const { name, included = true } of existing) {
    const key = normalizeItemName(name)
    known.set(key, included || known.get(key) === true)
  }
  const sorted: Sorted = { added: [], repeated: [], unticked: [] }
  const seen = new Set<string>()
  for (const ingredient of ingredients) {
    const { name, quantity, unit } = ingredient
    const key = normalizeItemName(name)
    const isTicked = known.get(key)
    const exact = JSON.stringify([key, quantity, unit])
    if (isTicked === undefined && !seen.has(exact)) sorted.added.push(ingredient)
    else {
      const names = isTicked === false ? sorted.unticked : sorted.repeated
      if (!names.includes(name)) names.push(name)
    }
    seen.add(exact)
  }
  return sorted
}

/** "a", "a and b", "a, b and c", or the first few and how many more. */
function listNames(names: string[]): string {
  const shown = names.length > 5 ? [...names.slice(0, 4), `${names.length - 4} more`] : names
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`
}

/** What was left out and why, or null when everything was added. */
export function describeSkipped({ added, repeated, unticked }: Sorted): string | null {
  if (repeated.length + unticked.length === 0) return null
  return [
    added.length > 0 && `${countLabel(added.length, 'ingredient')} added.`,
    repeated.length > 0 && `Left out, already in this meal: ${listNames(repeated)}.`,
    unticked.length > 0 && `Left out, already here but unticked: ${listNames(unticked)}. Tick what you want to buy.`,
  ].filter(Boolean).join(' ')
}
