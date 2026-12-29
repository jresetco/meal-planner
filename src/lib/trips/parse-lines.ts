import type { StoreSection } from '@/types'

/** Where the user says a recipe is: in Paprika, or somewhere on the web. */
export type SourceHint = 'PAPRIKA' | 'WEB'

export interface MealLine {
  /** The line as pasted (outer whitespace removed), for display. */
  sourceLine: string
  /** The meal's name without marker, source hint or inline items, for matching. */
  name: string
  hint: SourceHint | null
  /** Items listed under or after the name. */
  items: string[]
}

/** A pasted list, sorted into meals and things to buy that belong to no meal. */
export interface Outline {
  meals: MealLine[]
  looseItems: { name: string; group: string }[]
  /** `store` is the name of one of `KNOWN_STORES`. */
  storeItems: { name: string; store: string }[]
}

/** Stores recognized as headers. Each has its own store section. */
export const KNOWN_STORES: { name: string; section: StoreSection; aliases: string[] }[] = [
  { name: 'Costco', section: 'COSTCO', aliases: ['costco'] },
  { name: 'Asian Store', section: 'ASIAN_STORE', aliases: ['asian store', 'asian market'] },
]

/** Headers whose children are loose items rather than a meal's. */
const GROUP_HEADERS = new Set([
  'misc', 'misc items', 'miscellaneous', 'other', 'other items', 'items', 'extras', 'staples', 'groceries',
])

const headerKey = (name: string) => name.toLowerCase().replace(/[\s:.]+$/, '').replace(/\s+/g, ' ')

export const findStore = (name: string) => KNOWN_STORES.find(store => store.aliases.includes(headerKey(name)))

// ───────────────────────── Markers ─────────────────────────

// One leading marker: a bullet, a checkbox, or numbering such as "1.", "2)", "(3)".
// Numbering needs its punctuation and must not run into another digit, so
// "3 bean chili" and "1.5 lb roast" keep their numbers.
const BULLET = String.raw`[-*+•·◦▪‣●○–—☐☑☒✓✔]+|\[[ xX]?\]`
const LEADING_BULLET = new RegExp(`^(?:${BULLET})`)
const LEADING_MARKER = new RegExp(String.raw`^(?:${BULLET}|\(\d+\)|\d+[.)](?!\d))\s*`)

/** A line without its bullets, checkboxes and numbering. */
export function stripMarkers(line: string): string {
  let text = line.trim()
  // Markers can stack ("- [ ] 1. Tacos").
  while (LEADING_MARKER.test(text)) text = text.replace(LEADING_MARKER, '')
  return text.replace(/\s+/g, ' ').trim()
}

export const splitLines = (pasted: string): string[] => pasted.split(/\r\n|\r|\n/)

// ───────────────────────── Source hints ─────────────────────────

const WEB_WORDS = new Set(['youtube', 'web', 'website', 'online', 'link', 'url'])
const HINT_FILLER = new Set(['from', 'on', 'in', 'the', 'a', 'my', 'see', 'recipe', 'app', 'video'])

/** The source a text names when it says nothing else: "Paprika recipe", "from the web?". */
function readHint(text: string): SourceHint | null {
  const words = text.toLowerCase().replace(/[?!.:]+$/, '').trim().split(/\s+/)
  const sources = words.filter(word => !HINT_FILLER.has(word))
  if (sources.length === 0) return null
  if (sources.every(word => word === 'paprika')) return 'PAPRIKA'
  return sources.every(word => WEB_WORDS.has(word)) ? 'WEB' : null
}

/** Take the source hint out of a meal line: "Soba (Paprika?)", "Chili - Paprika". */
function takeHint(text: string): { text: string; hint: SourceHint | null } {
  let hint: SourceHint | null = null
  const rest = text
    .replace(/\s*\(([^()]*)\)/g, (whole, inner: string) => {
      const found = readHint(inner)
      hint ??= found
      return found ? '' : whole
    })
    .replace(/(?::|\s[-–—])\s+([^:]+)$/, (whole, suffix: string) => {
      const found = readHint(suffix)
      hint ??= found
      return found ? '' : whole
    })
    .trim()
  // "(link)" alone is not a meal with a hint.
  return rest ? { text: rest, hint } : { text, hint: null }
}

// ───────────────────────── Inline items ─────────────────────────

const isHeader = (name: string) => GROUP_HEADERS.has(headerKey(name)) || findStore(name) !== undefined

/**
 * Split "Meal: a, b" or "Meal - a, b". Without a comma the text is one name
 * ("Pad Thai - Weeknight"), except after a group or store ("Costco: milk").
 */
function splitInline(text: string): { name: string; items: string[] } {
  const match = /^(.+?)(?::|\s[-–—])\s+(.+)$/.exec(text)
  if (match && (match[2].includes(',') || isHeader(match[1]))) {
    const items = match[2]
      .split(/,(?![^(]*\))/) // not inside parentheses
      .map(item => item.trim().replace(/^and\s+/i, ''))
      .filter(Boolean)
    if (items.length > 0) return { name: match[1].trim(), items }
  }
  return { name: text.replace(/\s*:$/, ''), items: [] }
}

// ───────────────────────── Outline ─────────────────────────

const TAB_WIDTH = 4

function indentOf(line: string): number {
  const [space] = /^\s*/.exec(line) ?? ['']
  return [...space].reduce((width, ch) => width + (ch === '\t' ? TAB_WIDTH : 1), 0)
}

interface Entry {
  sourceLine: string
  text: string
  indent: number
  isBulleted: boolean
  inline: { name: string; items: string[] }
  children: string[]
  /** A store whose items follow at its own level, up to the next blank line. */
  isOpenStore: boolean
}

/**
 * Sort a pasted list into meals, loose items and store items. Lines indented
 * below another line, and bullets directly under a line without one, belong to
 * that line. Input with one name per line gives one meal per line.
 */
export function parseOutline(pasted: string): Outline {
  const entries: Entry[] = []
  let isAfterBlank = false
  for (const raw of splitLines(pasted)) {
    const text = stripMarkers(raw)
    if (!text) {
      isAfterBlank = true
      continue
    }
    const sourceLine = raw.trim()
    const indent = indentOf(raw)
    const isBulleted = LEADING_BULLET.test(sourceLine)
    const parent = entries.at(-1)
    if (isAfterBlank && parent) parent.isOpenStore = false
    const isChild = parent !== undefined && (
      indent > parent.indent ||
      (isBulleted && !parent.isBulleted && !isAfterBlank && indent === parent.indent)
    )
    isAfterBlank = false

    if (parent && isChild) {
      // Indented items first: the store's list ends where the indentation does.
      if (parent.children.length === 0) parent.isOpenStore = false
      parent.children.push(text)
    } else if (parent?.isOpenStore && !findStore(text)) {
      parent.children.push(text)
    } else {
      const inline = splitInline(takeHint(text).text)
      entries.push({
        sourceLine, text, indent, isBulleted, inline, children: [],
        isOpenStore: inline.items.length === 0 && findStore(inline.name) !== undefined,
      })
    }
  }

  const outline: Outline = { meals: [], looseItems: [], storeItems: [] }
  for (const { sourceLine, text, inline, children } of entries) {
    const { name } = inline
    const items = [...inline.items, ...children]
    const store = findStore(name)
    if (store) {
      outline.storeItems.push(...items.map(item => ({ name: item, store: store.name })))
    } else if (items.length > 0 && GROUP_HEADERS.has(headerKey(name))) {
      outline.looseItems.push(...items.map(item => ({ name: item, group: name })))
    } else {
      const childHints = children.map(readHint)
      outline.meals.push({
        sourceLine,
        name,
        hint: takeHint(text).hint ?? childHints.find(hint => hint !== null) ?? null,
        items: [...inline.items, ...children.filter((_, i) => childHints[i] === null)],
      })
    }
  }
  return outline
}

// ───────────────────────── AI structuring ─────────────────────────

/** What one pasted line is. `line` and `parent` are 1-based line numbers. */
export interface LineRole {
  line: number
  /**
   * MEAL, an ITEM or source HINT belonging to the MEAL in `parent`, or a HEADER
   * (a store or a group of loose items) whose ITEMs name it as `parent`.
   */
  kind: 'MEAL' | 'HEADER' | 'ITEM' | 'HINT'
  parent: number | null
  /** The meal, header or item without marker or hint; spelling may be corrected. */
  name: string
  hint: SourceHint | null
  /** Items written on the same line as the meal or header. */
  items: string[]
}

/** Says what each line is. Gets every line, blank ones included; must cover each line with content once. */
export type AiStructure = (lines: string[]) => Promise<LineRole[]>

/** Build the outline from line roles. Throws unless they account for every line exactly once. */
export function outlineFromRoles(lines: string[], roles: LineRole[]): Outline {
  const expected = lines.flatMap((line, i) => (stripMarkers(line) ? [i + 1] : []))
  const byLine = new Map(roles.map(role => [role.line, role]))
  if (roles.length !== expected.length || !expected.every(line => byLine.has(line))) {
    throw new Error('AI structuring did not account for every line')
  }
  const outline: Outline = { meals: [], looseItems: [], storeItems: [] }
  const meals = new Map<number, MealLine>()
  const cleanItems = (items: string[]) => items.map(item => item.trim()).filter(Boolean)
  const addToHeader = (header: string, items: string[]) => {
    const store = findStore(header)
    for (const name of items) {
      if (store) outline.storeItems.push({ name, store: store.name })
      else outline.looseItems.push({ name, group: header.trim() })
    }
  }

  const ordered = expected.map(line => byLine.get(line)!)
  for (const { line, kind, name, hint, items } of ordered) {
    if (kind !== 'HINT' && !name.trim()) throw new Error(`AI structuring returned no name for line ${line}`)
    if (kind === 'MEAL') {
      const meal: MealLine = { sourceLine: lines[line - 1].trim(), name: name.trim(), hint, items: cleanItems(items) }
      meals.set(line, meal)
      outline.meals.push(meal)
    } else if (kind === 'HEADER') {
      addToHeader(name, cleanItems(items))
    }
  }
  for (const { line, kind, parent, name, hint } of ordered) {
    if (kind !== 'ITEM' && kind !== 'HINT') continue
    const meal = parent === null ? undefined : meals.get(parent)
    const header = parent === null ? undefined : byLine.get(parent)
    if (meal && kind === 'HINT' && hint) meal.hint ??= hint
    else if (meal && kind === 'ITEM') meal.items.push(name.trim())
    else if (header?.kind === 'HEADER' && kind === 'ITEM') addToHeader(header.name, [name.trim()])
    else throw new Error(`AI structuring returned no usable parent for line ${line}`)
  }
  return outline
}

/** Read a pasted list, with the AI when there is one and its answer is complete, else with the parser. */
export async function readOutline(pasted: string, aiStructure?: AiStructure): Promise<Outline> {
  const lines = splitLines(pasted)
  if (aiStructure && lines.some(line => stripMarkers(line))) {
    try {
      return outlineFromRoles(lines, await aiStructure(lines))
    } catch (error) {
      console.error('AI structuring failed, using the parser:', error)
    }
  }
  return parseOutline(pasted)
}
