/** Checks that a recipe the AI copied out is really in the text it was copied from. */
import type { ParsedRecipe } from './types'

const UNITS: Record<string, string> = {
  tablespoon: 'tbsp', tablespoons: 'tbsp', tbsps: 'tbsp', tbs: 'tbsp',
  teaspoon: 'tsp', teaspoons: 'tsp', tsps: 'tsp',
  ounce: 'oz', ounces: 'oz', gram: 'g', grams: 'g', pound: 'lb', pounds: 'lb', lbs: 'lb', cups: 'cup',
  minutes: 'min', minute: 'min', mins: 'min', hours: 'hr', hour: 'hr', hrs: 'hr',
  optionally: 'optional',
}

/** Words and amounts. "1½", "1 1/2" and ranges each count as one amount; "400g" as "400 g". */
function tokens(text: string): string[] {
  const clean = text
    .replace(/(\d)([¼-¾⅐-⅞])/g, '$1 $2')
    .normalize('NFKC')
    .replaceAll('⁄', '/')
    .toLowerCase()
  return (clean.match(/\d+\s*[-–]\s*\d+|\d+\s+\d+\/\d+|\d+(?:[./]\d+)*|\p{L}+/gu) ?? []).map((token) =>
    /^\d/.test(token) ? token.replace(/\s*[-–]\s*/, '-').replace(/\s+/, '+') : (UNITS[token] ?? token),
  )
}

const padded = (list: string[]) => ` ${list.join(' ')} `
const quote = (line: string) => `"${line.slice(0, 80)}"`

/** "TOPPINGS" as "Toppings:", or null if the line does not look like the name of a group. */
function groupName(line: string): string | null {
  const text = line.trim().replace(/[\s:]+$/, '')
  const isName = /^\p{L}[^\d.!?,]*$/u.test(text) && text.split(/\s+/).length <= 5 && !/ingredient|equipment|recipe|https?:/i.test(text)
  if (!isName) return null
  return `${text === text.toUpperCase() ? text[0] + text.slice(1).toLowerCase() : text}:`
}

/** Adds the names the creator put above parts of the ingredient list. */
function withGroups(ingredients: string[], source: string): string[] {
  const lines = source.split('\n').filter((line) => tokens(line).length)
  const words = lines.map((line) => new Set(tokens(line)))
  let next = 0
  const names = ingredients.map((ingredient) => {
    const own = tokens(ingredient)
    const at = words.findIndex((line, i) => i >= next && lines[i].length <= 120 && own.every((token) => line.has(token)))
    if (at < 0) return null
    const name = at > next || at === 0 || next === 0 ? groupName(lines[at - 1] ?? '') : null
    next = at + 1
    return name
  })
  // One name above the whole list is a title
  if (!names.slice(1).some(Boolean)) return ingredients
  return ingredients.flatMap((ingredient, i) => [names[i], ingredient].filter((line) => line !== null))
}

/**
 * Returns the recipe with a reason for every line that is not in the source, or null if most of
 * the ingredients are not there. Servings and times that are not in the source are blanked.
 */
export function checkAgainstSource(recipe: ParsedRecipe, source: string): { recipe: ParsedRecipe; doubts: string[] } | null {
  const all = tokens(source)
  const known = new Set(all)
  const everything = padded(all)
  // On a short line of its own, an ingredient may be reworded; in running text it must match exactly
  const shortLines = source
    .split(/\n|[•;]/)
    .filter((line) => line.length <= 120)
    .map((line) => new Set(tokens(line)))

  const copied = (line: string) => {
    const own = tokens(line)
    if (!own.length) return false
    return everything.includes(padded(own)) || shortLines.some((words) => own.every((token) => words.has(token)))
  }
  // "optionally hot sauce" must not become "hot sauce"
  const lostOptional = (line: string) => {
    const own = tokens(line)
    const from = shortLines.filter((words) => own.every((token) => words.has(token)))
    return from.length > 0 && from.every((words) => words.has('optional')) && !own.includes('optional')
  }
  const numbersKnown = (text: string) => tokens(text).every((token) => !/^\d/.test(token) || known.has(token))
  const stepKnown = (step: string) => {
    const words = tokens(step).filter((token) => /^\p{L}{4,}$/u.test(token))
    return numbersKnown(step) && words.filter((word) => known.has(word)).length >= words.length * 0.7
  }

  // Group names are read from the source below, never from the AI
  const ingredients = recipe.ingredients.filter((line) => !line.endsWith(':'))
  const badIngredients = ingredients.filter((line) => !copied(line) || lostOptional(line))
  if (ingredients.filter((line) => !copied(line)).length > ingredients.length / 2) return null
  const badSteps = recipe.directions.filter((step) => !stepKnown(step))
  const keep = (text: string) => (numbersKnown(text) ? text : '')

  return {
    recipe: {
      ...recipe,
      ingredients: withGroups(ingredients, source),
      servings: keep(recipe.servings),
      prepTime: keep(recipe.prepTime),
      cookTime: keep(recipe.cookTime),
      totalTime: keep(recipe.totalTime),
    },
    doubts: [
      ...badIngredients.map((line) => `This ingredient differs from what the creator wrote: ${quote(line)}`),
      ...badSteps.map((step) => `This step differs from what the creator wrote: ${quote(step)}`),
    ].slice(0, 8),
  }
}
