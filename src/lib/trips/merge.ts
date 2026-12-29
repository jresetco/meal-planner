import { normalizeItemName, suggestSection, type RecurringItem } from '@/lib/ai/grocery-generator'
import type { StoreSection } from '@/types'
import { OTHER_STORE_SECTIONS } from './section-order'
import type { DerivedItem, DerivedOrigin, NormalizedIngredient } from './types'
import { roundUpCount, sumAmounts, unitFamily } from './units'

/** Shown among an item's meal names when a recurring buy contributes to it. */
export const RECURRING_LABEL = 'Recurring'

export interface Contribution {
  recipeName: string
  origin: DerivedOrigin
  /** Already scaled to the chosen servings. */
  ingredients: NormalizedIngredient[]
}

export interface MergeOptions {
  /** Normalized source name -> canonical name. */
  synonyms: Map<string, string>
  /** Normalized name -> the section the household moved it to. */
  sectionOverrides: Map<string, StoreSection>
}

/** Identity of an item across rebuilds: normalized name + unit family. */
export function buildSourceKey(name: string, unit: string | null): string {
  return `${normalizeItemName(name)}|${unitFamily(unit)}`
}

/** The trip's ticked recurring buys as one more source for the merge. */
export function recurringContribution(buys: RecurringItem[]): Contribution {
  return {
    recipeName: RECURRING_LABEL,
    origin: 'RECURRING',
    ingredients: buys.map(({ name, quantity, unit, section }) => ({ name, quantity, unit, section, optional: false })),
  }
}

interface GroupEntry {
  recipeName: string
  origin: DerivedOrigin
  ingredient: NormalizedIngredient
}

/**
 * Fold ingredients without any amount ("olive oil") into a group of the same
 * name that has a unit ("2 tbsp olive oil"), so they don't get their own row.
 */
function foldAmountless(groups: Map<string, GroupEntry[]>): void {
  for (const [key, group] of groups) {
    const { name } = group[0].ingredient
    if (key !== buildSourceKey(name, null) || group.some(g => g.ingredient.quantity !== null)) continue
    const normalized = normalizeItemName(name)
    const target = [...groups].find(
      ([other, entries]) => other !== key && normalizeItemName(entries[0].ingredient.name) === normalized
    )
    if (!target) continue
    target[1].push(...group)
    groups.delete(key)
  }
}

/**
 * Combine the trip's ingredients into one item per name and unit family.
 * Amounts in the same family are added; amounts that can't be converted
 * ("2 cups" and "1 bunch") stay separate items. An ingredient without an amount
 * joins an item of the same name, leaving its amount as it is. Counted totals
 * are rounded up to whole items.
 */
export function mergeContributions(contributions: Contribution[], opts: MergeOptions): DerivedItem[] {
  const groups = new Map<string, GroupEntry[]>()
  for (const { recipeName, origin, ingredients } of contributions) {
    for (const original of ingredients) {
      const synonym = opts.synonyms.get(normalizeItemName(original.name))
      const ingredient = synonym ? { ...original, name: synonym } : original
      // A recurring buy's section was chosen by the user, so it is kept.
      if (synonym && origin === 'RECIPE') {
        const section = suggestSection(synonym)
        if (section !== 'OTHER') ingredient.section = section
      }
      if (!normalizeItemName(ingredient.name)) continue

      const key = buildSourceKey(ingredient.name, ingredient.unit)
      const group = groups.get(key)
      if (group) group.push({ recipeName, origin, ingredient })
      else groups.set(key, [{ recipeName, origin, ingredient }])
    }
  }
  foldAmountless(groups)

  return Array.from(groups, ([sourceKey, group]) => {
    const ingredients = group.map(g => g.ingredient)
    const { name } = ingredients[0]
    return {
      origin: group.some(g => g.origin === 'RECIPE') ? 'RECIPE' : 'RECURRING',
      sourceKey,
      name,
      ...roundUpCount(sumAmounts(ingredients)),
      section:
        opts.sectionOverrides.get(normalizeItemName(name)) ??
        // Buying it at another store was the user's choice.
        group.find(g => g.origin === 'RECURRING' && OTHER_STORE_SECTIONS.includes(g.ingredient.section))?.ingredient.section ??
        ingredients.find(i => i.section !== 'OTHER')?.section ??
        'OTHER',
      mealNames: [...new Set(group.map(g => g.recipeName))],
      isOptional: ingredients.every(i => i.optional),
    }
  })
}
