import { showError, showMessage, tripsApi } from './data'
import { describeSkipped, findLineProblem, sortNew, type NewIngredient } from './ingredient-lines'

/**
 * Add typed lines to a meal: the server reads names and amounts, the ones the
 * meal has already are left out and named, and `save` gets the rest at once, so
 * that a failure saves none. Resolves to whether any were added.
 */
export async function addNewIngredients(
  lines: string[],
  /** The meal's ingredients at the time of asking, or null when it is no longer shown. */
  existing: () => { name: string; included?: boolean }[] | null,
  /** Shows its own message when it fails. */
  save: (added: NewIngredient[]) => Promise<boolean>
): Promise<boolean> {
  const problem = findLineProblem(lines, existing()?.length ?? 0)
  if (problem) {
    showError(problem)
    return false
  }
  const read = await tripsApi.readIngredients(lines)
  if (!read.ok) {
    showError(read.message)
    return false
  }
  const known = existing()
  if (!known) return false
  const sorted = sortNew(read.data.flatMap((found, n) => (found ? { ...found, line: lines[n] } : [])), known)
  const skipped = describeSkipped(sorted)
  if (sorted.added.length === 0) {
    showError(skipped ?? 'No ingredient found.')
    return false
  }
  if (!(await save(sorted.added))) return false
  if (skipped) showMessage(skipped)
  return true
}
