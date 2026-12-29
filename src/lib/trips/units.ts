type Measure = 'volume' | 'weight'

/** `volume`, `weight`, or `count:<unit>` (`count:none` without a unit). */
export type UnitFamily = Measure | `count:${string}`

interface MeasuredUnit {
  family: Measure
  system: 'metric' | 'us'
  /** Size in ml (volume) or g (weight). */
  size: number
  /** Smallest amount worth converting up to this unit for. */
  min: number
}

const TSP_ML = 4.92892159375
const OZ_G = 28.349523125

// In each family, ordered from smallest to largest.
const MEASURED_UNITS: Record<string, MeasuredUnit> = {
  tsp: { family: 'volume', system: 'us', size: TSP_ML, min: 0 },
  tbsp: { family: 'volume', system: 'us', size: TSP_ML * 3, min: 1 },
  'fl oz': { family: 'volume', system: 'us', size: TSP_ML * 6, min: 1 },
  cup: { family: 'volume', system: 'us', size: TSP_ML * 48, min: 0.25 },
  pint: { family: 'volume', system: 'us', size: TSP_ML * 96, min: 1 },
  quart: { family: 'volume', system: 'us', size: TSP_ML * 192, min: 1 },
  gallon: { family: 'volume', system: 'us', size: TSP_ML * 768, min: 1 },
  ml: { family: 'volume', system: 'metric', size: 1, min: 0 },
  l: { family: 'volume', system: 'metric', size: 1000, min: 1 },
  oz: { family: 'weight', system: 'us', size: OZ_G, min: 0 },
  lb: { family: 'weight', system: 'us', size: OZ_G * 16, min: 1 },
  g: { family: 'weight', system: 'metric', size: 1, min: 0 },
  kg: { family: 'weight', system: 'metric', size: 1000, min: 1 },
}

// Shown only when a recipe used them, so 2 cups never turns into a pint.
const ONLY_WHEN_USED = new Set(['fl oz', 'pint', 'quart', 'gallon'])

const MEASURE_ALIASES: Record<string, string[]> = {
  tsp: ['teaspoon', 'teaspoons', 'tsps'],
  tbsp: ['tablespoon', 'tablespoons', 'tbsps', 'tbs', 'tbl'],
  'fl oz': ['floz', 'fluid oz', 'fluid ounce', 'fluid ounces'],
  cup: ['cups', 'c'],
  pint: ['pints', 'pt', 'pts'],
  quart: ['quarts', 'qt', 'qts'],
  gallon: ['gallons', 'gal'],
  ml: ['milliliter', 'milliliters', 'millilitre', 'millilitres', 'mls'],
  l: ['liter', 'liters', 'litre', 'litres'],
  oz: ['ounce', 'ounces', 'ozs'],
  lb: ['lbs', 'pound', 'pounds'],
  g: ['gram', 'grams', 'gr', 'gms'],
  kg: ['kilogram', 'kilograms', 'kilo', 'kilos', 'kgs'],
}

const COUNT_ALIASES: Record<string, string[]> = {
  bag: ['bags'],
  block: ['blocks'],
  bottle: ['bottles'],
  box: ['boxes'],
  bunch: ['bunches'],
  can: ['cans', 'tin', 'tins'],
  carton: ['cartons'],
  clove: ['cloves'],
  container: ['containers'],
  dash: ['dashes'],
  ear: ['ears'],
  fillet: ['fillets', 'filet', 'filets'],
  handful: ['handfuls'],
  head: ['heads'],
  jar: ['jars'],
  knob: ['knobs'],
  loaf: ['loaves'],
  package: ['packages', 'pkg', 'pkgs', 'pack', 'packs'],
  packet: ['packets'],
  piece: ['pieces', 'pc', 'pcs'],
  pinch: ['pinches'],
  sheet: ['sheets'],
  slice: ['slices'],
  sprig: ['sprigs'],
  stalk: ['stalks', 'rib', 'ribs'],
  stick: ['sticks'],
  strip: ['strips'],
  tube: ['tubes'],
}

const NO_UNIT = new Set(['', 'count', 'ct', 'each', 'ea', 'whole', 'none'])

const ALIASES = new Map<string, string>()
for (const table of [MEASURE_ALIASES, COUNT_ALIASES]) {
  for (const [unit, aliases] of Object.entries(table)) {
    for (const alias of [unit, ...aliases]) ALIASES.set(alias, unit)
  }
}

/** The canonical unit for a known spelling ("Tablespoons", "lb."), else null. */
export function lookupUnit(raw: string): string | null {
  const trimmed = raw.trim().replace(/\.(?=\s|$)/g, '')
  if (trimmed === 'T') return 'tbsp'
  if (trimmed === 't') return 'tsp'
  return ALIASES.get(trimmed.toLowerCase().replace(/\s+/g, ' ')) ?? null
}

/**
 * Canonical unit for any stored unit string. Unknown units are kept in
 * lowercase; null means a plain count.
 */
export function canonicalizeUnit(raw: string | null | undefined): string | null {
  const known = lookupUnit(raw ?? '')
  if (known) return known
  const unit = (raw ?? '').trim().toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ')
  return NO_UNIT.has(unit) ? null : unit
}

function measured(unit: string | null): MeasuredUnit | null {
  return unit !== null && Object.hasOwn(MEASURED_UNITS, unit) ? MEASURED_UNITS[unit] : null
}

export function unitFamily(raw: string | null): UnitFamily {
  const unit = canonicalizeUnit(raw)
  return measured(unit)?.family ?? `count:${unit ?? 'none'}`
}

/** Convert an amount between two units, or null when their families differ. */
export function convertQuantity(quantity: number, from: string | null, to: string | null): number | null {
  if (unitFamily(from) !== unitFamily(to)) return null
  const source = measured(canonicalizeUnit(from))
  const target = measured(canonicalizeUnit(to))
  return source && target ? (quantity * source.size) / target.size : quantity
}

/** True for whole numbers and quarters, plus thirds for cups. */
function isCommonFraction(amount: number, unit: string): boolean {
  const steps = unit === 'cup' ? [4, 3] : [4]
  return steps.some(step => Math.abs(amount - Math.round(amount * step) / step) < 0.01)
}

/** Round for display: whole numbers from 100 up, otherwise two decimals. */
function roundQuantity(n: number): number {
  if (n >= 100) return Math.round(n)
  // The nudge makes 1.125 round up even when conversion left it at 1.12499….
  return n > 0 ? Math.max(Math.round(n * 100 + 1e-6) / 100, 0.01) : n
}

// Recipes often write a third as 0.33 or 0.67; three of those must not add a whole item.
const WHOLE_SLACK = 0.02

/** Round a counted amount ("3.25 cans") up to what can be bought. Volumes and weights stay as they are. */
export function roundUpCount({ quantity, unit }: Amount): Amount {
  if (quantity === null || measured(canonicalizeUnit(unit))) return { quantity, unit }
  return { quantity: Math.max(Math.ceil(quantity - WHOLE_SLACK), 1), unit }
}

/**
 * Whether an amount is more than an earlier one of the same unit family.
 * Unknown or incomparable amounts are not. Across units, differences that
 * display rounding can cause are ignored.
 */
export function isMore(next: Amount, previous: Amount): boolean {
  if (next.quantity === null || previous.quantity === null) return false
  const converted = convertQuantity(next.quantity, next.unit, previous.unit)
  if (converted === null) return false
  const isSameUnit = canonicalizeUnit(next.unit) === canonicalizeUnit(previous.unit)
  const slack = isSameUnit ? 0 : 0.005 + (convertQuantity(0.005, next.unit, previous.unit) ?? 0)
  return converted - previous.quantity > slack
}

export interface Amount {
  quantity: number | null
  unit: string | null
}

/**
 * Add amounts of one unit family and express the total in the largest unit
 * that reads naturally: 8 oz + 1 lb is 1.5 lb, but 5 tbsp stays 5 tbsp because
 * 0.31 cup doesn't help anyone. Unknown (null) quantities add
 * nothing; the total is null only when every quantity is unknown. Metric units
 * are used only when every amount is metric.
 */
export function sumAmounts(amounts: Amount[]): Amount {
  const used = amounts.map(a => ({ quantity: a.quantity, unit: canonicalizeUnit(a.unit) }))
  const known = used.filter((a): a is { quantity: number; unit: string | null } => a.quantity !== null)
  if (known.length === 0) return { quantity: null, unit: used[0]?.unit ?? null }

  const first = measured(known[0].unit)
  if (!first) {
    return { quantity: roundQuantity(known.reduce((sum, a) => sum + a.quantity, 0)), unit: known[0].unit }
  }

  const base = known.reduce((sum, a) => sum + a.quantity * (measured(a.unit)?.size ?? 0), 0)
  const system = known.every(a => measured(a.unit)?.system === 'metric') ? 'metric' : 'us'
  const options = Object.entries(MEASURED_UNITS).filter(
    ([name, u]) =>
      u.family === first.family &&
      u.system === system &&
      (!ONLY_WHEN_USED.has(name) || known.some(a => a.unit === name))
  )
  const readsWell = ([name, u]: [string, MeasuredUnit]) => {
    const amount = base / u.size + 1e-6
    // Staying in a unit a recipe used is no conversion, so any fraction is fine.
    if (amount >= 1 && known.some(a => a.unit === name)) return true
    return amount >= u.min && isCommonFraction(amount, name)
  }
  const [unit, { size }] =
    options.findLast(readsWell) ?? options.findLast(([, u]) => base / u.size >= 1) ?? options[0]
  return { quantity: roundQuantity(base / size), unit }
}
