/** Reading numbers and amounts at the start of a text. Safe to use in the browser. */
import { lookupUnit } from './units'

export const NUMBER = String.raw`(?:\d+[\s-]+\d+\/\d+|\d+\/\d+|\d{1,3}(?:,\d{3})+(?!\d)|\d*\.\d+|\d+)`
const LEADING_AMOUNT = new RegExp(String.raw`^(${NUMBER})(?:\s*(?:-|–|—|\bto\b|\bor\b)\s*(${NUMBER}))?(?![\d/])`, 'i')
const LEADING_UNIT = /^(fl\.?\s*oz|fluid\s+(?:ounces?|oz)|[a-z]+)\.?(?=[\s,/]|$)/i
const APPROXIMATELY = /^(?:[~≈]+\s*(?=\.?\d)|(?:about|approx(?:imately|\.)?|around|roughly|at least|up to)\s+(?=[~\d.]))+/i

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12,
}
const SIZE = 'extra[\\s-]large|large|medium|small|big|jumbo|whole|ripe'
const WORD_AMOUNT = new RegExp(`^(${Object.keys(NUMBER_WORDS).join('|')})\\s+(?:(?:${SIZE})\\s+)*([a-z]+)`, 'i')
const WORD_PACKAGES = new RegExp(String.raw`^(${Object.keys(NUMBER_WORDS).join('|')})\s+(?=\(?${NUMBER}[\s-]*(?:oz|ounces?|lbs?|pounds?|g|grams?)\b)`, 'i')

/**
 * Names that begin with a number which is no amount: "7 Up", "00 flour",
 * "5 spice powder", "2 percent milk", "80/20 ground beef", "3 bean salad mix".
 */
const NUMBER_NAMES = [
  /^7[\s-]?up\b/i,
  /^0{1,3}\s+(?:flour|pizza)/i,
  /^(?:5|five)[\s-]+spice\b/i,
  /^\d+(?:\.\d+)?\s*(?:%|percent\b)/i,
  /^\d{2}\/\d{1,2}\s+(?!(?:cups?|tsp|tbsp|oz|lbs?|g|ml)\b)[a-z]/i,
  /^\d+[\s-](?:grain|bean|cheese|seed|layer|ingredient|hour|minute|alarm|day|ply|pepper blend|berry)\b/i,
]

export const isNumberName = (text: string): boolean => NUMBER_NAMES.some(name => name.test(text.trim()))

/** Rewrite "1½" and "1⁄2" with plain digits and slashes. */
export function expandFractions(text: string): string {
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
export function takeAmount(text: string): { quantity: number | null; rest: string } {
  if (isNumberName(text)) return { quantity: null, rest: text }
  const plain = text.replace(APPROXIMATELY, '')
  const match = LEADING_AMOUNT.exec(plain)
  if (match) return { quantity: toNumber(match[2] ?? match[1]), rest: plain.slice(match[0].length).trim() }
  // "Two cloves garlic", but not "One pot seasoning".
  const word = WORD_AMOUNT.exec(plain)
  if (word && lookupUnit(word[2])) {
    return { quantity: NUMBER_WORDS[word[1].toLowerCase()], rest: plain.slice(word[1].length).trim() }
  }
  // "Two 6-ounce cans"
  const packages = WORD_PACKAGES.exec(plain)
  if (packages) return { quantity: NUMBER_WORDS[packages[1].toLowerCase()], rest: plain.slice(packages[0].length) }
  return { quantity: null, rest: text }
}

export function takeUnit(text: string): { unit: string | null; rest: string } {
  const match = LEADING_UNIT.exec(text)
  const unit = match && lookupUnit(match[1])
  const rest = match ? text.slice(match[0].length).replace(/^[\s,]+/, '') : ''
  // "2 cloves" with nothing after it: the word is the ingredient.
  return unit && rest ? { unit, rest } : { unit: null, rest: text }
}
