/**
 * Normalize an ingredient/recurring name for equality comparison: lowercase,
 * collapse whitespace, strip a trailing parenthetical (prep modifiers like
 * "(diced, whole)"), and singularize a trailing "s"/"es" so "eggs" === "egg"
 * and "tomatoes" === "tomato". Intentionally conservative — only the final
 * token is singularized, and only when it's long enough that dropping the "s"
 * can't produce a near-empty stem. In a file of its own so that the browser can
 * use it without loading the AI code. Trip lists compare foods with `listName`
 * in `food.ts`, which understands more.
 */
export function normalizeItemName(raw: string): string {
  let name = raw.toLowerCase().trim()
  // Drop trailing parenthetical prep modifiers, e.g. "lettuce (shredded)".
  name = name.replace(/\s*\([^)]*\)\s*$/, '').trim()
  name = name.replace(/\s+/g, ' ')
  if (!name) return name
  // Singularize only the last word. The goal is a stable canonical form for
  // equality (so "tomato" and "tomatoes" collapse), not grammatically perfect
  // English — but the common produce plurals are handled explicitly.
  const parts = name.split(' ')
  const last = parts[parts.length - 1]
  let singular = last
  if (/[^aeiou]oes$/.test(last)) {
    singular = last.slice(0, -2) // tomatoes -> tomato, potatoes -> potato
  } else if (last.length > 4 && /(ss|x|z|ch|sh)es$/.test(last)) {
    singular = last.slice(0, -2) // boxes -> box, dishes -> dish, glasses -> glass
  } else if (
    last.length > 3 &&
    last.endsWith('s') &&
    // Don't strip non-plural -s endings: -ss (glass), -us (hummus), -is (basis).
    !/(ss|us|is)$/.test(last)
  ) {
    singular = last.slice(0, -1) // eggs -> egg, carrots -> carrot
  }
  parts[parts.length - 1] = singular
  return parts.join(' ')
}
