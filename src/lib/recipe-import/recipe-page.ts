/** Reads a recipe out of a web page's structured data. */
import { FetchFailedError, safeFetchText } from './safe-fetch'
import type { PageRecipe, ParsedRecipe } from './types'

type Json = Record<string, unknown>

const MAX_DEPTH = 40
const MAX_LINES = 200
const MAX_CHARS = 50_000

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : [value]
}

// ---------------------------------------------------------------- text

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', deg: '°', times: '×',
  frac12: '½', frac13: '⅓', frac14: '¼', frac23: '⅔', frac34: '¾', frac18: '⅛',
  ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  eacute: 'é', egrave: 'è', ntilde: 'ñ', ccedil: 'ç', iuml: 'ï',
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,30});/gi, (match, entity: string) => {
    if (entity[0] !== '#') return ENTITIES[entity] ?? ENTITIES[entity.toLowerCase()] ?? match
    const hex = entity[1] === 'x' || entity[1] === 'X'
    const code = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
  })
}

/** Decodes entities and removes markup, one output line per block element. */
function toLines(value: string): string[] {
  const text = decodeEntities(value)
    .replace(/<\/?(?:br|p|li|div|ul|ol|h[1-6]|tr)\b[^<>]*>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
  return decodeEntities(text)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

function clean(value: unknown): string {
  if (typeof value === 'number') return String(value)
  return typeof value === 'string' ? toLines(value).join(' ') : ''
}

// ---------------------------------------------------------------- JSON-LD

/** Escapes raw control characters that would make JSON.parse fail. */
function repairJson(source: string): string {
  let out = ''
  let inString = false
  let escaped = false
  for (const char of source) {
    if (char < ' ') {
      out += inString && char === '\n' ? '\\n' : ' '
      escaped = false
      continue
    }
    if (escaped) escaped = false
    else if (char === '\\') escaped = inString
    else if (char === '"') inString = !inString
    out += char
  }
  return out
}

function parseJsonLd(block: string): unknown {
  // A CDATA wrapper has brackets of its own, so it goes first
  let inner = block.trim()
  const open = inner.indexOf('<![CDATA[')
  if (open >= 0 && open < 10) {
    inner = inner.slice(open + 9)
    const close = inner.lastIndexOf(']]>')
    if (close >= 0 && close > inner.length - 10) inner = inner.slice(0, close)
  }
  // Trimming to the outer brackets drops comment markers and stray semicolons
  const start = inner.search(/[[{]/)
  const end = Math.max(inner.lastIndexOf('}'), inner.lastIndexOf(']'))
  if (start < 0 || end < start) return null
  const source = inner.slice(start, end + 1)
  try {
    return JSON.parse(source)
  } catch {
    try {
      return JSON.parse(repairJson(source))
    } catch {
      return null
    }
  }
}

function jsonLdBlocks(html: string): string[] {
  const blocks: string[] = []
  const open = /<script\b/gi
  const close = /<\/script/gi
  while (open.exec(html)) {
    const tagEnd = html.indexOf('>', open.lastIndex)
    if (tagEnd < 0) break
    close.lastIndex = tagEnd + 1
    const closing = close.exec(html)
    if (!closing) break
    if (/application\/ld\+json/i.test(html.slice(open.lastIndex, tagEnd))) {
      blocks.push(html.slice(tagEnd + 1, closing.index))
    }
    open.lastIndex = close.lastIndex
  }
  return blocks
}

function findRecipes(node: unknown, out: Json[] = [], depth = 0): Json[] {
  if (depth > MAX_DEPTH) return out
  if (Array.isArray(node)) for (const item of node) findRecipes(item, out, depth + 1)
  else if (isObject(node)) {
    if (asArray(node['@type']).some((type) => typeof type === 'string' && /(^|[/:])Recipe$/.test(type))) out.push(node)
    for (const value of Object.values(node)) findRecipes(value, out, depth + 1)
  }
  return out
}

// ---------------------------------------------------------------- fields

/** Keeps a list to a size no real recipe exceeds. */
function capped(lines: string[]): string[] {
  let room = MAX_CHARS
  return lines.slice(0, MAX_LINES).filter((line) => (room -= line.length) >= 0)
}

function ingredientsOf(recipe: Json): string[] {
  const value = recipe.recipeIngredient ?? recipe.ingredients
  // Some sites put the whole list in one string, one ingredient per line
  if (typeof value === 'string') return toLines(value)
  return asArray(value).map(clean).filter(Boolean)
}

function directionsOf(value: unknown, depth = 0): string[] {
  if (depth > MAX_DEPTH) return []
  if (typeof value === 'string') return toLines(value)
  if (Array.isArray(value)) return value.flatMap((item) => directionsOf(item, depth + 1))
  if (!isObject(value)) return []
  if (value.itemListElement !== undefined) {
    const name = clean(value.name).replace(/:+$/, '')
    const steps = directionsOf(value.itemListElement, depth + 1)
    return name && steps.length ? [`${name}:`, ...steps] : steps
  }
  if (value.item !== undefined) return directionsOf(value.item, depth + 1)
  const text = clean(value.text) || clean(value.name)
  return text ? [text] : []
}

function servingsOf(value: unknown): string {
  const options = asArray(value).map(clean).filter(Boolean)
  // "4 servings" beats "4"
  const described = options.filter((option) => /[a-z]/i.test(option))
  return (described.length ? described : options).reduce((best, option) => (option.length > best.length ? option : best), '')
}

function durationOf(value: unknown): string {
  const text = clean(asArray(value)[0])
  const match =
    /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(text)
  if (!match) return text
  const [, , , weeks = 0, days = 0, hours = 0, minutes = 0, seconds = 0] = match
  const total = Math.round(
    (Number(weeks) * 7 + Number(days)) * 1440 + Number(hours) * 60 + Number(minutes) + Number(seconds) / 60,
  )
  const h = Math.floor(total / 60)
  const m = total % 60
  return [h ? `${h} hr` : '', m ? `${m} min` : ''].filter(Boolean).join(' ')
}

/** Prep plus cooking time, for pages that give no total. */
function totalOf(prep: string, cook: string): string {
  const minutes = [prep, cook].map((text) => /^(?:(\d+) hr)?\s*(?:(\d+) min)?$/.exec(text)).map((m) => (m && m[0] ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : 0))
  return minutes.every(Boolean) ? durationOf(`PT${minutes[0] + minutes[1]}M`) : ''
}

function imageOf(value: unknown, pageUrl: string): string | null {
  for (const item of asArray(value)) {
    const raw = isObject(item) ? asArray(item.url ?? item.contentUrl)[0] : item
    if (typeof raw !== 'string' || !raw.trim()) continue
    try {
      const url = new URL(decodeEntities(raw.trim()), pageUrl)
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href
    } catch {
      // try the next image
    }
  }
  return null
}

const NUTRIENTS = [
  ['calories', 'Calories', 'kcal'],
  ['proteinContent', 'Protein', 'g'],
  ['carbohydrateContent', 'Carbohydrates', 'g'],
  ['fatContent', 'Fat', 'g'],
  ['saturatedFatContent', 'Saturated fat', 'g'],
  ['fiberContent', 'Fiber', 'g'],
  ['sugarContent', 'Sugar', 'g'],
  ['sodiumContent', 'Sodium', 'mg'],
  ['cholesterolContent', 'Cholesterol', 'mg'],
] as const

function nutritionOf(value: unknown): string {
  const facts = asArray(value)[0]
  if (!isObject(facts)) return ''
  return NUTRIENTS.flatMap(([key, label, unit]) => {
    const amount = clean(facts[key])
    if (!amount) return []
    return [`${label}: ${/^[\d.,]+$/.test(amount) ? `${amount} ${unit}` : amount}`]
  }).join('\n')
}

// ---------------------------------------------------------------- microdata

interface Tag {
  name: string
  source: string
  end: number
}

function tagsOf(html: string): Tag[] {
  // The lookahead must stay: \b would let "<a-a-a-..." backtrack for hours
  return Array.from(html.matchAll(/<([a-z][a-z0-9-]*)(?=[\s/>])[^<>]*>/gi), (m) => ({
    name: m[1].toLowerCase(),
    source: m[0],
    end: m.index + m[0].length,
  }))
}

function attribute(tag: Tag, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag.source)
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined
}

/** Markup inside an element, looking at most `limit` characters ahead. */
function innerHtml(html: string, tag: Tag, limit: number): string {
  const window = html.slice(tag.end, tag.end + limit)
  let depth = 1
  for (const match of window.matchAll(new RegExp(`<(/?)${tag.name}(?=[\\s/>])`, 'gi'))) {
    depth += match[1] ? -1 : 1
    if (depth === 0) return window.slice(0, match.index)
  }
  // Unclosed element (e.g. <li> without </li>): stop at the next one
  return window.split(new RegExp(`</?(?:${tag.name}|ul|ol)\\b`, 'i'))[0]
}

function microdata(html: string, pageUrl: string): ParsedRecipe | null {
  const tags = tagsOf(html)
  const props = (names: string[]) =>
    tags
      .filter((tag) => attribute(tag, 'itemprop')?.split(/\s+/).some((prop) => names.includes(prop)))
      .slice(0, MAX_LINES)
  const value = (tag: Tag, limit: number) => toLines(attribute(tag, 'content') ?? innerHtml(html, tag, limit))

  const ingredients = props(['recipeIngredient', 'ingredients']).map((tag) => value(tag, 1000).join(' ')).filter(Boolean)
  if (!ingredients.length) return null

  const directions: string[] = []
  let readUpTo = 0
  for (const tag of props(['recipeInstructions'])) {
    if (tag.end <= readUpTo) continue // nested in an element already read
    const content = attribute(tag, 'content')
    const inner = content ?? innerHtml(html, tag, 20_000)
    if (content === undefined) readUpTo = tag.end + inner.length
    directions.push(...toLines(inner))
  }

  const recipeStart = tags.find((tag) => /schema\.org\/Recipe\b/i.test(attribute(tag, 'itemtype') ?? ''))?.end ?? 0
  const nameTag = props(['name']).find((tag) => tag.end > recipeStart) ?? tags.find((tag) => tag.name === 'h1')
  const image = props(['image'])[0]
  const first = (name: string) => {
    const tag = props([name])[0]
    return tag ? (attribute(tag, 'datetime') ?? value(tag, 1000).join(' ')) : ''
  }

  return {
    name: nameTag ? value(nameTag, 500).join(' ') : '',
    ingredients: capped(ingredients),
    directions: capped(directions),
    servings: first('recipeYield'),
    prepTime: durationOf(first('prepTime')),
    cookTime: durationOf(first('cookTime')),
    totalTime: durationOf(first('totalTime')),
    description: first('description'),
    nutrition: '',
    imageUrl: image ? imageOf(attribute(image, 'src') ?? attribute(image, 'content'), pageUrl) : null,
  }
}

// ---------------------------------------------------------------- ingredient groups

const MAX_ITEMS = 2000
const longWords = (text: string) => text.toLowerCase().match(/\p{L}{3,}/gu) ?? []

/** Whether a list item on the page is this ingredient. Units and notes are often written differently. */
function isSameIngredient(item: string, ingredient: string): boolean {
  const words = longWords(ingredient)
  const onPage = new Set(longWords(item))
  return item !== '' && words.filter((word) => onPage.has(word)).length >= words.length / 2
}

/**
 * Structured data has no ingredient groups, so "sesame oil" can be listed twice without a reason.
 * Finds the same list in the page itself and copies its headings over as "Dressing:" lines.
 */
function withGroups(ingredients: string[], html: string): string[] {
  const items: { text: string; heading: string; level: string }[] = []
  let heading = ''
  let level = ''
  for (const tag of tagsOf(html)) {
    if (/^h[2-6]$/.test(tag.name)) {
      heading = toLines(innerHtml(html, tag, 1000)).join(' ').replace(/[\s:]+$/, '')
      level = tag.name
    } else if (tag.name === 'li') {
      if (items.length === MAX_ITEMS) break
      items.push({ text: toLines(innerHtml(html, tag, 2000)).join(' '), heading, level })
      heading = ''
    }
  }

  for (let start = 0; start + ingredients.length <= items.length; start++) {
    const list = items.slice(start, start + ingredients.length)
    if (!ingredients.every((ingredient, i) => isSameIngredient(list[i].text, ingredient))) continue
    // The heading above the whole list may be anything, so it must look like the ones inside it
    const inside = list.slice(1).find((item) => item.heading)
    if (!inside) return ingredients
    return ingredients.flatMap((ingredient, i) => {
      const { heading: name, level: tag } = list[i]
      const isGroup = name && name.length <= 60 && tag === inside.level && !/^ingredients?\b(?!.*\bfor\b)/i.test(name)
      return isGroup ? [`${name[0].toUpperCase()}${name.slice(1)}:`, ingredient] : [ingredient]
    })
  }
  return ingredients
}

/** "...and nutmeg.Add garlic" gets its missing space. */
const spaced = (step: string) => step.replace(/(\p{Ll}{2}[.!?])(?=\p{Lu}\p{Ll})/gu, '$1 ')

// ---------------------------------------------------------------- public

export function parseRecipeFromHtml(html: string, pageUrl: string): ParsedRecipe | null {
  let best: Json | null = null
  let bestIngredients: string[] = []
  for (const recipe of jsonLdBlocks(html).flatMap((block) => findRecipes(parseJsonLd(block)))) {
    const ingredients = ingredientsOf(recipe)
    if (ingredients.length > bestIngredients.length) {
      best = recipe
      bestIngredients = ingredients
    }
  }
  if (!best) return microdata(html, pageUrl)
  const prepTime = durationOf(best.prepTime)
  const cookTime = durationOf(best.cookTime)

  return {
    name: clean(best.name) || clean(best.headline),
    ingredients: capped(withGroups(capped(bestIngredients), html)),
    directions: capped(directionsOf(best.recipeInstructions).map(spaced)),
    servings: servingsOf(best.recipeYield ?? best.yield),
    prepTime,
    cookTime,
    totalTime: durationOf(best.totalTime) || totalOf(prepTime, cookTime),
    description: clean(best.description),
    nutrition: nutritionOf(best.nutrition),
    imageUrl: imageOf(best.image, pageUrl),
  }
}

/** Fetches a page and reads its recipe. Null if the page has none; links are not followed. */
export async function fetchRecipePage(url: string): Promise<PageRecipe | null> {
  const page = await safeFetchText(url)
  if (page.status < 200 || page.status >= 300) throw new FetchFailedError(`The page returned HTTP ${page.status}`)
  const recipe = parseRecipeFromHtml(page.body, page.url)
  return recipe ? { recipe, url: page.url } : null
}
