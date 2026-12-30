import { FRACTION_CHARS } from '@/lib/trips/format-amount'
import { canonicalizeUnit } from '@/lib/trips/units'

export { formatAmount, formatQuantity } from '@/lib/trips/format-amount'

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
