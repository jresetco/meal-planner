import { createHash } from 'node:crypto'
import { suggestSection } from '@/lib/ai/grocery-generator'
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

// ───────────────────────── Amounts ─────────────────────────

const NUMBER = String.raw`(?:\d+[\s-]+\d+\/\d+|\d+\/\d+|\d{1,3}(?:,\d{3})+(?!\d)|\d*\.\d+|\d+)`
const LEADING_AMOUNT = new RegExp(String.raw`^(${NUMBER})(?:\s*(?:-|–|—|\bto\b|\bor\b)\s*(${NUMBER}))?(?![\d/])`, 'i')

/** Rewrite "1½" and "1⁄2" with plain digits and slashes. */
function expandFractions(text: string): string {
  return text
    .replace(/[\u00BC-\u00BE\u2150-\u215E]/g, ch => ` ${ch.normalize('NFKD')} `)
    .replace(/\u2044/g, '/')
    .replace(/\s+/g, ' ')
    .trim()
}

function toNumber(text: string): number | null {
  let total = 0
  for (const part of text.replace(/,/g, '').split(/[\s-]+/)) {
    const [numerator, denominator] = part.split('/')
    total += Number(numerator) / (denominator === undefined ? 1 : Number(denominator))
  }
  return Number.isFinite(total) && total > 0 ? total : null
}

/** Read a leading amount. A range ("2-3") gives its upper end, to buy enough. */
function takeAmount(text: string): { quantity: number | null; rest: string } {
  const match = LEADING_AMOUNT.exec(text)
  if (!match) return { quantity: null, rest: text }
  return {
    quantity: toNumber(match[2] ?? match[1]),
    rest: text.slice(match[0].length).trim(),
  }
}

// ───────────────────────── Units ─────────────────────────

const LEADING_UNIT = /^(fl\.?\s*oz|fluid\s+(?:ounces?|oz)|[a-z]+)\.?(?=\s|$)/i
const SIZE_WORDS = /^(?:(?:extra[\s-]large|large|medium|small|heaping|heaped|scant|level|rounded|packed)\s+)+/i

// A package size in front of its container: "14.5-oz can", "2-inch piece".
const CONTAINER = 'cans?|tins?|jars?|packages?|pkgs?|packs?|packets?|bags?|box(?:es)?|bottles?|cartons?|containers?|tubes?|loaf|loaves|blocks?|pieces?|knobs?'
const SIZED_PACKAGE =
  String.raw`${NUMBER}[\s-]*(?:fl\.?\s*oz|oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|l|inch(?:es)?|")\.?[\s-]+(?=(?:${CONTAINER})\b)`
const PACKAGE_SIZE = new RegExp(`^${SIZED_PACKAGE}`, 'i')

/** Whether a line says how big a package is, which `parseIngredientLine` drops: "5 lb bag potatoes". */
export const hasPackageSize = (line: string): boolean =>
  new RegExp(SIZED_PACKAGE, 'i').test(line.replace(/[()]/g, ' '))

function takeUnit(text: string): { unit: string | null; rest: string } {
  const match = LEADING_UNIT.exec(text)
  const unit = match && lookupUnit(match[1])
  const rest = match ? text.slice(match[0].length).trim() : ''
  // "2 cloves" with nothing after it: the word is the ingredient.
  return unit && rest ? { unit, rest } : { unit: null, rest: text }
}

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

// ───────────────────────── Names ─────────────────────────

const OPTIONAL = /[\s,;(–-]*\boptional\b[):]*/i

// Descriptions that can come before a comma without being the ingredient:
// "boneless, skinless chicken thighs".
const DESCRIPTOR = 'boneless|skinless|bone-in|skin-on|fresh|ripe|firm|thick|thin|lean|raw|frozen|large|medium|small'
const ONLY_DESCRIPTORS = new RegExp(String.raw`^(?:(?:${DESCRIPTOR})(?:\s+|$))+$`, 'i')

function cleanName(text: string): string {
  const [first, ...others] = text
    .replace(/\([^)]*\)/g, ' ')
    .split(/[,;]|\s[-–—]\s/)
    .map(part => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  let name = first ?? ''
  while (others.length > 0 && ONLY_DESCRIPTORS.test(name)) name = `${name} ${others.shift()}`
  return name
    .replace(/^of\s+/i, '')
    .replace(/\s+(?:to taste|as needed|divided|for (?:garnish|serving|topping|dusting|greasing|frying)\b.*)$/i, '')
    .replace(/^[\s.:*-]+|[\s.:*-]+$/g, '')
}

function build(
  name: string,
  quantity: number | null,
  unit: string | null,
  optional: boolean
): NormalizedIngredient {
  return { name, quantity, unit, section: suggestSection(name), optional }
}

// ───────────────────────── Parsing ─────────────────────────

// "Sauce:", "For the marinade"
const HEADING = /^(?!\d).*:$|^for the [^\d,:]+$/i

/** Parse one raw recipe line, or null for blank lines and headings ("Sauce:"). */
export function parseIngredientLine(line: string): NormalizedIngredient | null {
  const optional = OPTIONAL.test(line)
  let text = expandFractions(line)
    .replace(OPTIONAL, ' ')
    .replace(/^[\s•*·–—-]+/, '')
    .replace(/\*+$/, '')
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
      const article = /^an?\s+/i.exec(text)
      const { unit, rest } = takeUnit(article ? text.slice(article[0].length) : text)
      if (unit && (article || /^of\s/i.test(rest))) {
        const name = cleanName(rest)
        return name ? build(name, 1, unit, optional) : null
      }
    }
  }

  let unit: string | null = null
  if (quantity !== null) {
    text = text
      .replace(/^\([^)]*\)\s*/, '')
      .replace(/^[x×]\s*(?=\d)/i, '') // "2 x 400g tins"
      .replace(PACKAGE_SIZE, '')
      .replace(SIZE_WORDS, '')
    const dozen = /^dozen\s+/i.exec(text)
    if (dozen) {
      quantity *= 12
      text = text.slice(dozen[0].length)
    }
    ({ unit, rest: text } = takeUnit(text))
    if (unit) ({ quantity, rest: text } = takeSecondAmount(quantity, unit, text))
  }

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
      section: ALL_SECTIONS.includes(item.section) ? item.section : suggestSection(name),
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
  const entries = readEntries(rawIngredients)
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
