/** What the dialog that finishes a trip says about each unbought item. Pure functions. */
import { findLeftovers, splitByUniversal, type LeftoverAnswer, type LeftoverChoice } from '@/lib/trips/leftovers'
import { householdName } from '@/lib/trips/source-key'
import { canonicalizeUnit } from '@/lib/trips/units'
import { formatAmount, parseAmount } from './amounts'
import type { Trip } from './data/types'
import { itemSources } from './list/list-view'
import { foldMerged, shownAmounts } from './merged-items'
import { readMarks } from './review/review-view'

export const CHOICE_LABELS: Record<LeftoverChoice, string> = {
  LEAVE_OFF: 'Leave off',
  KEEP: 'Keep for next trip',
  UNIVERSAL: 'Add to universal list',
  BOUGHT: 'I bought it',
  STAPLE: 'Add to pantry staples',
  RECURRING: 'Add to recurring buys',
}

export interface LeftoverView {
  id: string
  name: string
  amount: string
  /** The recipes it is for, or where else it comes from. */
  from: string
  /** It is a pantry staple that "Check you have" asks about. */
  isCheckedFirst: boolean
  /** What happens to the parts of a row that was merged by hand, when it is kept. */
  keepNote: string
  /** The amount a choice saves, when that isn't all of the amount that shows. */
  amountNote: (choice: LeftoverChoice) => string
  choices: LeftoverChoice[]
  preset: LeftoverChoice
  answer: (choice: LeftoverChoice) => LeftoverAnswer
}

const join = (rows: { name: string }[]) => rows.map(({ name }) => name).join(', ')
const verb = (rows: unknown[], one: string, many: string) => (rows.length === 1 ? one : many)

/** The unbought items of an active trip, those under "Check you have" last. */
export function leftoverViews(trip: Trip): LeftoverView[] {
  const folded = new Map(foldMerged(trip.items ?? []).map(item => [item.id, item]))
  const markOf = readMarks(trip)
  return findLeftovers(trip.items ?? []).map(leftover => {
    const { item, isStockCheck, preset } = leftover
    const shown = folded.get(item.id) ?? item
    const { amount } = shownAmounts(shown)
    const { kept, dropped } = splitByUniversal(leftover)
    const isRecurring = markOf(householdName(item)).isRecurring
    return {
      id: item.id,
      name: item.name,
      amount,
      from: [...(isStockCheck ? ['Check you have'] : []), itemSources(shown).map(({ name }) => name).join(', ')]
        .filter(Boolean).join(' · '),
      // Also once it was answered with "Need it".
      isCheckedFirst: item.stockCheck !== 'NONE',
      keepNote: kept.length > 0 && dropped.length > 0
        ? `${join(kept)} ${verb(kept, 'stays', 'stay')} on the universal list. ${join(dropped)} ${verb(dropped, 'is', 'are')} left off.`
        : '',
      amountNote: choice => {
        // A recipe's item has no amount among the recurring buys.
        const isSaved = choice === 'UNIVERSAL' || (choice === 'RECURRING' && item.sourceKey === null)
        if (!isSaved || !hasParts(amount)) return ''
        const own = formatAmount(item.quantity, item.unit)
        return own ? `Saved as ${own}.` : 'Saved without an amount.'
      },
      choices: leftover.choices.filter(choice => choice !== 'RECURRING' || !isRecurring),
      preset,
      answer: choice => ({
        itemId: item.id, choice, name: item.name, quantity: item.quantity, unit: canonicalizeUnit(item.unit),
        shown: readShown(amount),
      }),
    }
  })
}

const hasParts = (amount: string) => amount.includes(' + ')

/** "1 bag (2 lb)" as an amount to save: one bag. "1 carton + 2 bottles" isn't one amount, so the item's own is saved. */
function readShown(amount: string): LeftoverAnswer['shown'] {
  if (hasParts(amount)) return undefined
  const parsed = parseAmount(amount.replace(/\s*\([^)]*\)/g, ''))
  return parsed && (parsed.unit?.length ?? 0) <= 50 ? parsed : undefined
}

/** What was chosen for an item, or what it begins with when it can't have that. */
export const choiceOrPreset = ({ choices, preset }: LeftoverView, wanted: LeftoverChoice | null): LeftoverChoice =>
  wanted !== null && choices.includes(wanted) ? wanted : preset

/** Whether an item goes along when that is chosen for all. No longer being asked about a staple is decided one by one. */
export const followsAll = ({ choices, isCheckedFirst }: LeftoverView, wanted: LeftoverChoice): boolean =>
  choices.includes(wanted) && !(isCheckedFirst && wanted === 'STAPLE')

/** The words for a choice of one item. */
export const choiceLabel = ({ isCheckedFirst }: LeftoverView, choice: LeftoverChoice): string =>
  isCheckedFirst && choice === 'STAPLE' ? 'Always have it, stop asking' : CHOICE_LABELS[choice]
