import type { StoreSection } from '@/types'

/** Bought at a different store, so they are always grouped last. */
export const OTHER_STORE_SECTIONS: StoreSection[] = ['ASIAN_STORE', 'COSTCO']

/**
 * The order in which to show store sections: the household's custom order,
 * then any section it doesn't mention in `all` (enum) order, then the
 * other-store sections.
 */
export function orderSections(custom: StoreSection[], all: StoreSection[]): StoreSection[] {
  const known = new Set(all)
  const ordered = [...new Set([...custom.filter(s => known.has(s)), ...all])]
  const isOtherStore = (section: StoreSection) => OTHER_STORE_SECTIONS.includes(section)
  return [...ordered.filter(s => !isOtherStore(s)), ...ordered.filter(isOtherStore)]
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

/** Order within one section: unchecked items A to Z, then checked items A to Z. */
export function compareItems(
  a: { name: string; isChecked: boolean },
  b: { name: string; isChecked: boolean }
): number {
  return Number(a.isChecked) - Number(b.isChecked) || collator.compare(a.name, b.name)
}

/** A list's items by section, in the given section order, then by `compareItems`. */
export function sortItems<T extends { name: string; isChecked: boolean; section: StoreSection }>(
  items: T[],
  sectionOrder: StoreSection[]
): T[] {
  return [...items].sort(
    (a, b) => sectionOrder.indexOf(a.section) - sectionOrder.indexOf(b.section) || compareItems(a, b)
  )
}
