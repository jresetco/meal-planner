import { normalizeItemName } from '@/lib/ai/grocery-generator'

const ABBREVIATIONS: Record<string, string> = {
  veg: 'vegetables',
  veggie: 'vegetables',
  veggies: 'vegetables',
  bbq: 'barbecue',
  barbeque: 'barbecue',
  mac: 'macaroni',
  parm: 'parmesan',
  chx: 'chicken',
  choc: 'chocolate',
  spag: 'spaghetti',
  guac: 'guacamole',
  n: 'and',
  w: 'with',
}

// Words that carry no meaning when comparing two names.
const FILLER_WORDS = new Set(['a', 'an', 'and', 'the', 'of', 'with', 'recipe'])

// Two long words one edit apart ("chiken"/"chicken") count as nearly equal.
const TYPO_MIN_LENGTH = 5
const TYPO_WEIGHT = 0.9

/**
 * Canonical form of a recipe or meal name: lowercase, no accents or
 * punctuation, "&" as "and", abbreviations expanded, each word singular.
 */
export function normalizeName(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .map(word => normalizeItemName(Object.hasOwn(ABBREVIATIONS, word) ? ABBREVIATIONS[word] : word))
    .join(' ')
}

function tokenize(name: string): string[] {
  const words = normalizeName(name).split(' ').filter(Boolean)
  const meaningful = words.filter(w => !FILLER_WORDS.has(w))
  return meaningful.length > 0 ? meaningful : words
}

/** True when one insertion, deletion or substitution turns a into b. */
function isOneEditApart(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  if (long.length - short.length > 1) return false
  let i = 0
  while (i < short.length && short[i] === long[i]) i++
  return short.length === long.length
    ? short.slice(i + 1) === long.slice(i + 1)
    : short.slice(i) === long.slice(i + 1)
}

/** Pair up the words of two names: how many pair, and their summed weight. */
function pairWords(left: string[], right: string[]): { pairs: number; weight: number } {
  let pairs = 0
  let weight = 0
  const remaining = [...right]
  const unmatched = left.filter(token => {
    const at = remaining.indexOf(token)
    if (at === -1) return true
    remaining.splice(at, 1)
    pairs += 1
    weight += 1
    return false
  })
  for (const token of unmatched) {
    const at = remaining.findIndex(
      other => Math.min(token.length, other.length) >= TYPO_MIN_LENGTH && isOneEditApart(token, other)
    )
    if (at === -1) continue
    remaining.splice(at, 1)
    pairs += 1
    weight += TYPO_WEIGHT
  }
  return { pairs, weight }
}

/** Similarity of two names in [0, 1]: Dice coefficient over their words. */
export function nameSimilarity(a: string, b: string): number {
  const left = tokenize(a)
  const right = tokenize(b)
  if (left.length === 0 || right.length === 0) return 0
  return (2 * pairWords(left, right).weight) / (left.length + right.length)
}

/** True when `name` has every meaningful word of `short` ("fajitas" in "Chicken Fajitas"). */
export function containsName(name: string, short: string): boolean {
  const words = tokenize(short)
  return words.length > 0 && pairWords(words, tokenize(name)).pairs === words.length
}

/**
 * How well a name fits a search, or 0 when no word of the query is in it. Names
 * with every word, or with the query as typed so far ("chick"), come first.
 */
export function searchScore(name: string, query: string): number {
  const typed = normalizeName(query)
  if (!typed) return 0
  const isContained = containsName(name, query) || normalizeName(name).includes(typed)
  return nameSimilarity(name, query) + (isContained ? 1 : 0)
}
