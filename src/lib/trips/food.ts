/**
 * Which food is this? Reads an ingredient's name, however a recipe words it and
 * whoever read the recipe (the AI or the built-in parser), and gives every
 * wording of one food the same key: "garlic minced" and "3 garlic cloves" are
 * "garlic". Fixed rules and word lists only (`food-words.ts`), so the same name
 * always gives the same key. Two foods under one key are worse than one food
 * under two, so a word nobody listed keeps a name apart. Safe in the browser.
 */
import { expandFractions, isNumberName, takeAmount, takeUnit } from './amount-text'
import {
  ALSO_CANNED, BEANS, CHEESES, CITRUS, COOKED_YIELD, COUNTED_PARTS, FISH, FRESH_UNITS, FRESH_WORDS, KINDS, LEAFY_HERBS,
  NOTHING_TO_BUY, PARTS, PREPARATION, PRODUCTS, QUALITY, SAME_FOOD, WOODY_HERBS,
} from './food-words'
import { normalizeItemName } from './item-name'
import { hasStoreSize } from './store-sizes'

/** What is used of a food, where that changes how many of it are needed. */
export type FoodForm = 'juice' | 'zest' | 'cooked'

export interface Food {
  /** The same for every wording of one food. Lowercase; reading it again gives the same key. */
  key: string
  /** The key before a part stands for the whole: "lemon juice", where `key` is "lemon". Usually the same. */
  own: string
  /** The name without preparation, as written: "Cucumbers". */
  label: string
  /** Words about quality that `label` leaves out: "boneless skinless chicken thighs". */
  fullLabel: string
  form: FoodForm | null
  /** An amount found in the name: "Juice of 1 lime". */
  quantity: number | null
  /** The unit found in the name: "garlic cloves". */
  unit: string | null
}

// ───────────────────────── Words ─────────────────────────

const SINGULAR: Record<string, string> = {
  leaves: 'leaf', loaves: 'loaf', halves: 'half', knives: 'knife', calves: 'calf', cookies: 'cookie', brownies: 'brownie',
  smoothies: 'smoothie', pies: 'pie', veggies: 'veggie', molasses: 'molasses', brussels: 'brussels', swiss: 'swiss',
  chilies: 'chili', chillies: 'chilli', chiles: 'chile', radishes: 'radish', ranch: 'ranch', gas: 'gas', bass: 'bass', schnapps: 'schnapps',
  potatos: 'potato', tomatos: 'tomato', avacado: 'avocado', avacados: 'avocado', brocoli: 'broccoli', tumeric: 'turmeric',
  mozarella: 'mozzarella', parmesean: 'parmesan', worchestershire: 'worcestershire', jalepeno: 'jalapeno', jalapenos: 'jalapeno', cloves: 'clove', filet: 'fillet', filets: 'fillet',
}

export function singular(word: string): string {
  if (Object.hasOwn(SINGULAR, word)) return SINGULAR[word]
  if (word.length > 4 && /[^aeiou]ies$/.test(word)) return `${word.slice(0, -3)}y`
  return normalizeItemName(word)
}

const plain = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘`]/g, "'").toLowerCase()

interface Token {
  /** As written. */
  text: string
  word: string
  /** What joins it to the word before. */
  joiner: ' ' | '-'
  role: 'food' | 'quality' | 'preparation' | null
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  for (const match of text.matchAll(/([\s-]*)([^\s-]+)/g)) {
    const written = match[2].replace(/^[^\p{L}\p{N}%]+|[^\p{L}\p{N}%]+$/gu, '')
    const word = singular(plain(written).replace(/'s$|'/g, '').replace(/[^\p{L}\p{N}%.&]+/gu, ''))
    if (word) tokens.push({ text: written, word, joiner: match[1].includes('-') ? '-' : ' ', role: null })
  }
  return tokens
}

const phrases = (texts: readonly string[]) =>
  texts.map(text => text.split(' ')).sort((a, b) => b.length - a.length)

/** Phrases by their first word, longest first. */
const byFirstWord = (texts: readonly string[]) => {
  const map = new Map<string, string[][]>()
  for (const words of phrases(texts)) map.set(words[0], [...(map.get(words[0]) ?? []), words])
  return map
}
const PRODUCT_PHRASES = byFirstWord(PRODUCTS)
const QUALITY_PHRASES = byFirstWord(QUALITY)
const PREPARATION_PHRASES = byFirstWord([...PREPARATION].filter(entry => entry.includes(' ')))

function markPhrases(tokens: Token[], known: Map<string, string[][]>, role: Token['role']): void {
  tokens.forEach((token, at) => {
    const found = known.get(token.word)?.find(words =>
      words.every((word, i) => tokens[at + i]?.word === word && tokens[at + i].role === null))
    found?.forEach((_, i) => { tokens[at + i].role = role })
  })
}

const wordsOf = (tokens: Token[]) => tokens.map(token => token.word)
const written = (tokens: Token[]) =>
  tokens.map((token, i) => (i === 0 ? '' : token.joiner) + token.text).join('')

// ───────────────────────── Texts ─────────────────────────

/** From here on a line is about how or why, not what. */
const REMARK = new RegExp([
  String.raw`\s+(?:plus|and) (?:more|extra)\b`, String.raw`\s+such as\b`, String.raw`\s+(?:i|we) (?:used?|like|prefer|buy|love)\b`,
  String.raw`\s+see (?:note|recipe|below)`, String.raw`\s+for\b`, String.raw`\s+(?:or )?(?:to|as) (?:taste|serve|garnish|needed|desired|top)\b`,
  String.raw`\s+if (?:needed|desired|using|you)\b`, String.raw`\s+at room temp`, String.raw`\s+(?:cut|broken|torn|separated|divided) (?:in|into|on|against|crosswise|lengthwise)\b`,
  String.raw`\s+cooked according\b`, String.raw`\s+from\b`, String.raw`\s+without\b`, String.raw`\s+with (?:the|skin|liquid|stem|juice|tail|salt)`,
  String.raw`\s+made (?:from|with|in)\b`, String.raw`\s+(?:until|about|approx\w*|note)\b`, String.raw`\s+in (?:the|a|half|water|oil|syrup|juice|to)\b`, String.raw`\s+stems? removed\b`,
  String.raw`\s+(?:removed|dissolved|reserved|sliced against|brought to|depending)\b`, String.raw`\s+of (?:your )?choice\b`, String.raw`\s+your (?:favou?rite|choice)\b`,
  String.raw`\s+or (?:sub|more|less|use|to)\b`, String.raw`\s+(?:on|off) the\b`, String.raw`\s+(?:is|are|can be) `, String.raw`\.\s`,
].join('|'), 'i')

// Notes on what a food brings to the dish: "pickled onions SOUR".
const TASTE = /(?:\s+(?:SPICY|SOUR|CREAMY|CRISPY|CRUNCHY|COLOR|SALTY|SWEET|TANGY|SMOKY|CHEWY|FRESH|UMAMI|HEAT|PROTEIN))+\s*$/

function withoutRemarks(raw: string): string {
  const text = raw
    .replace(/\([^)]*\)?/g, ' ')
    .replace(/[*†®™“”"{}[\]]/g, ' ')
    .replace(/^\s*optional\b:?/i, ' ')
    .replace(/^\s*(?:feel free to|you can) (?:add|use)\s+/i, ' ')
    .replace(TASTE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  // " for salad" at the start of what is left would leave nothing.
  const at = REMARK.exec(` ${text}`)
  return at && at.index > 1 ? text.slice(0, at.index - 1).trim() : text
}

const SALT = '(?:(?:fine|coarse|kosher|sea|table|himalayan|flaky|pink)\\s+)*salt'
const PEPPER = '(?:(?:freshly|fresh|coarsely|finely|ground|cracked|black|white)\\s+)*pepper'
const SALT_AND_PEPPER = new RegExp(`^(?:each\\s+(?:of\\s+)?)?(${SALT})\\s*(?:and|&|\\/|,|\\+|n)\\s*(${PEPPER})s?\\b(?!\\s+(?:seasoning|blend|mix|chip))`, 'i')

const isKnownFood = (name: string): boolean => isWholeFood(readFood(name).key)

/**
 * The foods in a name that lists several: "salt and pepper", "cilantro and lime
 * wedges", "avocado, lettuce, red onion and lime". Only salt and pepper share an amount.
 */
export function splitFoods(name: string, hasAmount = false): string[] {
  const text = withoutRemarks(name)
  const match = SALT_AND_PEPPER.exec(text)
  if (match) return [match[1], match[2]]
  if (hasAmount) return [name]
  const parts = text.split(/\s*,\s*(?:and\s+|&\s*)?|\s+(?:and|&)\s+/i).filter(Boolean)
  if (parts.length < 2 || parts.some(part => part.split(' ').length > 4)) return [name]
  const known = parts.filter(isKnownFood).length
  const isList = parts.length === 2 ? known === 2 && !text.includes(',') && !isKnownFood(text) : known >= 2 && known >= parts.length * 0.6
  return isList ? parts : [name]
}

// A word that needs the noun of the other alternative: "chicken or vegetable broth".
const SHARED_NOUN =
  /\b(broth|stock|bouillon|tortilla|oil|milk|vinegar|flour|bread|noodle|breast|thigh|pepper|onion|potato|cheese|sugar|rice|bean|sauce|squash|wine|mustard|salt|cream|yogurt|butter|seed|seasoning|dressing|pasta|mushroom|cabbage|lettuce|tomato|berry|soda)(?:e?s)?$/i
// These say which kind it is. They need the noun too: "black or white sesame seeds".
const KIND_ONLY = new Set(['frozen', 'canned', 'dried', 'black', 'white', 'red', 'green', 'yellow', 'orange', 'brown', 'light', 'dark'])

// Foods of their own that are also the first word of a longer name: "chicken or vegetable broth".
const ALSO_A_KIND = new Set(['chicken', 'turkey', 'beef', 'corn', 'coconut', 'almond', 'peanut', 'avocado'])

/** The first of several alternatives: "tamari or soy sauce", "fresh/frozen corn". */
function firstAlternative(text: string): string {
  const parts = text.split(/\s+or\s+|\s+and\/or\s+|\s*\/\s*(?=[a-z])/i).map(part => part.trim()).filter(Boolean)
  if (parts.length < 2) return text
  const [first, ...others] = parts
  // "Water or broth": there is only the broth to buy.
  if (NOTHING_TO_BUY.has(first.toLowerCase())) return firstAlternative(others.join(' or '))

  const foodWords = (part: string) => mark(tokenize(part)).filter(token => token.role === 'food')
  const isKind = (token: Token | undefined) => token !== undefined && KIND_ONLY.has(token.word)
  const words = foodWords(first)
  const noun = SHARED_NOUN.exec(written(foodWords(others[0])))?.[0]
  if (words.every(isKind)) {
    const next = others.find(part => !foodWords(part).every(isKind))
    const tokens = next === undefined ? [] : tokenize(next)
    // "Black or white sesame seeds". In "brown or basmati rice" no such word can be left out; there the noun is enough.
    if (tokens.length > 0 && (words.length === 0 || !noun || isKind(tokens[0]))) {
      return `${first} ${written(tokens.slice(tokens.findIndex(token => !isKind(token))))}`
    }
  }
  const isOneWord = words.filter(token => token.word !== 'dried').length === 1
  const isFoodItself = !words.every(isKind) && hasStoreSize(words[0].word) && !ALSO_A_KIND.has(words[0].word)
  return noun && isOneWord && !isFoodItself && !SHARED_NOUN.test(written(words)) ? `${first} ${noun}` : first
}

const CITRUS_NAME = [...CITRUS].join('|')
const JUICE_OF = new RegExp(
  String.raw`^(?:(?:extra|fresh|freshly|squeezed|a|big|small|good)\s+)*(juice|zest|juice and zest|zest and juice|squeeze|splash|wedges?|slices?)\s+(?:(?:of|from)\s+)(.+)$`, 'i')
const PART_AFTER = new RegExp(
  String.raw`^(.*?\b(?:${CITRUS_NAME}))s?\s*,?\s+(juice|zest|peel|rind)(?:\s+(?:of|from)\b.*)?$`, 'i')
const JUICED = new RegExp(String.raw`^(.*?\b(?:${CITRUS_NAME})s?)\s*,?\s+(juiced|zested)(?:\s+and\s+(?:juiced|zested))?\b`, 'i')

function takeForm(text: string): { form: FoodForm | null; rest: string; isPart: boolean } {
  const of = JUICE_OF.exec(text)
  if (of && new RegExp(`\\b(?:${CITRUS_NAME})s?\\b`, 'i').test(of[2])) {
    const part = of[1].toLowerCase()
    const rest = of[2].replace(/\s+juice$/i, '')
    // "Juice of 1 lime" counts limes; "juice of lime" and "squeeze of lime juice" say nothing about how many.
    return { form: part === 'zest' ? 'zest' : /juice/.test(part) ? 'juice' : null, rest, isPart: false }
  }
  const after = PART_AFTER.exec(text)
  if (after) return { form: after[2].toLowerCase() === 'juice' ? 'juice' : 'zest', rest: after[1], isPart: true }
  const juiced = JUICED.exec(text)
  if (juiced) return { form: null, rest: juiced[1], isPart: false }
  return { form: null, rest: text, isPart: false }
}

// ───────────────────────── Keys ─────────────────────────

function mark(tokens: Token[]): Token[] {
  markPhrases(tokens, PRODUCT_PHRASES, 'food')
  markPhrases(tokens, QUALITY_PHRASES, 'quality')
  markPhrases(tokens, PREPARATION_PHRASES, 'preparation')
  for (const token of tokens) {
    if (token.role === null && token.word !== 'and' && token.word !== '&') {
      token.role = PREPARATION.has(token.word) || /^\d+%?$/.test(token.word) && token.word !== '2%' && token.word !== '1%' && token.word !== '00' && token.word !== '7' && token.word !== '5'
        ? 'preparation' : 'food'
    }
  }
  // "and" belongs to the name only between two words of it: "half and half".
  tokens.forEach((token, i) => {
    if (token.role !== null) return
    token.role = tokens[i - 1]?.role === 'food' && tokens[i + 1]?.role === 'food' ? 'food' : 'preparation'
    token.word = 'and'
  })
  return tokens
}

const ALIASES = new Map(Object.entries(SAME_FOOD))

function sameFood(key: string): string {
  return ALIASES.get(key) ?? ALIASES.get(key.replace(/ and /g, ' ')) ?? key
}

const BASES = new Set([...Object.keys(KINDS), ...LEAFY_HERBS, ...WOODY_HERBS, ...FISH, ...CITRUS, 'garlic', 'bacon', 'bread', 'celery', 'nori', 'corn'])
/** Foods where a part word ("floret", "wedge") adds nothing. */
const isWholeFood = (key: string): boolean =>
  BASES.has(key) || hasStoreSize(key) || BASES.has(baseOf(key)) || (key.startsWith('frozen ') && isWholeFood(key.slice(7)))

const NOT_A_PART = /^(?:cinnamon stick|celery root|bay leaf|curry leaf|lime leaf|kaffir lime leaf|grape leaf|tea leaf|bread stick|corn stick|chicken strip|lettuce wrap)$/

/** Take the part off a name: "lemon wedge", "broccoli crown", "head of garlic". */
function withoutParts(words: string[]): { words: string[]; part: string | null } {
  if (NOT_A_PART.test(words.join(' '))) return { words, part: null }
  let rest = words
  let part: string | null = null
  while (rest.length > 1 && PARTS.has(rest[rest.length - 1]) && !NOT_A_PART.test(rest.join(' '))) {
    part ??= rest[rest.length - 1]
    rest = rest.slice(0, -1)
  }
  while (rest.length > 1 && PARTS.has(rest[0]) && rest[0] !== 'half' && rest[0] !== 'root' && rest[0] !== 'stem') {
    part ??= rest[0]
    rest = rest.slice(1)
  }
  return part && isWholeFood(sameFood(rest.join(' '))) ? { words: rest, part } : { words, part: null }
}

function keyOf(words: string[], all: string[], unit: string | null): { key: string; part: string | null } {
  let name = words.join(' ')
  const taken = ALIASES.has(name) && !COUNTED_PARTS.has(words[0]) && !COUNTED_PARTS.has(words[words.length - 1])
    ? { words, part: null } : withoutParts(words)
  const { part } = taken
  name = sameFood(taken.words.join(' '))

  if (/ cheese$/.test(name) && CHEESES.has(name.slice(0, -7))) name = name.slice(0, -7)
  const cheese = /^(.+?) cheese (.+)$/.exec(name)
  if (cheese && CHEESES.has(cheese[2])) name = cheese[2]
  const fish = / fillet$/.test(name) ? name.slice(0, -7) : name
  if (FISH.has(fish)) name = fish

  if (/^dried /.test(name) && /(?:pasta|noodle|spaghetti|orzo|linguine|breadcrumb|bay leaf)$/.test(name)) name = name.slice(6)
  if (/^canned /.test(name) && BEANS.has(name.slice(7))) name = name.slice(7)
  if (unit === 'can' && ALSO_CANNED.has(name)) name = `canned ${name}`
  if (/^canned (?:crushed|stewed) tomato$/.test(name)) name = name.slice(7)
  // In a can, diced tomatoes are a product of their own.
  if (name === 'canned tomato' && all.includes('diced')) name = 'canned diced tomato'

  if (WOODY_HERBS.has(name)) {
    const isFresh = (unit !== null && FRESH_UNITS.has(unit)) || all.some(word => FRESH_WORDS.has(word))
    name = `${isFresh ? 'fresh' : 'dried'} ${name}`
  }
  // Spoonfuls are the ground spice, a handful is the herb.
  if (name === 'coriander') {
    if ((unit !== null && FRESH_UNITS.has(unit)) || all.some(word => FRESH_WORDS.has(word))) name = 'cilantro'
    else if (unit === 'tsp' || unit === 'tbsp') name = 'ground coriander'
  }
  return { key: sameFood(name), part }
}

const isOnlyRemarks = (text: string) => mark(tokenize(text)).every(token => token.role !== 'food')

/** The part of a name that says what it is: "chicken thighs, trimmed" or "boneless, skinless chicken thighs". */
function mainPart(text: string): string {
  // "Seasoned salt- any brand"
  const dash = /^(.*[a-z])-\s+\S/i.exec(text)
  if (dash && isWholeFood(sameFood(wordsOf(tokenize(dash[1])).join(' ')))) return mainPart(dash[1])
  const [first = '', ...others] = text.split(/[,;:]|\s[-–—]\s|\s[-–—](?=\s|$)/).map(part => part.trim()).filter(Boolean)
  let name = first
  while (others.length > 0 && isOnlyRemarks(name)) name = `${name} ${others.shift()}`
  return name
}

/** "Peas, frozen" */
export const FROZEN_AFTER = /^([^,]*[a-z]),\s*frozen$/i
const COLOR = '(?:red|green|yellow|orange|white|purple)'
const SEVERAL_COLORS = new RegExp(`^${COLOR}(?:(?:,|\\s|and|&)+${COLOR})+\\s+(?=[a-z])`, 'i')

const cache = new Map<string, Food>()

/**
 * Read a name. `unit` is the amount's unit where it is known: a can of tomatoes
 * is another food than two tomatoes, and sprigs of thyme are fresh.
 */
export function readFood(raw: string, unit: string | null = null): Food {
  const id = `${unit ?? ''}|${raw}`
  const known = cache.get(id)
  if (known) return known
  const food = read(raw, unit)
  if (cache.size < 5000) cache.set(id, food)
  return food
}

/** The unit a part stands for: "3 garlic cloves", "2 salmon fillets". */
function countedUnit(part: string | null): string | null {
  if (part === null || !(COUNTED_PARTS.has(part) || part === 'fillet')) return null
  return part === 'rib' || part === 'stick' ? 'stalk' : part === 'strip' ? 'slice' : part
}

/** Say "dried" or "canned" where only the amount told: "1 tsp thyme" is dried thyme. */
function withKind(name: string, key: string): string {
  if (key === `dried ${singular(name.toLowerCase())}`) return `dried ${name}`
  if (!key.startsWith('canned ') || /canned/i.test(name)) return name
  return `canned ${key.includes('diced') && !/diced/i.test(name) ? 'diced ' : ''}${name}`
}

function read(raw: string, givenUnit: string | null): Food {
  const fallback = normalizeItemName(raw)
  const nothing: Food = { key: fallback, own: fallback, label: raw.trim(), fullLabel: raw.trim(), form: null, quantity: null, unit: null }

  let text = expandFractions(withoutRemarks(raw)).replace(FROZEN_AFTER, 'frozen $1')
  let quantity: number | null = null
  let unit: string | null = null
  const takeLeadingAmount = () => {
    const amount = takeAmount(text)
    if (amount.quantity === null) return
    const measure = takeUnit(amount.rest.replace(/^(?:small|medium|large|heaping|scant)\s+/i, ''))
    if (!amount.rest) return
    quantity = amount.quantity
    unit = measure.unit
    text = measure.unit ? measure.rest : amount.rest
  }
  takeLeadingAmount()
  text = text.replace(/^(?:of|each)\s+/i, '')
  const isNumbered = isNumberName(text)

  const taken = takeForm(mainPart(text) || text)
  text = taken.rest
    .replace(/\b0\s*%\s+fat\b|\bfat[\s-]free\b|\bnon-fat\b/i, 'nonfat')
  // "Juice of 1 lime", "juice of half a lemon"
  if (taken.rest && !taken.isPart && taken.form !== null) {
    const half = /^(?:half|1\/2)\s+(?:of\s+)?(?:an?\s+)?/i.exec(text)
    if (half) {
      quantity = 0.5
      text = text.slice(half[0].length)
    } else if (/^an?\s+/i.test(text)) {
      quantity = 1
      text = text.replace(/^an?\s+/i, '')
    } else takeLeadingAmount()
  }

  // "Red, yellow and orange bell peppers": any of them.
  if (SEVERAL_COLORS.test(text)) text = text.replace(SEVERAL_COLORS, '').replace(/\s+mix\b.*$/i, '')

  // Said of peppers in the plural, it is the vegetable.
  const isPeppers = /^(?:[a-z]+ed |fresh |sweet )*peppers$/i.test(plain(text).trim())
  const named = (isNumbered ? text : firstAlternative(text)).replace(/^(.*\S)\s+frozen$/i, 'frozen $1')
  const tokens = mark(tokenize(named))
  const food = tokens.filter(token => token.role === 'food')
  if (food.length === 0) return nothing
  const all = tokenize(plain(raw)).map(token => token.word)
  const { key: found, part } = isPeppers ? { key: 'bell pepper', part: null } : keyOf(wordsOf(food), all, unit ?? givenUnit)

  let form = taken.form
  if (/\bcooked\b/i.test(raw) && !/\buncooked\b/i.test(raw) && COOKED_YIELD.some(([grain]) => grain.test(found))) form = 'cooked'
  // Of a counted fruit, juice and zest say nothing more; of a spoonful they do.
  const isCitrusPart = taken.isPart && CITRUS.has(baseOf(found))
  const own = isCitrusPart ? `${found} ${form}` : found

  const isSame = keyOf(wordsOf(food), all, unit ?? givenUnit).key === found
  const labelTokens = part === null ? food : tokens.filter(token => token.role === 'food' && token.word !== part)
  const label = withKind(written(labelTokens) || raw.trim(), found)
  const fullLabel = withKind(written(tokens.filter(token => token.role === 'quality' || labelTokens.includes(token))) || label, found)
  return {
    key: found, own, label: isSame ? label : found, fullLabel, form, quantity,
    unit: unit ?? countedUnit(part ?? (FISH.has(found) ? food[food.length - 1].word : null)),
  }
}

/** The key a name has on every list: `readFood(name).key`. */
export const foodKey = (name: string, unit: string | null = null): string => readFood(name, unit).key

/**
 * Follow the household's synonyms (normalized name -> name to use) from a name
 * to the food it goes by on a list. `label` is the name the household chose, or
 * null when no synonym applies. A synonym of a name to itself ("lemon juice")
 * makes it a food of its own.
 */
export function resolveFood(
  raw: string, synonyms: ReadonlyMap<string, string>, unit: string | null = null
): { key: string; label: string | null } {
  let name = raw
  let label: string | null = null
  const seen = new Set<string>()
  for (;;) {
    const { own, key } = readFood(name, label === null ? unit : null)
    const from = [normalizeItemName(name), own, key].find(candidate => synonyms.has(candidate))
    if (from === undefined || seen.has(from)) return { key, label }
    const to = synonyms.get(from) ?? from
    if (normalizeItemName(to) === from) return { key: from, label }
    seen.add(from)
    name = label = to
  }
}

/** The key an ingredient, staple or buy has on a trip's list. Everything is matched with it. */
export const listName = (raw: string, synonyms: ReadonlyMap<string, string>, unit: string | null = null): string =>
  resolveFood(raw, synonyms, unit).key

/** Whether a text only describes: "reduced sodium", "boneless". */
export const isDescription = (text: string): boolean => isOnlyRemarks(text)

export const isNothingToBuy = (key: string): boolean => NOTHING_TO_BUY.has(key)

// ───────────────────────── Kinds ─────────────────────────

const KIND_WORDS = new Map(Object.entries(KINDS).map(([food, { ask = [], apart = [] }]) =>
  [food, [...ask, ...apart].sort((a, b) => b.length - a.length)]))
const FOODS_WITH_KINDS = Object.keys(KINDS).sort((a, b) => b.length - a.length)

/** The food that a key names a kind of: "yellow onion" is an onion. The key itself when it is none. */
export function baseOf(key: string): string {
  for (const food of FOODS_WITH_KINDS) {
    if (!key.endsWith(` ${food}`)) continue
    const kind = key.slice(0, -food.length - 1)
    if (KIND_WORDS.get(food)?.includes(kind)) return food
  }
  return key
}

const TYPO_MIN_LENGTH = 6

/** One letter more, fewer or other. */
function isOneEditApart(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  if (long.length - short.length > 1 || a === b) return false
  let i = 0
  while (i < short.length && short[i] === long[i]) i++
  return short.length === long.length ? short.slice(i + 1) === long.slice(i + 1) : short.slice(i) === long.slice(i + 1)
}

/**
 * Whether two keys are probably, but not certainly, one food: a kind and the
 * plain name ("yellow onion", "onion"), frozen and not, or a spelling mistake.
 */
export function isMaybeSame(a: string, b: string): boolean {
  if (a === b) return false
  const isKindOf = (kind: string, food: string) =>
    baseOf(kind) === food && (KINDS[food]?.ask ?? []).includes(kind.slice(0, -food.length - 1))
  if (isKindOf(a, b) || isKindOf(b, a)) return true
  if (a === `frozen ${b}` || b === `frozen ${a}`) return true
  return !a.includes(' ') && !b.includes(' ') && Math.min(a.length, b.length) >= TYPO_MIN_LENGTH && isOneEditApart(a, b)
}
