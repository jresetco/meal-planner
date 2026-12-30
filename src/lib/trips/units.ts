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
  g: ['gram', 'grams', 'gr', 'gm', 'gms'],
  kg: ['kilogram', 'kilograms', 'kilo', 'kilos', 'kgs'],
}

const COUNT_ALIASES: Record<string, string[]> = {
  bag: ['bags'],
  batch: ['batches'],
  block: ['blocks'],
  bottle: ['bottles'],
  box: ['boxes'],
  bunch: ['bunches'],
  can: ['cans', 'tin', 'tins'],
  carton: ['cartons'],
  clove: ['cloves'],
  container: ['containers'],
  crown: ['crowns'],
  dash: ['dashes'],
  drizzle: ['drizzles'],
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
  slice: ['slices', 'strip', 'strips'],
  splash: ['splashes'],
  spray: ['sprays'],
  sprig: ['sprigs'],
  sprinkle: ['sprinkles'],
  squeeze: ['squeezes'],
  stalk: ['stalks', 'rib', 'ribs'],
  stick: ['sticks'],
  tub: ['tubs'],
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

// ───────────────────────── Amounts as a cook writes them ─────────────────────────

/** Things nobody uses half of. */
const WHOLE_ONLY = new Set(['clove', 'slice', 'sprig', 'stalk', 'sheet', 'strip', 'pinch', 'dash', 'fillet', 'drizzle', 'splash', 'sprinkle', 'squeeze', 'handful'])
const CUP_STEPS = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1]
/** A change of the amount this small is only rounding from storing or scaling it. */
const SAME = 0.015

/** The nearest of the steps between whole numbers; halfway goes up, to buy enough. */
function nearest(amount: number, steps: number[]): number {
  const whole = Math.floor(amount + 1e-9)
  const rest = amount - whole
  return whole + steps.reduce((best, step) => (Math.abs(step - rest) <= Math.abs(best - rest) + 1e-9 ? step : best))
}
const QUARTERS = [0, 1 / 4, 1 / 2, 3 / 4, 1]
const HALVES = [0, 1 / 2, 1]

function roundMetric(amount: number, unit: string): number {
  if (unit === 'kg' || unit === 'l') return Math.round(amount * 20) / 20
  const step = amount >= 100 ? 10 : amount >= 20 ? 5 : 1
  return Math.max(Math.round(amount / step) * step, amount < 1 ? amount : 1)
}

function roundUs(amount: number, unit: string | null): number {
  if (unit === 'cup') return nearest(amount, amount >= 4 ? HALVES : CUP_STEPS)
  if (unit === 'tsp') return amount < 0.2 ? 0.125 : nearest(amount, QUARTERS)
  if (unit === 'tbsp') return nearest(amount, HALVES)
  if (unit === 'oz') return amount < 1 ? roundQuantity(amount) : nearest(amount, amount < 4 ? QUARTERS : HALVES)
  if (measured(unit)) return Math.max(nearest(amount, QUARTERS), 0.25)
  // Counted things.
  if (unit !== null && WHOLE_ONLY.has(unit)) return Math.max(Math.round(amount), 1)
  return amount < 1 ? nearest(amount, CUP_STEPS) || 0.25 : nearest(amount, HALVES)
}

/** The amount, without what rounding did to it, when a cook would write it as it is. Else null. */
function asWritten(amount: number, unit: string | null): number | null {
  if (unit === 'tsp' && amount > 6) return null
  if (unit === 'tbsp' && amount > 8) return null
  if (measured(unit)?.system === 'metric') {
    return Number.isInteger(amount) || roundMetric(amount, unit ?? '') === amount ? amount : null
  }
  if (unit !== null && WHOLE_ONLY.has(unit)) {
    return Math.abs(amount - Math.round(amount)) < SAME && amount >= 1 ? Math.round(amount) : null
  }
  const steps = unit === 'tsp' ? [0, 1 / 8, ...QUARTERS]
    : measured(unit) ? (unit === 'cup' ? CUP_STEPS : QUARTERS)
      : amount < 1 ? CUP_STEPS : HALVES
  const step = nearest(amount, steps)
  return Math.abs(step - amount) < SAME ? step : null
}

/**
 * A computed amount the way a cook would write it: ½ cup for 7 people instead of
 * 6 is ⅔ cup, 28 tsp are ⅔ cup too, and 1.17 bunches are one bunch. For display only: adding
 * and comparing amounts uses the exact ones.
 */
export function cookAmount({ quantity, unit: rawUnit }: Amount): Amount {
  if (quantity === null || quantity <= 0) return { quantity, unit: rawUnit }
  const unit = canonicalizeUnit(rawUnit)
  const written = asWritten(quantity, unit)
  if (written !== null) return { quantity: written, unit }
  const kind = measured(unit)
  if (kind?.system === 'metric') return { quantity: roundMetric(quantity, unit ?? ''), unit }
  if (unit === 'tsp' || unit === 'tbsp' || unit === 'cup') {
    const tsp = (quantity * (kind?.size ?? 1)) / TSP_ML
    const best = tsp < 2.9 ? 'tsp' : tsp < 11.5 ? 'tbsp' : 'cup'
    const size = best === 'tsp' ? 1 : best === 'tbsp' ? 3 : 48
    return { quantity: roundUs(tsp / size, best), unit: best }
  }
  if (unit === 'lb' && quantity < 0.9) return { quantity: roundUs(quantity * 16, 'oz'), unit: 'oz' }
  if (unit === 'oz' && quantity > 24) return { quantity: roundUs(quantity / 16, 'lb'), unit: 'lb' }
  return { quantity: roundUs(quantity, unit), unit }
}
