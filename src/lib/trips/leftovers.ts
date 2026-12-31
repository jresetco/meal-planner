/**
 * What is left to buy when a trip is finished, and what can become of it. Pure
 * functions, shared by the dialog and the server so that both mean the same rows.
 */
import { canonicalizeUnit } from './units'

export const LEFTOVER_CHOICES = ['LEAVE_OFF', 'UNIVERSAL', 'BOUGHT', 'STAPLE', 'RECURRING', 'KEEP'] as const
/** KEEP is for what is on the universal list already: it stays there for the next trip. */
export type LeftoverChoice = (typeof LEFTOVER_CHOICES)[number]

const CHOICES: LeftoverChoice[] = ['LEAVE_OFF', 'UNIVERSAL', 'BOUGHT', 'STAPLE', 'RECURRING']
const UNIVERSAL_CHOICES: LeftoverChoice[] = ['KEEP', 'BOUGHT']

/** What the rules need to know of a list row. */
export interface LeftoverRow {
  id: string
  name: string
  quantity: number | null
  unit: string | null
  origin: 'RECIPE' | 'RECURRING' | 'UNIVERSAL' | 'MANUAL'
  universalItemId: string | null
  mergedIntoId: string | null
  isChecked: boolean
  isHidden: boolean
  isStaple: boolean
  stockCheck: 'NONE' | 'PENDING' | 'HAVE' | 'NEED'
  needsMore: boolean
  noLongerNeeded: boolean
}

export interface Leftover<T extends LeftoverRow = LeftoverRow> {
  /** The row on the list. */
  item: T
  /** The rows merged into it by hand. */
  merged: T[]
  /** It waits for an answer under "Check you have". */
  isStockCheck: boolean
  choices: LeftoverChoice[]
  /** The choice to begin with. */
  preset: LeftoverChoice
}

/** What the user decided about one leftover, with the leftover as they saw it. */
export interface LeftoverAnswer {
  itemId: string
  choice: LeftoverChoice
  name: string
  quantity: number | null
  unit: string | null
  /** The amount as the list shows it, "1 bag" for 1½ cups of rice. Saved with a universal item. */
  shown?: { quantity: number | null; unit: string | null }
}

/** The row that stands on the list for a row that was merged by hand; the row itself when it wasn't. */
export function rootOf<T extends Pick<LeftoverRow, 'id' | 'mergedIntoId'>>(rows: T[], row: T): T {
  const seen = new Set<string>()
  let root = row
  while (root.mergedIntoId !== null && !seen.has(root.id)) {
    seen.add(root.id)
    const parent = rows.find(other => other.id === root.mergedIntoId)
    if (!parent) break
    root = parent
  }
  return root
}

/** The same rows that the list shows as not bought, those under "Check you have" last. */
export function findLeftovers<T extends LeftoverRow>(rows: T[]): Leftover<T>[] {
  const leftovers = rows.flatMap((item): Leftover<T>[] => {
    if (item.isHidden || item.isStaple || item.isChecked || rootOf(rows, item) !== item) return []
    const isStockCheck = item.stockCheck === 'PENDING' || (item.stockCheck === 'HAVE' && item.needsMore)
    if (!isStockCheck && (item.stockCheck === 'HAVE' || item.noLongerNeeded)) return []
    const merged = rows.filter(row => row !== item && rootOf(rows, row) === item)
    const isUniversal = [item, ...merged].some(row => row.universalItemId !== null)
    return [{
      item, merged, isStockCheck,
      choices: isUniversal ? UNIVERSAL_CHOICES : CHOICES,
      preset: isUniversal ? 'KEEP' : item.origin === 'MANUAL' && !isStockCheck ? 'UNIVERSAL' : 'LEAVE_OFF',
    }]
  })
  return [...leftovers.filter(leftover => !leftover.isStockCheck), ...leftovers.filter(leftover => leftover.isStockCheck)]
}

/** For a merged row of which only a part is on the universal list: what stays there, and what is dropped. */
export function splitByUniversal<T extends LeftoverRow>({ item, merged }: Leftover<T>): { kept: T[]; dropped: T[] } {
  const rows = [item, ...merged]
  return { kept: rows.filter(row => row.universalItemId !== null), dropped: rows.filter(row => row.universalItemId === null) }
}

/** The leftovers with their answers, or null when they aren't those the user saw. */
export function matchAnswers<T extends LeftoverRow>(
  leftovers: Leftover<T>[], answers: LeftoverAnswer[]
): { leftover: Leftover<T>; answer: LeftoverAnswer }[] | null {
  if (leftovers.length !== answers.length) return null
  const matched = leftovers.flatMap(leftover => {
    const { item, choices } = leftover
    const answer = answers.find(({ itemId }) => itemId === item.id)
    const isSame = answer && choices.includes(answer.choice) && answer.name === item.name &&
      answer.quantity === item.quantity && canonicalizeUnit(answer.unit) === canonicalizeUnit(item.unit)
    return isSame ? { leftover, answer } : []
  })
  return matched.length === leftovers.length ? matched : null
}
