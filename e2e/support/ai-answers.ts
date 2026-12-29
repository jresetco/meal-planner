/**
 * Fixed answers for the structured AI calls in src/lib/trips/. They follow the
 * prompts' rules with the app's own parsers, plus a few things only the AI does
 * (spelling, drafting a simple meal), so tests can tell which path was used.
 */
import { parseIngredientLine } from '@/lib/trips/ingredients'
import { findStore, parseOutline, type LineRole } from '@/lib/trips/parse-lines'

/** What the stub can tell apart. `unknown` calls are answered with an error. */
export type AiCall = 'classify' | 'normalize' | 'structure' | 'unknown'

interface JsonSchema {
  properties?: Record<string, JsonSchema>
  items?: JsonSchema
}

/** Tell the calls apart by the answer they ask for. */
export function identifyCall(schema: JsonSchema | undefined): AiCall {
  const fields = schema?.properties ?? {}
  if (fields.kind && fields.ingredients) return 'classify'
  if (fields.items?.items?.properties?.section) return 'normalize'
  if (fields.lines?.items?.properties?.parent) return 'structure'
  return 'unknown'
}

/** The lines a prompt lists as `1. "text"`, by number. `(blank line)` counts in the numbering. */
function numberedLines(prompt: string): { line: number; text: string }[] {
  return [...prompt.matchAll(/^(\d+)\. (".*")$/gm)].map(([, line, text]) => ({
    line: Number(line),
    text: JSON.parse(text) as string,
  }))
}

// ───────────────────────── Classify ─────────────────────────

interface MealIngredient {
  name: string
  quantity: number | null
  unit: string | null
  optional: boolean
}

const buy = (name: string, quantity: number | null = null, unit: string | null = null): MealIngredient =>
  ({ name, quantity, unit, optional: false })

/** Lines the stub knows as simple meals, in lowercase. Also: any line with a comma. */
export const KNOWN_SIMPLE_MEALS: Record<string, { name: string; ingredients: MealIngredient[] }> = {
  salads: { name: 'Salads', ingredients: [buy('salad mix', 1, 'bag'), buy('cherry tomatoes', 1, 'pint'), buy('salad dressing')] },
  'taco night': {
    name: 'Taco Night',
    ingredients: [buy('ground beef', 1, 'lb'), buy('taco shells', 8), buy('salsa', 1, 'jar'), { ...buy('avocado', 1), optional: true }],
  },
  'grilled cheese': { name: 'Grilled Cheese', ingredients: [buy('bread', 1, 'loaf'), buy('sliced cheese', 4, 'slice')] },
}

function classify(prompt: string) {
  const line = JSON.parse(/weekly meal list: (".*")$/m.exec(prompt)?.[1] ?? '""') as string
  const known = KNOWN_SIMPLE_MEALS[line.trim().toLowerCase()]
  if (known) return { kind: 'SIMPLE_MEAL', servings: 2, ...known }
  if (line.includes(',')) {
    const names = line.split(',').map(name => name.trim()).filter(Boolean)
    return { kind: 'SIMPLE_MEAL', name: line.trim(), servings: 2, ingredients: names.map(name => buy(name)) }
  }
  return { kind: 'UNRESOLVED', name: null, servings: null, ingredients: [] }
}

// ───────────────────────── Normalize ─────────────────────────

function normalize(prompt: string) {
  return {
    items: numberedLines(prompt).map(({ line, text }) => {
      const parsed = parseIngredientLine(text)
      return {
        line,
        name: (parsed?.name ?? text).toLowerCase(),
        quantity: parsed?.quantity ?? null,
        unit: parsed?.unit ?? null,
        optional: parsed?.optional ?? false,
        section: parsed?.section ?? 'OTHER',
      }
    }),
  }
}

// ───────────────────────── Structure ─────────────────────────

/** Misspellings the stub corrects, as the prompt asks. */
export const CORRECTIONS: Record<string, string> = {
  'Pickeld onions': 'Pickled onions',
  Humus: 'Hummus',
  'Frozen dumplins': 'Frozen dumplings',
}

const correct = (name: string) => CORRECTIONS[name] ?? name
const indentOf = (text: string) => /^\s*/.exec(text)![0].replace(/\t/g, '    ').length

/** What a line is on its own, read with the app's parser. */
function readTopLine(line: number, text: string): LineRole {
  // A child makes the parser see a group header such as "Misc Items" as one.
  const { meals, looseItems, storeItems } = parseOutline(`${text.trim()}\n\tchild`)
  const role = { line, parent: null, hint: null }
  if (meals.length > 0) {
    const [{ name, hint, items }] = meals
    return { ...role, kind: 'MEAL', name: correct(name), hint, items: items.slice(0, -1).map(correct) }
  }
  const group = storeItems[0]?.store ?? looseItems[0].group
  const items = [...looseItems, ...storeItems].map(item => item.name).slice(0, -1)
  return { ...role, kind: 'HEADER', name: group, items: items.map(correct) }
}

function readChildLine(line: number, text: string, parent: LineRole): LineRole {
  const [meal] = parseOutline(`Meal\n\t${text.trim()}`).meals
  const role = { line, parent: parent.line, items: [] }
  if (parent.kind === 'MEAL' && meal.hint) return { ...role, kind: 'HINT', name: '', hint: meal.hint }
  return { ...role, kind: 'ITEM', name: correct(meal.items[0] ?? text.trim()), hint: null }
}

function structure(prompt: string): { lines: LineRole[] } {
  const roles: LineRole[] = []
  let parent: { role: LineRole; indent: number; isBulleted: boolean } | undefined
  let last = 0
  for (const { line, text } of numberedLines(prompt)) {
    const indent = indentOf(text)
    const isAfterBlank = line > last + 1
    last = line
    const isBulleted = /^\s*[-*•]\s/.test(text)
    const isListedDirectlyBelow = parent && !isAfterBlank && indent === parent.indent && (
      (isBulleted && !parent.isBulleted) || (findStore(parent.role.name) && !findStore(text))
    )
    if (parent && (indent > parent.indent || isListedDirectlyBelow)) {
      roles.push(readChildLine(line, text, parent.role))
    } else {
      const role = readTopLine(line, text)
      parent = { role, indent, isBulleted }
      roles.push(role)
    }
  }
  return { lines: roles }
}

/** The answer to a call, which fits the schema the call sent. */
export function answer(call: Exclude<AiCall, 'unknown'>, prompt: string): object {
  if (call === 'classify') return classify(prompt)
  return call === 'normalize' ? normalize(prompt) : structure(prompt)
}
