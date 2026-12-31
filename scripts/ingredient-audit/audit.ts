/** What the ingredient rules make of a set of recipes, as if all of them were on one trip. */
import { deriveItems } from '../../src/lib/trips/compose'
import { baseOf, isDescription, isMaybeSame, isNothingToBuy, listName, readFood, splitFoods } from '../../src/lib/trips/food'
import { normalizeItemName } from '../../src/lib/trips/item-name'
import { formatAmount } from '../../src/lib/trips/format-amount'
import { isTitle, parseIngredientLine, withLines } from '../../src/lib/trips/ingredients'
import { sourceKeyName } from '../../src/lib/trips/source-key'
import { itemAmounts, storeSizeOf } from '../../src/lib/trips/store-amount'
import type { NormalizedIngredient, StapledItem } from '../../src/lib/trips/types'
import { cookAmount, lookupUnit } from '../../src/lib/trips/units'

export interface AuditRecipe {
  name: string
  ingredients: string
}

/** One line of a recipe and what came out of it. */
export interface AuditLine {
  recipe: string
  line: string
  /** The items it became part of, by key. Empty: left out. */
  keys: string[]
  /** What the parser read. */
  read: string
  store: string
  leftOut: string | null
  doubts: string[]
}

export interface AuditFood {
  key: string
  name: string
  section: string
  recipes: string
  store: string
  isConverted: boolean
  lines: { recipe: string; line: string }[]
  doubts: string[]
}

export interface Audit {
  recipeCount: number
  lines: AuditLine[]
  foods: AuditFood[]
  /** Similar names that stay two items; `asks`: the list asks the user about them. */
  pairs: { a: string; b: string; asks: boolean }[]
}

const NO_SYNONYMS = new Map<string, string>()

const amountText = ({ quantity, unit }: Pick<NormalizedIngredient, 'quantity' | 'unit'>): string => {
  const amount = cookAmount({ quantity, unit })
  return formatAmount(amount.quantity, amount.unit)
}

function doubtsOfLine(ing: NormalizedIngredient, keys: string[], line: string): string[] {
  const doubts: string[] = []
  for (const key of keys) {
    if (key.split(' ').length > 3 && !storeSizeOf(key)) doubts.push('Long name')
    if (/\d/.test(key.replace(/\b[12]%/, ''))) doubts.push('Number in the name')
    if (/[^a-z0-9 %&.]/.test(key)) doubts.push('Unusual sign in the name')
    if (key.split(' ').some(word => word.length > 2 && lookupUnit(word) !== null && !storeSizeOf(key))) doubts.push('Unit in the name')
  }
  const other = /\b(?:or|\/)\s+(?!(?:to|more|less|as|so)\b)(.+)/i.exec(line.replace(/\([^)]*\)/g, ' ').replace(/([a-z])\s*\/\s*(?=[a-z])/gi, '$1 or '))?.[1]
  if (other && !isDescription(other) && !keys.includes(readFood(other).key)) doubts.push('Alternatives: the first is used')
  if (ing.quantity === null && /^\s*[\d¼½¾⅓⅔⅛]/.test(line)) doubts.push('Amount not read')
  return [...new Set(doubts)]
}

function doubtsOfFood(item: StapledItem, store: string, recipes: string): string[] {
  const doubts: string[] = []
  const labels = new Set(item.sources.map(source => normalizeItemName(readFood(source.name, source.unit).label)))
  if (labels.size > 2) doubts.push('Merged from three or more names')
  if (item.section === 'OTHER') doubts.push('No store section')
  if (store.includes(' + ')) doubts.push('Amounts that can\'t be added')
  if (recipes && !storeSizeOf(sourceKeyName(item.sourceKey)) && /cup|tbsp|tsp/.test(recipes)) doubts.push('No store size known')
  return doubts
}

function similarPairs(keys: string[]): Audit['pairs'] {
  const pairs: Audit['pairs'] = []
  for (const [i, a] of keys.entries()) {
    for (const b of keys.slice(i + 1)) {
      const asks = isMaybeSame(a, b)
      const [aWords, bWords] = [a.split(' '), b.split(' ')]
      const isPart = aWords.every(word => bWords.includes(word)) || bWords.every(word => aWords.includes(word))
      if (asks || isPart || baseOf(a) === baseOf(b)) pairs.push({ a, b, asks })
    }
  }
  return pairs.sort((x, y) => Number(y.asks) - Number(x.asks) || x.a.localeCompare(y.a))
}

export async function auditRecipes(recipes: AuditRecipe[]): Promise<Audit> {
  const lines: AuditLine[] = []
  const contributions = recipes.map(({ name: recipe, ingredients }) => {
    const raw = ingredients.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    const read = raw.flatMap((line, i) => {
      const ing = isTitle(line, raw[i + 1]) ? null : parseIngredientLine(line)
      if (!ing) {
        lines.push({ recipe, line, keys: [], read: '', store: '', leftOut: 'Heading or empty', doubts: [] })
        return []
      }
      const all = splitFoods(ing.name, ing.quantity !== null).map(name => listName(name, NO_SYNONYMS, ing.unit))
      const keys = all.filter(key => key && !isNothingToBuy(key))
      const food = readFood(ing.name, ing.unit)
      const part = ing.quantity === null
        ? { quantity: food.quantity, unit: food.quantity === null ? ing.unit : food.unit }
        : { quantity: ing.quantity, unit: ing.unit ?? food.unit }
      const [withLine] = withLines([ing], [{ name: line }])
      lines.push({
        recipe, line, keys,
        read: [amountText(part), ing.name].filter(Boolean).join(' '),
        store: keys.map(key => itemAmounts(key, [{ ...part, name: ing.name, packageOz: withLine.packageOz }]).buy).join(', '),
        leftOut: keys.length === 0 ? 'Nothing to buy' : null,
        doubts: keys.length === 0 ? [] : doubtsOfLine(ing, keys, line),
      })
      return [ing]
    })
    return { recipeName: recipe, origin: 'RECIPE' as const, ingredients: withLines(read, raw.map(name => ({ name }))) }
  })

  const items = deriveItems(contributions, [], { synonyms: NO_SYNONYMS, sectionOverrides: new Map(), staples: [] })
  const foods = items.map((item): AuditFood => {
    const key = sourceKeyName(item.sourceKey)
    const { buy, recipes: total, isConverted } = itemAmounts(key, item.sources)
    return {
      key, name: item.name, section: item.section, recipes: total, store: buy, isConverted,
      lines: item.sources.map(source => ({ recipe: source.recipe, line: source.line ?? source.name })),
      doubts: doubtsOfFood(item, buy, total),
    }
  }).sort((a, b) => a.key.localeCompare(b.key))
  return { recipeCount: recipes.length, lines, foods, pairs: similarPairs(foods.map(food => food.key)) }
}

export function asText({ lines, foods, pairs }: Audit): string {
  return [
    ...foods.map(food => [
      `${food.key} | "${food.name}" | ${food.section} | ${food.recipes || '-'} => ${food.store || '-'}`,
      ...food.lines.map(({ line }) => `    ${line}`),
    ].join('\n')),
    '--- left out', ...lines.filter(line => line.leftOut).map(({ line, leftOut }) => `${leftOut}: ${line}`),
    '--- asks', ...pairs.filter(pair => pair.asks).map(({ a, b }) => `${a} / ${b}`),
  ].join('\n')
}
