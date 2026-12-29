import { canonicalizeUnit, lookupUnit } from '@/lib/trips/units'

const FRACTIONS: [number, string][] = [
  [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞'],
]
const FRACTION_CHARS = new Map(FRACTIONS.map(([value, char]) => [char, value]))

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

const AMOUNT = /^(?:(\d+)\s+)?(\d+)\/(\d+)(?![\d/.])\s*(.*)$|^(\d+(?:\.\d+)?|\.\d+)(?![\d/.,])\s*(.*)$/

/**
 * Read what a person typed in an amount field: "1½ cups", "1 1/2 cup", "2".
 * Blank is no amount; words alone ("a few") are kept as the unit. Null when it
 * has a number that can't be used, such as "0" or "2-3".
 */
export function parseAmount(text: string): { quantity: number | null; unit: string | null } | null {
  const plain = text
    .replace(/(\d)?\s*([⅛¼⅓⅜½⅝⅔¾⅞])/g, (_, digit: string | undefined, char: string) =>
      // Six decimals are exact enough to be shown as the same fraction again.
      digit ? `${digit}${(FRACTION_CHARS.get(char) ?? 0).toFixed(6).slice(1)} ` : `${(FRACTION_CHARS.get(char) ?? 0).toFixed(6)} `)
    .replace(/\s+/g, ' ')
    .trim()
  if (!plain) return { quantity: null, unit: null }
  if (!/^[\d.\-+]/.test(plain)) return { quantity: null, unit: plain }

  const match = AMOUNT.exec(plain)
  if (!match) return null
  const [, whole, top, bottom, afterFraction, decimal, afterDecimal] = match
  const quantity = decimal === undefined ? Number(whole ?? 0) + Number(top) / Number(bottom) : Number(decimal)
  const unit = (decimal === undefined ? afterFraction : afterDecimal).trim()
  if (!Number.isFinite(quantity) || quantity <= 0 || /^[-–—]/.test(unit)) return null
  return { quantity, unit: canonicalizeUnit(unit) }
}
