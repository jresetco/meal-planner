/**
 * What to pick up in the store for the amounts recipes ask for, from the sizes in
 * `store-sizes.ts`. Computed whenever it is shown, never stored, so a corrected
 * size counts at once. Safe to use in the browser.
 */
import { baseOf, readFood, type FoodForm } from './food'
import { COOKED_YIELD } from './food-words'
import { formatAmount, formatQuantity } from './format-amount'
import { STORE_SIZES, type StoreSize } from './store-sizes'
import { convertQuantity, cookAmount, isMore, sumAmounts, unitFamily, type Amount } from './units'

/** One amount an item is made of. */
export interface AmountPart extends Amount {
  /** The ingredient's name as the recipe or the user has it: "lime juice" says more than "lime". */
  name: string
  /** Ounces in one package, when the recipe says so: "1 (28 oz) can". */
  packageOz?: number
  /** Where it comes from. */
  recipe?: string
}

export interface StoreAmount {
  quantity: number
  unit: string | null
  size: string | null
  /** "2 medium", "1 bunch", "2 cans (15 oz)" */
  text: string
}

export function storeSizeOf(key: string): StoreSize | null {
  const own = Object.hasOwn(STORE_SIZES, key) ? STORE_SIZES[key] : undefined
  const base = baseOf(key)
  return own ?? (Object.hasOwn(STORE_SIZES, base) ? STORE_SIZES[base] : null)
}

/** Packages that stand for each other: "1 package mushrooms" is one box of them. */
const PACKAGES = new Set(['bag', 'bottle', 'box', 'can', 'carton', 'container', 'jar', 'package', 'packet', 'pint', 'tub'])

const SIZES = new Set(['small', 'medium', 'large'])

/** Loose measures, in cups. */
const LOOSE_CUPS: Record<string, number> = {
  pinch: 1 / 768, spray: 1 / 192, dash: 1 / 384, sprinkle: 1 / 48, drizzle: 1 / 16, splash: 1 / 16, squeeze: 1 / 32, handful: 1 / 2,
}

const cooked = (key: string) => COOKED_YIELD.find(([grain]) => grain.test(key))?.[1] ?? 1

/** How many of the store's unit a part needs. Null when the size doesn't tell. */
function unitsFor(key: string, size: StoreSize, part: AmountPart, form: FoodForm | null): number | null {
  const { quantity } = part
  // Typed as the list says it: "2 medium".
  const unit = part.unit !== null && SIZES.has(part.unit) ? null : part.unit
  if (quantity === null) return null
  const isPackage = size.unit !== null && PACKAGES.has(size.unit)
  if (unit === null) {
    if (size.unit === null) return quantity
    if (size.holds?.piece) return quantity / size.holds.piece
    // "1 cilantro" is a bunch; "2 chicken thighs" without a known weight says nothing.
    return size.unit === 'lb' ? null : quantity
  }
  if (unit === size.unit || (isPackage && PACKAGES.has(unit) && !size.holds?.[unit])) {
    return part.packageOz && size.oz ? (quantity * part.packageOz) / size.oz : quantity
  }
  if (size.holds?.[unit]) return quantity / size.holds[unit]
  // Herbs come in bunches or in small packages.
  if (size.unit === 'bunch' && (unit === 'package' || unit === 'container')) return quantity

  const loose = form === null || form === 'cooked' ? LOOSE_CUPS[unit] : undefined
  const cups = loose === undefined ? convertQuantity(quantity, unit, 'cup') : loose * quantity
  if (cups !== null) {
    if (form === 'juice' && size.juice) return (cups * 16) / size.juice
    if (form === 'zest' && size.zest) return (cups * 48) / size.zest
    return size.cups ? cups / size.cups / (form === 'cooked' ? cooked(key) : 1) : null
  }
  if (unit === 'squeeze' && size.juice) return quantity / 4
  const oz = convertQuantity(quantity, unit, 'oz')
  if (oz !== null) return size.oz ? oz / size.oz / (form === 'cooked' ? cooked(key) : 1) : null
  if (part.packageOz && size.oz) return (quantity * part.packageOz) / size.oz
  return null
}

/** The size in the recipe when all its packages have it, so "1 (28 oz) can" isn't two smaller ones. */
function withPackageSize(size: StoreSize, parts: AmountPart[]): StoreSize {
  const given = [...new Set(parts.map(part => part.packageOz))]
  const [oz] = given
  if (given.length !== 1 || oz === undefined || !size.oz || Math.abs(oz / size.oz - 1) < 0.1) return size
  const factor = oz / size.oz
  return { ...size, size: `${formatQuantity(oz, { fractions: false })} oz`, oz, cups: size.cups && size.cups * factor }
}

// How much over a whole number is still the smaller one. A bunch or head varies more than a can.
const SLACK = 0.1
const LOOSE_SLACK = 0.25

function roundUp(units: number, size: StoreSize): number {
  if (size.unit === 'lb') return Math.max(Math.ceil((units - 0.03) * 4) / 4, 0.25)
  const slack = size.unit === 'bunch' || size.unit === 'head' ? LOOSE_SLACK : SLACK
  return Math.max(Math.ceil(units - slack), 1)
}

interface Need {
  store: StoreAmount | null
  /** Amounts the size says nothing about: "1 roll" of something sold in bunches. */
  rest: AmountPart[]
}

/**
 * "1 avocado" in one recipe and "sliced avocado" in another take two: with
 * whole ones counted, a recipe that gives no number gets one of its own.
 */
function withOnes(key: string, parts: AmountPart[]): AmountPart[] {
  const known = parts.filter(part => part.quantity !== null)
  if (storeSizeOf(key)?.unit !== null || known.length === 0 || known.some(part => part.unit !== null)) return parts
  const counted = new Set(known.map(part => part.recipe))
  return parts.map(part => {
    if (part.quantity !== null || part.recipe === undefined || counted.has(part.recipe)) return part
    counted.add(part.recipe)
    return { ...part, quantity: 1, unit: null }
  })
}

function storeNeed(key: string, given: AmountPart[]): Need {
  const parts = withOnes(key, given)
  const known = parts.filter(part => part.quantity !== null)
  const base = storeSizeOf(key)
  // A bag of something sold loose stays a bag.
  const isInPackages = base?.unit === 'lb' && known.every(part => part.unit !== null && PACKAGES.has(part.unit))
  if (!base || known.length === 0 || isInPackages) return { store: null, rest: known }
  const size = withPackageSize(base, known)
  let units = 0
  // The zest and the juice come from the same lemon.
  let zested = 0
  const rest: AmountPart[] = []
  for (const part of known) {
    const { form } = readFood(part.name)
    const needed = unitsFor(key, size, part, form)
    if (needed === null) rest.push(part)
    else if (form === 'zest') zested += needed
    else units += needed
  }
  if (rest.length === known.length) return { store: null, rest }
  const quantity = roundUp(Math.max(units, zested), size)
  const amount = size.unit === null && size.size ? `${quantity} ${size.size}` : formatAmount(quantity, size.unit)
  const text = size.unit !== null && size.size ? `${amount} (${size.size})` : amount
  return { store: { quantity, unit: size.unit, size: size.size ?? null, text }, rest }
}

/** Total of each kind of unit, in the order they first appear. */
export function totals(parts: Amount[]): Amount[] {
  const families = new Map<string, Amount[]>()
  for (const part of parts) {
    if (part.quantity === null) continue
    const family = unitFamily(part.unit)
    families.set(family, [...(families.get(family) ?? []), part])
  }
  return [...families.values()].map(sumAmounts)
}

/** "¼ cup juice + 2": spoonfuls of a fruit's juice or zest are named, the fruit itself isn't. */
function inWords(parts: AmountPart[]): string {
  const formOf = ({ name, unit }: AmountPart) => {
    const { key, own, form } = readFood(name)
    return own !== key && (form === 'juice' || form === 'zest') && convertQuantity(1, unit, 'cup') !== null ? form : ''
  }
  return ['', 'juice', 'zest']
    .flatMap(form => totals(parts.filter(part => formOf(part) === form))
      .map(cookAmount).map(({ quantity, unit }) => `${formatAmount(quantity, unit)} ${form}`.trim()))
    .join(' + ')
}

export interface ItemAmounts {
  /** What to buy: the store amount where it is known, else what the recipes ask for. */
  buy: string
  /** What the recipes ask for. */
  recipes: string
  /** Whether `buy` says it another way than `recipes`. */
  isConverted: boolean
}

/** The amounts to show for an item made of these parts. */
export function itemAmounts(key: string, parts: AmountPart[]): ItemAmounts {
  const recipes = inWords(parts)
  const { store, rest } = storeNeed(key, parts)
  const isAllIn = (family: string) =>
    totals(parts).length === 1 && parts.every(part => part.quantity === null || unitFamily(part.unit) === family)
  const isCounted = isAllIn('count:none')
  // Three limes are three limes, but 40 cherry tomatoes are two boxes. What is weighed stays as the recipes weigh it.
  const [oz, ...otherOz] = new Set(parts.map(part => part.packageOz))
  if (!store && oz !== undefined && otherOz.length === 0 && totals(parts).length === 1 && PACKAGES.has(parts[0].unit ?? '')) {
    return { buy: `${recipes} (${formatQuantity(oz, { fractions: false })} oz)`, recipes, isConverted: false }
  }
  if (!store || (isCounted && store.unit === null) || (isAllIn('weight') && store.unit === 'lb')) {
    const [total] = totals(withOnes(key, parts))
    const buy = isCounted && total ? formatAmount(Math.max(Math.ceil((total.quantity ?? 1) - SLACK), 1), null) : recipes
    return { buy, recipes, isConverted: false }
  }
  const buy = rest.length > 0 ? `${store.text} + ${inWords(rest)}` : store.text
  // "2 cans (15 oz)" are the 2 cans of the recipe.
  return { buy, recipes, isConverted: buy.replace(/ \([^)]*\)$/, '') !== recipes }
}

/**
 * Whether more has to be bought for `next` than for `previous`. Where the store
 * amount is known only that counts: one bunch is enough for 2 and for 3 sprigs.
 */
export function needsMoreThan(key: string, next: AmountPart[], previous: AmountPart[]): boolean {
  const [a, b] = [storeNeed(key, next), storeNeed(key, previous)]
  if (a.store && b.store && a.store.unit === b.store.unit && a.rest.length === 0 && b.rest.length === 0) {
    const scale = a.store.size === b.store.size ? 1 : null
    if (scale) return a.store.quantity > b.store.quantity
  }
  const before = totals(previous)
  if (before.length === 0) return false
  return totals(next).some(total => {
    const same = before.find(amount => unitFamily(amount.unit) === unitFamily(total.unit))
    return same ? isMore(total, same) : true
  })
}
