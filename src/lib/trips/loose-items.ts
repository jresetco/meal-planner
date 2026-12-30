import { randomUUID } from 'node:crypto'
import { normalizeItemName, suggestSection } from '@/lib/ai/grocery-generator'
import type { StoreSection } from '@/types'
import { isNumberName } from './amount-text'
import { hasPackageSize, parseIngredientLine } from './ingredients'
import { KNOWN_STORES, type Outline } from './parse-lines'
import { lookupUnit } from './units'

/**
 * What a pasted item that belongs to no meal becomes when the trip is built: a
 * recurring buy (offered on every trip), a universal item (kept until bought
 * once), or an item on this trip's list only.
 */
export type Disposition = 'RECURRING' | 'UNIVERSAL' | 'TRIP_ONLY'

export interface LooseItem {
  id: string
  name: string
  /** The header it was listed under, or the store. */
  group: string
  section: StoreSection
  /**
   * The section comes from a store header or the user instead of a guess. It then
   * applies on this trip even where the household saved another one.
   */
  isSectionChosen?: boolean
  disposition: Disposition
  /** The household's recurring buy of the same name. */
  recurringItemId?: string
  /** How much to buy on this trip, when the pasted item said so. */
  quantity?: number
  unit?: string | null
}

export interface RecurringMatch {
  id: string
  name: string
  section: StoreSection
}

// ───────────────────────── Amounts ─────────────────────────

// An amount after the name: "Eggs (2 dozen)", "Limes (6)".
const AMOUNT_AFTER = /^(.+?)\s*\(\s*([\d.\u00BC-\u00BE\u2150-\u215E]\S*(?:\s+[a-z]+\.?)?)\s*\)$/i
const LEADING_DIGITS = /^[\d.,/\u00BC-\u00BE\u2044\u2150-\u215E–—-]+/

/** Whether a text starts with something that only looks like an amount: "2% milk", "7 Up", "00 flour", "80/20 ground beef". */
export function startsWithOtherNumber(text: string): boolean {
  if (isNumberName(text)) return true
  const [first] = text.split(/\s/)
  const [digits] = LEADING_DIGITS.exec(first) ?? ['']
  const [top, bottom] = digits.split('/').map(Number)
  if (bottom !== undefined && top > bottom) return true
  const rest = first.slice(digits.length)
  return digits !== '' && rest !== '' && lookupUnit(rest) === null
}

/**
 * Split a pasted item into its name and amount. It stays as typed when it has no
 * amount, or when reading one would lose a part of what the user wrote.
 */
export function readAmount(text: string): { name: string; quantity: number | null; unit: string | null } {
  const after = AMOUNT_AFTER.exec(text)
  if (after) {
    const [, name, amount] = after
    const parsed = startsWithOtherNumber(amount) ? null : parseIngredientLine(`${amount} ${name}`)
    // Another name means that not all of it was an amount: "Frozen pizza (12 inch)".
    if (parsed && parsed.quantity !== null && parsed.name === name) {
      return { name, quantity: parsed.quantity, unit: parsed.unit }
    }
  }

  const parsed = startsWithOtherNumber(text) || hasPackageSize(text) ? null : parseIngredientLine(text)
  if (!parsed || parsed.quantity === null) return { name: text, quantity: null, unit: null }
  // The parser drops "(1%)" and ", black". In parentheses it doesn't get in the way of finding the same name.
  const end = text.lastIndexOf(parsed.name)
  const dropped = end < 0 ? null : /^\s*(?:[(,;]|[-–—]\s)(.*)$/.exec(text.slice(end + parsed.name.length))
  const detail = dropped?.[1].replace(/[()]/g, '').trim()
  return { name: detail ? `${parsed.name} (${detail})` : parsed.name, quantity: parsed.quantity, unit: parsed.unit }
}

// ───────────────────────── Entries ─────────────────────────

const findRecurring = (name: string, recurring: RecurringMatch[]) =>
  recurring.find(buy => normalizeItemName(buy.name) === normalizeItemName(name))

/** The section to expect for a name: where the household put it, else a guess. */
const defaultSection = (name: string, buy: RecurringMatch | undefined, overrides: Map<string, StoreSection>) =>
  overrides.get(normalizeItemName(name)) ?? buy?.section ?? suggestSection(name)

/**
 * Entries for an outline's loose and store items, after `existing` ones. A name
 * is kept once, and being listed under a store decides its section.
 */
export function addLooseItems(
  existing: LooseItem[],
  { looseItems, storeItems }: Pick<Outline, 'looseItems' | 'storeItems'>,
  recurring: RecurringMatch[],
  /** Normalized name -> the section the household moved it to. */
  sectionOverrides: Map<string, StoreSection>
): LooseItem[] {
  const byName = new Map(existing.map(item => [normalizeItemName(item.name), item]))
  const pasted = [
    ...looseItems.map(({ name, group }) => ({ name, group, storeSection: undefined })),
    ...storeItems.map(({ name, store }) => ({
      name, group: store, storeSection: KNOWN_STORES.find(s => s.name === store)?.section,
    })),
  ]
  for (const { name: text, group, storeSection } of pasted) {
    const { name, quantity, unit } = readAmount(text)
    const amount = quantity === null ? {} : { quantity, unit }
    const key = normalizeItemName(name)
    if (!key) continue
    const known = byName.get(key)
    if (known) {
      byName.set(key, {
        ...known,
        ...(known.quantity === undefined && amount),
        ...(storeSection && { group, section: storeSection, isSectionChosen: true }),
      })
      continue
    }
    const buy = findRecurring(name, recurring)
    byName.set(key, {
      id: randomUUID(),
      name,
      group,
      section: storeSection ?? defaultSection(name, buy, sectionOverrides),
      ...(storeSection && { isSectionChosen: true }),
      disposition: 'RECURRING',
      ...(buy && { recurringItemId: buy.id }),
      ...amount,
    })
  }
  return [...byName.values()]
}

export interface LooseItemChange {
  id: string
  disposition?: Disposition
  name?: string
  section?: StoreSection
  /** Take the item off the trip. */
  remove?: true
}

/** Apply changes to a trip's loose items, or return a message when a new name can't be used. */
export function changeLooseItems(
  items: LooseItem[],
  changes: LooseItemChange[],
  recurring: RecurringMatch[],
  sectionOverrides: Map<string, StoreSection>
): LooseItem[] | string {
  let result = items
  for (const { id, disposition, name, section, remove } of changes) {
    if (remove) {
      result = result.filter(item => item.id !== id)
      continue
    }
    const newName = name?.trim()
    if (newName !== undefined) {
      const key = normalizeItemName(newName)
      if (!key) return 'Name is required'
      if (result.some(item => item.id !== id && normalizeItemName(item.name) === key)) {
        return `"${newName}" is already on the trip`
      }
    }
    result = result.map(item => {
      if (item.id !== id) return item
      const next: LooseItem = {
        ...item,
        disposition: disposition ?? item.disposition,
        section: section ?? item.section,
        isSectionChosen: section !== undefined || item.isSectionChosen,
      }
      if (newName === undefined) return next
      const buy = findRecurring(newName, recurring)
      return {
        ...next,
        name: newName,
        section: next.isSectionChosen ? next.section : defaultSection(newName, buy, sectionOverrides),
        recurringItemId: buy?.id,
      }
    })
  }
  return result
}

/**
 * The trip's ticked recurring buys, brought in line with its loose items: a buy
 * listed as RECURRING is ticked; one the trip gets another way is not, so that
 * it isn't listed twice.
 */
export function tickLooseItems(recurringItemIds: string[], items: LooseItem[]): string[] {
  const linked = items.filter(item => item.recurringItemId !== undefined)
  const ticked = linked.filter(item => item.disposition === 'RECURRING').map(item => item.recurringItemId!)
  const others = new Set(linked.map(item => item.recurringItemId))
  return [...new Set([...recurringItemIds.filter(id => !others.has(id)), ...ticked])]
}
