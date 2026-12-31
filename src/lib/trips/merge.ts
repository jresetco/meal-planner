import { suggestSection, type RecurringItem } from '@/lib/ai/grocery-generator'
import type { StoreSection } from '@/types'
import { isNothingToBuy, readFood, resolveFood, splitFoods } from './food'
import { OTHER_STORE_SECTIONS } from './section-order'
import { foodSourceKey } from './source-key'
import type { DerivedItem, DerivedOrigin, ItemSource, NormalizedIngredient } from './types'
import { roundUpCount, sumAmounts, unitFamily, type Amount } from './units'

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
  /** The food's key (`listName`) -> the section the household moved it to. */
  sectionOverrides: Map<string, StoreSection>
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
  origin: DerivedOrigin
  source: ItemSource
  section: StoreSection
  optional: boolean
  /** The household's own name for it. */
  chosenName: string | null
}

/** The most frequent of some names, the first of them when several are; compared without case. */
function mostCommon(names: string[]): string {
  const count = (name: string) => names.filter(other => other.toLowerCase() === name.toLowerCase()).length
  return names.reduce((best, name) => (count(name) > count(best) ? name : best))
}

/** What to call a food: the household's name, else the recipes' without the preparation. */
function nameOf(key: string, group: GroupEntry[]): string {
  const chosen = group.find(entry => entry.chosenName !== null)?.chosenName
  if (chosen) return chosen
  const foods = group.map(({ source }) => readFood(source.name, source.unit))
  // "boneless skinless" stays when every recipe wants it that way.
  const full = foods.map(food => food.fullLabel)
  if (full.every(name => name.toLowerCase() === full[0].toLowerCase())) return full[0]
  // "lemon", from "lemon juice" and "lemons", names the thing to buy.
  const whole = foods.filter(food => food.own === key)
  return mostCommon((whole.length > 0 ? whole : foods).map(food => food.label))
}

/** One amount for the whole group: the total in the kind of unit most of it is in. All amounts are in `sources`. */
function mainAmount(amounts: Amount[]): Amount {
  const known = amounts.filter(amount => amount.quantity !== null)
  if (known.length === 0) return sumAmounts(amounts)
  const families = new Map<string, Amount[]>()
  for (const amount of known) {
    const family = unitFamily(amount.unit)
    families.set(family, [...(families.get(family) ?? []), amount])
  }
  const most = [...families.values()].reduce((best, group) => (group.length > best.length ? group : best))
  return roundUpCount(sumAmounts(most))
}

/**
 * Combine the trip's ingredients into one item per food, however each recipe
 * words it. Amounts of one kind are added; `sources` keeps every amount, so
 * that the list can show them all and work out what to buy. Counted totals are
 * rounded up to whole items.
 */
export function mergeContributions(contributions: Contribution[], opts: MergeOptions): DerivedItem[] {
  const groups = new Map<string, GroupEntry[]>()
  for (const { recipeName, origin, ingredients } of contributions) {
    for (const { name: fullName, quantity, unit, section, optional, line, packageOz } of ingredients) {
      const names = splitFoods(fullName, quantity !== null)
      for (const name of names) {
        const { key, label } = resolveFood(name, opts.synonyms, unit)
        if (!key || (origin === 'RECIPE' && isNothingToBuy(key))) continue
        // "Juice of 1 lime" and "garlic cloves" have some of the amount in the name.
        const food = readFood(name, unit)
        const amount = quantity === null
          ? { quantity: food.quantity, unit: food.quantity === null ? unit : food.unit }
          : { quantity, unit: unit ?? food.unit }
        const renamedSection = label === null || origin === 'RECURRING' ? 'OTHER' : suggestSection(label)
        const entry: GroupEntry = {
          origin,
          source: { recipe: recipeName, name, ...amount, ...(line && { line }), ...(packageOz && { packageOz }) },
          // A recurring buy's section was chosen by the user, so it is kept.
          section: renamedSection !== 'OTHER' ? renamedSection : names.length > 1 ? suggestSection(readFood(name).label) : section,
          optional,
          chosenName: label,
        }
        const group = groups.get(key)
        if (group) group.push(entry)
        else groups.set(key, [entry])
      }
    }
  }

  return Array.from(groups, ([key, group]): DerivedItem => ({
    origin: group.some(entry => entry.origin === 'RECIPE') ? 'RECIPE' : 'RECURRING',
    sourceKey: foodSourceKey(key),
    name: nameOf(key, group),
    ...mainAmount(group.map(entry => entry.source)),
    section:
      opts.sectionOverrides.get(key) ??
      // Buying it at another store was the user's choice.
      group.find(entry => entry.origin === 'RECURRING' && OTHER_STORE_SECTIONS.includes(entry.section))?.section ??
      group.find(entry => entry.section !== 'OTHER')?.section ??
      'OTHER',
    mealNames: [...new Set(group.map(entry => entry.source.recipe))],
    isOptional: group.every(entry => entry.optional),
    sources: group.map(entry => entry.source),
  }))
}
