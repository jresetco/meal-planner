import { isNumberName } from './amount-text'
import { readAmount } from './loose-items'
import { parseItems } from './resolve'

/** An ingredient as typed, sorted into name and amount. */
export interface TypedIngredient {
  name: string
  quantity: number | null
  unit: string | null
  optional: boolean
}

/** The name, followed by what the parser drops after it: "milk (1%)", "lettuce (shredded)". */
function withDetail(text: string, name: string): string {
  const end = text.lastIndexOf(name)
  const dropped = end < 0 ? null : /^\s*(?:[(,;]|[-–—]\s)(.*)$/.exec(text.slice(end + name.length))
  const detail = dropped?.[1].replace(/[()]/g, '').trim()
  return detail ? `${name} (${detail})` : name
}

/**
 * Read one ingredient a person typed or pasted, or null when it has none
 * ("Sauce:"). What follows the name stays with it in parentheses, which don't
 * get in the way of finding the same ingredient.
 */
export function readTypedIngredient(line: string): TypedIngredient | null {
  const text = line.trim()
  const [parsed] = parseItems([text])
  if (!parsed) return null
  if (isNumberName(text)) return { name: text, quantity: null, unit: null, optional: false }

  const { name, quantity, unit, optional } = parsed
  if (optional) return { name, quantity, unit, optional }
  // Also finds an amount after the name: "Limes (6)".
  const amount = readAmount(text)
  return amount.quantity === null
    ? { name: withDetail(text, name), quantity, unit, optional }
    : { ...amount, optional }
}
