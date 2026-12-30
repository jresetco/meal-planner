import { createHash } from 'node:crypto'
import { suggestSection } from '@/lib/ai/grocery-generator'
import { expandFractions, NUMBER, takeAmount, takeUnit } from './amount-text'
import { FROZEN_AFTER, foodKey, isDescription, readFood, splitFoods } from './food'
import { ALL_SECTIONS, type NormalizedIngredient } from './types'
import { canonicalizeUnit, convertQuantity, lookupUnit } from './units'

/**
 * Normalizes raw ingredient lines. Must return exactly one entry per line, in
 * order; anything else is rejected and the built-in parser is used.
 */
export type AiNormalize = (lines: string[]) => Promise<NormalizedIngredient[]>

/** Part of the cache key. Increase it when normalization starts giving different results. */
export const NORMALIZER_VERSION = 1

export interface NormalizeResult {
  ingredients: NormalizedIngredient[]
  source: 'ai' | 'parser'
  /**
   * Whether the result may be stored in RecipeIngredientCache. Only AI results,
   * and parser results for structured (custom) recipes that never need the AI,
   * are cached. Caching the parser's fallback for raw lines would keep it
   * permanently after a short AI outage.
   */
  cacheable: boolean
}

// ───────────────────────── Units ─────────────────────────

const SIZE_WORDS = /^(?:(?:extra[\s-]large|large|medium|small|heaping|heaped|scant|generous|level|rounded|packed)\s+)+/i

// A package size in front of its container: "14.5-oz can", "2-inch piece".
const CONTAINER = 'cans?|tins?|jars?|packages?|pkgs?|packs?|packets?|bags?|box(?:es)?|bottles?|cartons?|containers?|tubes?|loaf|loaves|blocks?|pieces?|knobs?'
const SIZED_PACKAGE =
  String.raw`${NUMBER}[\s-]*(?:fl\.?\s*oz|oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|l|inch(?:es)?|")\.?[\s-]+(?=(?:${CONTAINER})\b)`
const PACKAGE_SIZE = new RegExp(`^${SIZED_PACKAGE}`, 'i')

/** Whether a line says how big a package is, which `parseIngredientLine` drops: "5 lb bag potatoes". */
export const hasPackageSize = (line: string): boolean =>
  new RegExp(SIZED_PACKAGE, 'i').test(line.replace(/[()]/g, ' '))

/**
 * Read a second amount after the first. "1 cup plus 2 tbsp sugar" adds up;
 * otherwise ("1 cup / 240 ml milk", "2 lb. 3 oz. beef") the first amount stands.
 */
function takeSecondAmount(quantity: number, unit: string, text: string): { quantity: number; rest: string } {
  const joiner = /^(\+|plus\b|\/)?\s*/i.exec(text)
  const amount = takeAmount(text.slice(joiner?.[0].length ?? 0))
  const second = takeUnit(amount.rest)
  if (amount.quantity === null || second.unit === null) return { quantity, rest: text }
  const extra = convertQuantity(amount.quantity, second.unit, unit)
  if (joiner?.[1] === '/') return { quantity, rest: second.rest }
  if (extra === null) return { quantity, rest: text }
  return { quantity: joiner?.[1] ? quantity + extra : quantity, rest: second.rest }
}

const WEIGHT = String.raw`${NUMBER}(?:\s*(?:-|–|to)\s*${NUMBER})?[\s-]*(?:oz|ounces?|lbs?|pounds?|g|grams?|kg)\b\.?`
// "4 (6 ounce) fillets", "5 large 2 lbs potatoes": what the counted things weigh.
const WEIGHT_OF_COUNTED = new RegExp(`^${WEIGHT}\\s+(?=[a-z])`, 'i')
// "1.5 lbs 3 large chicken breasts": how many the weighed things are.
const COUNT_OF_WEIGHED = new RegExp(String.raw`^\d+\s+(?:(?:extra[\s-]large|large|medium|small|whole)\s+)+`, 'i')
// "1-inch piece ginger", "2 inches of ginger", "1 (1-inch) piece ginger": a knob is an inch.
const INCHES = String.raw`[\s-]*inch(?:es)?\b`
const GINGER_INCHES = new RegExp(
  String.raw`^(?:(${NUMBER})\s*\(\s*)?(${NUMBER})${INCHES}[\s)-]*(?:(?:piece|knob|chunk)s?\s+)?(?:of\s+)?(?=[^,(]*\bginger\b)`, 'i')
// "20 cranks black pepper"
const TURNS = /^(?:cranks?|grinds?|turns?|twists?)\s+(?:of\s+)?(?=.*\bpepper\b)/i
// Words that say how much on their own: "Dash of nutmeg", "drizzle olive oil".
const ONE_OF = new Set(['dash', 'pinch', 'handful', 'drizzle', 'splash', 'squeeze', 'sprinkle'])

// ───────────────────────── Names ─────────────────────────

const OPTIONAL = /[\s,;(–-]*\boptional\b[):]*/i

// Descriptions that can come before a comma without being the ingredient:
// "boneless, skinless chicken thighs".
const DESCRIPTOR = 'boneless|skinless|bone-in|skin-on|fresh|ripe|firm|thick|thin|lean|raw|frozen|large|medium|small|red|green|yellow|orange'
const ONLY_DESCRIPTORS = new RegExp(String.raw`^(?:(?:${DESCRIPTOR})(?:\s+|$))+$`, 'i')

// "4 fillets, 6 ounces each"
const WEIGHT_EACH = new RegExp(String.raw`[\s,]+(?:about\s+)?${WEIGHT}\s+each\b`, 'i')

function cleanName(text: string): string {
  const [first, ...others] = text
    .replace(/\([^)]*\)/g, ' ')
    .replace(WEIGHT_EACH, ' ')
    .trim()
    .replace(FROZEN_AFTER, 'frozen $1')
    .split(/[,;]|\s[-–—]\s/)
    .map(part => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  let name = first ?? ''
  while (others.length > 0 && (ONLY_DESCRIPTORS.test(name) || isDescription(name))) name = `${name} ${others.shift()}`
  return name
    .replace(/^of\s+/i, '')
    .replace(/\s+(?:(?:or\s+)?to taste|as needed|divided|for (?:garnish|serving|topping|dusting|greasing|frying)\b.*)$/i, '')
    .replace(/^[\s.:*-]+|[\s.:*-]+$/g, '')
}

/** Without the recipe's remarks: "cornstarch dissolved in water" is no drink. */
const sectionFor = (name: string, unit: string | null = null) => {
  const { key, label } = readFood(name, unit)
  return suggestSection(key.startsWith('fresh ') ? key : label)
}

function build(
  name: string,
  quantity: number | null,
  unit: string | null,
  optional: boolean
): NormalizedIngredient {
  return { name, quantity, unit, section: sectionFor(name, unit), optional }
}

// ───────────────────────── Parsing ─────────────────────────

// "Sauce:", "For the marinade", "Topping ideas", "This is all you need"
// "Please note that ...", "To Make the Patties", "1x 2x 3x"
const HEADING = new RegExp([
  String.raw`^(?!\d).*:$`, String.raw`^for the [^\d,:]+$`, String.raw`^(?!\d).*\b(?:ingredients|ideas|toppings|garnishes|add-ins|directions|instructions)$`,
  String.raw`^(?:this|these|here) (?:is|are)\b`, String.raw`^please\b`, String.raw`^(?:note|tip)s?\s*[:–-]`,
  String.raw`^to (?:make|assemble|prepare|finish)\b[^\d]*$`, String.raw`^(?:\d+\s*x\s*)+$`,
  // A step of the directions: "Add ½ lb ground beef, ... to a large bowl."
  String.raw`^(?:add|combine|whisk|preheat|stir|place|bring|heat|cook)\b.{60,}\.$`,
].join('|'), 'i')
// Names of a part of the recipe, when the amounts follow below it.
const TITLE = /^\**\s*(?:salad|sauce|dressing|marinade|vinaigrette|filling|stir[\s-]?fry(?: sauce)?|crust|glaze|slaw|bowls?|meatballs?|patties)\s*\**$/i

/** Whether a line is the title of the lines below it: "SAUCE", followed by "2 tbsp soy sauce". Alone, a sauce is something to buy. */
export const isTitle = (line: string, next: string | undefined): boolean =>
  TITLE.test(line.trim()) && next !== undefined && takeAmount(expandFractions(next)).quantity !== null

// "Optional toppings: avocado, sour cream"
const LIST_LABEL = /^[^:,\d]*\b(?:toppings?|garnish(?:es)?|serve|serving|optional|sides?)\s*:\s*(?=\S)/i

const CAN_COUNTS: Record<string, number> = { one: 1, two: 2, three: 3 }
const CAN_AFTER = /^([^,]*?[a-z][^,]*?(?:,[^,]*?)?)[\s,]+(?:(one|two|three|\d)\s+)?(?:cans?|tins?)\s*(?:$|,)/i
const CANNED_TOMATOES = /^(?:(?:diced|whole|peeled|stewed|fire[\s-]roasted)\s+)+tomato/i
const TOMATO_CANS = [14, 14.5, 15, 28]

/** "15 oz black beans, one can", "14 ounces diced tomatoes": the weight is that of a can. */
function readWeighedCan(ounces: number, text: string): { quantity: number; rest: string } | null {
  const after = CAN_AFTER.exec(text)
  if (after) return { quantity: CAN_COUNTS[after[2]?.toLowerCase()] ?? Number(after[2] ?? 1), rest: after[1] }
  return TOMATO_CANS.includes(ounces) && CANNED_TOMATOES.test(text) ? { quantity: 1, rest: text } : null
}

/** What comes after "optional" explains it: "2 cups rice optional arborio". */
function withoutOptional(line: string): string {
  const at = OPTIONAL.exec(line)
  if (!at) return line
  const before = line.slice(0, at.index)
  const named = takeUnit(takeAmount(expandFractions(before)).rest).rest
  const isInBrackets = /[(\[]/.test(at[0]) || before.lastIndexOf('(') > before.lastIndexOf(')')
  return named.length > 2 && !lookupUnit(named) && !isInBrackets && !/^\s*$/.test(before) && !line.slice(at.index + at[0].length).startsWith(',')
    ? before : line.replace(OPTIONAL, ' ')
}

/** Parse one raw recipe line, or null for blank lines and headings ("Sauce:"). */
export function parseIngredientLine(line: string): NormalizedIngredient | null {
  const optional = OPTIONAL.test(line)
  let text = expandFractions(withoutOptional(line.replace(LIST_LABEL, '')))
    .replace(/^[\s•*·–—-]+/, '')
    .replace(/\*+$/, '')
    // "Heaping ¼ cup"
    .replace(/^(?:an?\s+)?(?:heaping|heaped|scant|generous)\s+(?=[\d.])/i, '')
    .replace(GINGER_INCHES, (_, count: string | undefined, inches: string) =>
      `${(takeAmount(count ?? '1').quantity ?? 1) * (takeAmount(inches).quantity ?? 1)} knob `)
    .trim()
  if (!text || HEADING.test(text)) return null

  let quantity: number | null
  if (PACKAGE_SIZE.test(text)) {
    // "14 oz can tomatoes" is one can.
    quantity = 1
    text = text.replace(PACKAGE_SIZE, '')
  } else {
    ({ quantity, rest: text } = takeAmount(text))
    // "a pinch of salt", "Pinch of salt"
    if (quantity === null) {
      const article = /^(?:an?|scant|heaping|generous)\s+(?:small\s+|large\s+)?/i.exec(text)
      const { unit, rest } = takeUnit(article ? text.slice(article[0].length) : text)
      if (unit && (article || /^of\s/i.test(rest) || ONE_OF.has(unit))) {
        const name = cleanName(rest)
        return name ? build(name, 1, unit, optional) : null
      }
    }
  }

  let unit: string | null = null
  if (quantity !== null) {
    text = text
      .replace(/^\([^)]*\)\s*/, '')
      .replace(/^(?:[x×]|,)\s*(?=\d)/i, '') // "2 x 400g tins", "2, 15 oz cans"
      .replace(PACKAGE_SIZE, '')
      .replace(/^(?:mini|small|medium|large)\s+or\s+\d+\s+(?:mini|small|medium|large)[\s,]+/i, '') // "4 mini or 1 large cucumber"
      .replace(SIZE_WORDS, '')
      .replace(TURNS, 'dashes ')
    const dozen = /^dozen\s+/i.exec(text)
    if (dozen) {
      quantity *= 12
      text = text.slice(dozen[0].length)
    }
    ({ unit, rest: text } = takeUnit(text))
    if (unit) {
      ({ quantity, rest: text } = takeSecondAmount(quantity, unit, text))
      text = text.replace(COUNT_OF_WEIGHED, '')
      const can = unit === 'oz' ? readWeighedCan(quantity, text) : null
      if (can) ({ quantity, rest: text, unit } = { ...can, unit: 'can' })
    } else {
      text = text.replace(WEIGHT_OF_COUNTED, '')
    }
  }

  // "Avocado, lettuce, red onion and lime" stays whole: `splitFoods` makes an item of each.
  if (quantity === null && text.includes(',') && splitFoods(text).length > 2) return build(text.replace(/\s+/g, ' '), null, null, optional)

  let name = cleanName(text)
  if (quantity !== null && unit === null) {
    // "3 garlic cloves" and "3 cloves garlic" are the same thing.
    const trailing = /^(garlic) (cloves?)$|^(celery) (stalks?|ribs?)$/i.exec(name)
    if (trailing) {
      name = trailing[1] ?? trailing[3]
      unit = lookupUnit(trailing[2] ?? trailing[4])
    }
  }
  return name ? build(name, quantity, unit, optional) : null
}

interface RawEntry {
  name: string
  quantity: number | null
  unit: string | null
  optional: boolean
}

function readQuantity(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null
  return typeof value === 'string' ? takeAmount(expandFractions(value)).quantity : null
}

function readEntries(raw: unknown): RawEntry[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry: unknown) => {
    if (typeof entry === 'string') return [{ name: entry, quantity: null, unit: null, optional: false }]
    if (typeof entry !== 'object' || entry === null) return []
    const { name, quantity, unit, optional } = entry as Record<string, unknown>
    if (typeof name !== 'string') return []
    return [{
      name,
      quantity: readQuantity(quantity),
      unit: typeof unit === 'string' && unit.trim() ? unit : null,
      optional: optional === true,
    }]
  })
}

function normalizeEntry(entry: RawEntry): NormalizedIngredient | null {
  if (entry.quantity === null && entry.unit === null) {
    const parsed = parseIngredientLine(entry.name)
    return parsed && { ...parsed, optional: parsed.optional || entry.optional }
  }
  const name = cleanName(entry.name.replace(OPTIONAL, ' '))
  return name
    ? build(name, entry.quantity, canonicalizeUnit(entry.unit), entry.optional || OPTIONAL.test(entry.name))
    : null
}

/** Accept the AI's answer only when it accounts for every line. */
function checkAiResult(result: NormalizedIngredient[], expected: number): NormalizedIngredient[] {
  if (!Array.isArray(result) || result.length !== expected) {
    throw new Error('AI ingredient normalization returned the wrong number of ingredients')
  }
  return result.map(item => {
    const name = item.name.trim()
    if (!name) throw new Error('AI ingredient normalization returned an empty name')
    return {
      name,
      quantity: readQuantity(item.quantity),
      unit: canonicalizeUnit(item.unit),
      section: ALL_SECTIONS.includes(item.section) ? item.section : sectionFor(name),
      optional: item.optional === true,
    }
  })
}

/**
 * Turn a recipe's stored ingredients into name, amount, unit, section and an
 * optional flag. Handles raw lines (Paprika) and structured entries (custom
 * recipes). Only recipes made up entirely of raw lines go to `aiNormalize`;
 * if it fails, the built-in parser's result is used.
 */
export async function normalizeIngredients(
  rawIngredients: unknown,
  opts: { aiNormalize?: AiNormalize } = {}
): Promise<NormalizeResult> {
  const entries = readEntries(rawIngredients).filter((entry, i, all) => !isTitle(entry.name, all[i + 1]?.name))
  const kept = entries.flatMap(entry => {
    const parsed = normalizeEntry(entry)
    return parsed ? [{ entry, parsed }] : []
  })
  const isRawLines = entries.every(e => e.quantity === null && e.unit === null)
  const fallback: NormalizeResult = {
    ingredients: kept.map(k => k.parsed),
    source: 'parser',
    cacheable: !isRawLines,
  }
  if (!opts.aiNormalize || !isRawLines || kept.length === 0) return fallback
  try {
    const result = await opts.aiNormalize(kept.map(k => k.entry.name))
    return { ingredients: checkAiResult(result, kept.length), source: 'ai', cacheable: true }
  } catch (error) {
    console.error('AI ingredient normalization failed, using the parser:', error)
    return fallback
  }
}

// ───────────────────────── The recipe's own words ─────────────────────────

const PACKAGE_OUNCES = new RegExp(String.raw`(\d+(?:\.\d+)?)[\s-]*(?:oz|ounces?)\b\.?[\s)-]*(?:${CONTAINER})\b|\b(?:${CONTAINER})\s*\(\s*(\d+(?:\.\d+)?)[\s-]*(?:oz|ounces?)\b`, 'i')

/** Ounces in one package: "1 (28 oz) can", "2 cans (15 ounces each)". */
function readPackageOz(line: string): number | undefined {
  const match = PACKAGE_OUNCES.exec(line)
  const amount = match ? null : /^\s*(\d+(?:\.\d+)?)[\s-]*(?:oz|ounces?)\b\.?\s+(.+)$/i.exec(line)
  const can = amount && readWeighedCan(Number(amount[1]), amount[2])
  const ounces = Number(match?.[1] ?? match?.[2] ?? (can ? amount[1] : 0))
  return ounces > 0 ? ounces : undefined
}

/**
 * Add to each normalized ingredient the line it was read from. Ingredients
 * stored earlier, or read by the AI, don't have it. A line belongs to an ingredient
 * of the same food; where that isn't clear, the ingredient stays without one.
 */
export function withLines(ingredients: NormalizedIngredient[], rawIngredients: unknown): NormalizedIngredient[] {
  const lines = readEntries(rawIngredients).flatMap(entry => {
    const parsed = entry.quantity === null && entry.unit === null ? parseIngredientLine(entry.name) : null
    return parsed ? [{ text: entry.name.replace(/\s+/g, ' ').trim(), key: foodKey(parsed.name, parsed.unit) }] : []
  })
  const isTaken = new Set<number>()
  return ingredients.map((ing, i) => {
    const key = foodKey(ing.name, ing.unit)
    const isIt = (at: number) => !isTaken.has(at) && lines[at]?.key === key
    const at = isIt(i) ? i : lines.findIndex((_, k) => isIt(k))
    if (at < 0) return ing
    isTaken.add(at)
    const { text } = lines[at]
    const packageOz = readPackageOz(text)
    return { ...ing, line: text, ...(packageOz !== undefined && { packageOz }) }
  })
}

// ───────────────────────── Cache key ─────────────────────────

// Postgres jsonb doesn't keep key order, so keys are sorted before hashing.
function sortKeys(_key: string, value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
}

/**
 * Stable hash of a recipe's stored ingredients and the normalizer version. A
 * cached result is valid while this matches; see `cacheable` for what to store.
 */
export function contentHash(rawIngredients: unknown): string {
  return createHash('sha256').update(JSON.stringify([NORMALIZER_VERSION, rawIngredients], sortKeys)).digest('hex')
}
