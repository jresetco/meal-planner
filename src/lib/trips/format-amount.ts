/** Amounts as text. Safe to use in the browser. */
import { lookupUnit } from './units'

const FRACTIONS: [number, string][] = [
  [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞'],
]
export const FRACTION_CHARS = new Map(FRACTIONS.map(([value, char]) => [char, value]))

// The server rounds to two decimals, so a third arrives as 0.33.
const CLOSE = 0.01
const DECIMAL_UNITS = new Set(['g', 'kg', 'ml', 'l'])
const SAME_IN_PLURAL = new Set(['tsp', 'tbsp', 'fl oz', 'oz', 'lb', 'g', 'kg', 'ml', 'l'])
const IRREGULAR: Record<string, string> = { loaf: 'loaves' }

/** 1.5 is "1½", 0.33 is "⅓", 1.432 is "1.43". */
export function formatQuantity(quantity: number, { fractions = true } = {}): string {
  const whole = Math.floor(quantity + CLOSE)
  const rest = quantity - whole
  if (fractions && whole > 0 && Math.abs(rest) < CLOSE) return String(whole)
  const fraction = fractions && FRACTIONS.find(([value]) => Math.abs(rest - value) < CLOSE)
  if (fraction) return `${whole || ''}${fraction[1]}`
  return String(Math.round(quantity * 100) / 100)
}

function pluralUnit(unit: string): string {
  // Only words known to be units: "2 dozen" and "3 large" stay as they are.
  if (SAME_IN_PLURAL.has(unit) || lookupUnit(unit) !== unit) return unit
  return IRREGULAR[unit] ?? (/(?:ch|sh|x)$/.test(unit) ? `${unit}es` : `${unit}s`)
}

/** "1½ cups", "2 cans", "3", or "" when nothing is known. */
export function formatAmount(quantity: number | null, unit: string | null): string {
  if (quantity === null) return unit ?? ''
  const number = formatQuantity(quantity, { fractions: !DECIMAL_UNITS.has(unit ?? '') })
  if (!unit) return number
  return `${number} ${quantity > 1 ? pluralUnit(unit) : unit}`
}
