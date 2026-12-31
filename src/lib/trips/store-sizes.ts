/**
 * What foods are bought as in a US supermarket, and how much of a recipe one of
 * them covers. Correct a number here and every list follows; nothing derived
 * from this table is stored.
 *
 * Yields are for a typical item of the size named and rounded to what a cook
 * would say. Where they come from:
 *
 * - Onions, peppers, carrots, celery, cucumber, broccoli, cauliflower, kale, cabbage, mushrooms, potatoes, squash,
 *   apples, pears, peaches, bananas, mango, melon, canned beans: USDA Food Buying Guide, sections 2 and 3,
 *   https://foodbuyingguide.fns.usda.gov/
 * - Fresh herbs: America's Test Kitchen, https://www.americastestkitchen.com/articles/3362-our-handy-guide-to-herb-yields
 *   (sources differ a lot for parsley, basil and cilantro)
 * - Citrus juice and zest: Sunkist Foodservice, https://foodservice.sunkist.com/?p=11
 * - Flour, sugar, grains, nuts, cheese, coconut milk: King Arthur, https://www.kingarthurbaking.com/learn/ingredient-weight-chart
 * - Canned tomatoes, dairy, onion, shallot: Milk Street, https://www.177milkstreet.com/2018/02/uncommon-weights
 * - Cans and cheese, cross-check: New Mexico State University, https://pubs.nmsu.edu/_e/E132/
 *
 * The rest are common package sizes and usual kitchen estimates that no source above gave: salad leaves, berries,
 * winter squash, radishes, garlic and ginger, jars and bottles, spices, frozen food, and pieces of meat per pound.
 */

export interface StoreSize {
  /** What is counted in the store. Null is the piece itself ("2 medium"); `lb` is weighed out, to a quarter pound. */
  unit: string | null
  /** Its size: "medium", "15 oz". */
  size?: string
  /** Cups of it, cut up the way recipes use it (drained, for cans of beans). */
  cups?: number
  /** Ounces as bought: weight, or fluid ounces for liquids. */
  oz?: number
  /** How many of another unit are in it: 10 cloves in a head. `piece` stands for a plain count. */
  holds?: Record<string, number>
  /** Tablespoons of juice in one. */
  juice?: number
  /** Teaspoons of zest on one. */
  zest?: number
}

type Rest = Omit<StoreSize, 'unit' | 'size'>

/** Sold and counted by the piece, medium unless said otherwise. */
const piece = (cups: number, oz: number, rest: Rest = {}, size = 'medium'): StoreSize => ({ unit: null, size, cups, oz, ...rest })
const bunch = (cups: number, oz: number, holds: Record<string, number> = {}): StoreSize => ({ unit: 'bunch', cups, oz, holds })
const head = (cups: number, oz: number, holds: Record<string, number> = {}): StoreSize => ({ unit: 'head', cups, oz, holds })
/** Loose produce that is weighed. */
const loose = (cups: number, holds: Record<string, number> = {}): StoreSize => ({ unit: 'lb', cups, oz: 16, holds })
/** Meat and fish: `holds` says how many make a pound. */
const meat = (holds: Record<string, number> = {}): StoreSize => ({ unit: 'lb', oz: 16, holds })
/** "15 oz", "2 lb": also gives `oz`. */
const pack = (unit: string, size: string, cups?: number, holds: Record<string, number> = {}): StoreSize => {
  const [, amount, measure] = /^([\d.]+) (oz|lb)$/.exec(size) ?? []
  return { unit, size, cups, oz: amount ? Number(amount) * (measure === 'lb' ? 16 : 1) : undefined, holds }
}

// ───────────────────────── Vegetables ─────────────────────────

const VEGETABLES: Record<string, StoreSize> = {
  artichoke: piece(0.5, 10),
  arugula: pack('bag', '5 oz', 6),
  asparagus: bunch(3, 16, { spear: 16, piece: 16, stalk: 16 }),
  'baby carrot': pack('bag', '16 oz', 3.5),
  'baby potato': loose(3, { piece: 10 }),
  'bean sprout': pack('bag', '12 oz', 3.5),
  beet: piece(0.75, 5),
  'bell pepper': piece(1, 6),
  'bok choy': head(5, 14),
  broccoli: head(4, 16, { crown: 1 }),
  'brussels sprout': loose(4, { piece: 20 }),
  cabbage: head(9, 32),
  carrot: piece(0.5, 2.5),
  cauliflower: head(6, 28),
  celery: bunch(4, 16, { stalk: 9, piece: 9 }),
  'celery root': piece(3, 16),
  'cherry tomato': pack('pint', '10 oz', 2, { piece: 25 }),
  'coleslaw mix': pack('bag', '14 oz', 6),
  collard: bunch(8, 12, { leaf: 10 }),
  corn: { unit: 'ear', cups: 0.75, oz: 9, holds: { piece: 1 } },
  'cremini mushroom': pack('package', '8 oz', 3, { piece: 12 }),
  cucumber: piece(1.5, 9),
  daikon: piece(3, 14),
  eggplant: piece(5, 16),
  'english cucumber': piece(2.5, 12, {}, 'large'),
  fennel: { unit: 'bulb', cups: 2.5, oz: 10, holds: { piece: 1 } },
  garlic: head(0.21, 1.75, { clove: 10 }),
  ginger: { unit: 'piece', size: '3-inch', cups: 0.19, oz: 1.5, holds: { knob: 3 } },
  'grape tomato': pack('pint', '10 oz', 2, { piece: 30 }),
  'green bean': loose(4),
  'green onion': bunch(1, 4, { piece: 7, stalk: 7 }),
  jalapeno: piece(0.125, 0.75),
  kale: bunch(7, 10, { leaf: 12, stalk: 12 }),
  leek: piece(1, 8),
  lettuce: head(8, 19, { leaf: 16 }),
  'iceberg lettuce': head(8, 19, { leaf: 16 }),
  'romaine lettuce': head(8, 16, { leaf: 14 }),
  mushroom: pack('package', '8 oz', 3, { piece: 12 }),
  'napa cabbage': head(10, 32, { leaf: 24 }),
  okra: loose(4),
  onion: piece(1, 8, { holds: { slice: 6 } }),
  parsnip: piece(0.75, 5),
  'persian cucumber': piece(0.75, 3.5, {}, 'small'),
  poblano: piece(0.5, 4),
  portobello: piece(1, 4, {}, 'large'),
  potato: piece(1.25, 7),
  radish: bunch(1, 6, { piece: 10 }),
  'red cabbage': head(7, 32),
  'red onion': piece(1, 8, { holds: { slice: 6 } }),
  rutabaga: piece(2.75, 16),
  'salad mix': pack('bag', '5 oz', 5),
  serrano: piece(0.06, 0.25),
  shallot: piece(0.25, 1.5),
  'shiitake mushroom': pack('package', '5 oz', 2, { piece: 10 }),
  'snap pea': pack('bag', '8 oz', 3.5),
  'snow pea': pack('bag', '8 oz', 3.5),
  spinach: pack('bag', '5 oz', 5),
  'sweet potato': piece(1.5, 8),
  'swiss chard': bunch(6, 10, { leaf: 8 }),
  tomatillo: loose(2.5, { piece: 12 }),
  tomato: piece(0.75, 5, { holds: { slice: 6 } }),
  turnip: piece(1, 5),
  'yellow squash': piece(1.5, 7),
  'summer squash': piece(1.5, 7),
  zucchini: piece(1.5, 7),
  'acorn squash': piece(3, 24),
  'butternut squash': piece(6, 40),
  'kabocha squash': piece(7, 48),
  'spaghetti squash': piece(5, 56),
}

// ───────────────────────── Fruit ─────────────────────────

const FRUIT: Record<string, StoreSize> = {
  apple: piece(1.25, 6.5),
  apricot: piece(0.25, 1.25),
  avocado: piece(0.75, 6, { holds: { slice: 10 } }),
  banana: piece(0.75, 6),
  blackberry: pack('container', '6 oz', 1.25),
  blueberry: pack('pint', '11 oz', 2),
  cantaloupe: piece(5, 48),
  cherry: loose(2.5),
  cranberry: pack('bag', '12 oz', 3),
  grape: loose(3),
  grapefruit: piece(1, 12, { juice: 12, zest: 9 }),
  kiwi: piece(0.4, 2.5),
  lemon: piece(0.5, 4, { juice: 3, zest: 3, holds: { wedge: 8, slice: 8 } }),
  lime: piece(0.4, 2.5, { juice: 2, zest: 2, holds: { wedge: 8, slice: 8 } }),
  mango: piece(1.5, 12),
  nectarine: piece(0.75, 5.5),
  orange: piece(0.75, 7, { juice: 5, zest: 4, holds: { wedge: 8, slice: 8 } }),
  peach: piece(0.75, 5.5),
  pear: piece(1, 6.5),
  pineapple: piece(5, 64),
  plum: piece(0.4, 2.5),
  pomegranate: piece(0.75, 10),
  raspberry: pack('container', '6 oz', 1.33),
  strawberry: pack('container', '16 oz', 3, { piece: 20 }),
}

// ───────────────────────── Fresh herbs ─────────────────────────

const HERBS: Record<string, StoreSize> = {
  basil: bunch(1, 2.5, { sprig: 10, leaf: 50 }),
  chive: bunch(0.5, 1, { stalk: 40, piece: 40 }),
  cilantro: bunch(1.5, 3, { sprig: 40, stalk: 40 }),
  'fresh dill': bunch(0.75, 2, { sprig: 15 }),
  'fresh oregano': bunch(0.19, 0.75, { sprig: 15 }),
  'fresh rosemary': bunch(0.25, 1, { sprig: 8, stalk: 8 }),
  'fresh sage': bunch(0.25, 0.75, { sprig: 10, leaf: 40, piece: 40 }),
  'fresh tarragon': bunch(0.25, 0.75, { sprig: 12 }),
  'fresh thyme': bunch(0.25, 1, { sprig: 24, stalk: 24 }),
  mint: bunch(1.5, 3, { sprig: 15, leaf: 90 }),
  parsley: bunch(1, 2, { sprig: 40 }),
  'thai basil': bunch(1, 2.5, { sprig: 10, leaf: 50 }),
}

// ───────────────────────── Packages ─────────────────────────

const each = (names: string, size: StoreSize): Record<string, StoreSize> =>
  Object.fromEntries(names.split(',').map(name => [name.trim().replace(/\s+/g, ' '), size]))

const CANS: Record<string, StoreSize> = {
  ...each(`black bean, kidney bean, red kidney bean, cannellini bean, white bean, great northern bean, navy bean,
    pinto bean, chickpea, butter bean, red bean`, pack('can', '15 oz', 1.5)),
  'refried bean': pack('can', '16 oz', 1.75),
  'artichoke heart': pack('can', '14 oz', 1.5, { piece: 8 }),
  'canned artichoke heart': pack('can', '14 oz', 1.5, { piece: 8 }),
  'canned corn': pack('can', '15 oz', 1.5),
  'canned diced tomato': pack('can', '14.5 oz', 1.75),
  'canned pineapple': pack('can', '20 oz', 2.5),
  'canned pumpkin': pack('can', '15 oz', 1.75),
  'canned salmon': pack('can', '6 oz', 0.75),
  'canned tomato': pack('can', '28 oz', 3.25),
  'canned tuna': pack('can', '5 oz', 0.5),
  'coconut milk': pack('can', '13.5 oz', 1.67),
  'crushed pineapple': pack('can', '20 oz', 2.5),
  'crushed tomato': pack('can', '28 oz', 3.25),
  'enchilada sauce': pack('can', '10 oz', 1.25),
  'green chile': pack('can', '4 oz', 0.5),
  'tomato paste': { ...pack('can', '6 oz', 0.67), holds: { tube: 1.33 } },
  'tomato puree': pack('can', '15 oz', 1.75),
  'tomato sauce': pack('can', '15 oz', 1.75),
}

const JARS_AND_BOTTLES: Record<string, StoreSize> = {
  ...each('chicken broth, beef broth, vegetable broth, turkey broth, bone broth, broth', { ...pack('carton', '32 oz', 4), holds: { can: 2.2 } }),
  ...each('beef bouillon, chicken bouillon, vegetable bouillon', { unit: 'box', size: '8 cubes', holds: { piece: 8 } }),
  ...each('marinara sauce, pasta sauce, spaghetti sauce, alfredo sauce, marinara', pack('jar', '24 oz', 3)),
  ...each('olive oil, avocado oil', pack('bottle', '17 oz', 2.1)),
  ...each('vegetable oil, canola oil, oil', pack('bottle', '48 oz', 6)),
  ...each('white wine, red wine, shaoxing wine', { unit: 'bottle', size: '750 ml', cups: 3.17, oz: 25 }),
  'almond butter': pack('jar', '12 oz', 1.33),
  'apple cider vinegar': pack('bottle', '16 oz', 2),
  'balsamic vinegar': pack('bottle', '17 oz', 2.1),
  'black vinegar': pack('bottle', '17 oz', 2.1),
  caper: pack('jar', '3.5 oz', 0.4),
  'chili crisp': pack('jar', '7 oz', 0.8),
  'chili sauce': pack('bottle', '12 oz', 1.2),
  'coconut amino': pack('bottle', '8 oz', 1),
  'cooking spray': pack('can', '6 oz'),
  'coconut oil': pack('jar', '14 oz', 1.8),
  'dijon mustard': pack('jar', '8 oz', 0.9),
  doubanjiang: pack('jar', '8 oz', 0.8),
  'fish sauce': pack('bottle', '7 oz', 0.85),
  'hoisin sauce': pack('bottle', '8 oz', 0.8),
  honey: pack('bottle', '12 oz', 1),
  'hot sauce': pack('bottle', '5 oz', 0.6),
  'kewpie mayonnaise': pack('bottle', '12 oz', 1.5),
  ketchup: pack('bottle', '20 oz', 2.1),
  'maple syrup': pack('bottle', '12 oz', 1.5),
  mayonnaise: pack('jar', '30 oz', 3.75),
  mustard: pack('bottle', '8 oz', 0.9),
  'oyster sauce': pack('bottle', '9 oz', 0.9),
  'peanut butter': pack('jar', '16 oz', 1.75),
  'peanut oil': pack('bottle', '24 oz', 3),
  pesto: pack('jar', '6 oz', 0.75),
  'basil pesto': pack('jar', '6 oz', 0.75),
  'ranch dressing': pack('bottle', '16 oz', 2),
  'red curry paste': pack('jar', '4 oz', 0.45),
  'red wine vinegar': pack('bottle', '17 oz', 2.1),
  'rice vinegar': pack('bottle', '12 oz', 1.5),
  salsa: pack('jar', '16 oz', 2),
  'sesame oil': pack('bottle', '8 oz', 1),
  'soy sauce': pack('bottle', '15 oz', 1.9),
  sriracha: pack('bottle', '17 oz', 1.9),
  'sweet chili sauce': pack('bottle', '10 oz', 1),
  tahini: pack('jar', '16 oz', 1.9),
  tamari: pack('bottle', '10 oz', 1.25),
  'tartar sauce': pack('bottle', '12 oz', 1.5),
  'white vinegar': pack('bottle', '32 oz', 4),
  'worcestershire sauce': pack('bottle', '10 oz', 1.25),
}

const DRY_GOODS: Record<string, StoreSize> = {
  ...each(`spaghetti, linguine, fettuccine, angel hair, lasagna noodle`, pack('box', '16 oz')),
  ...each(`pasta, penne, ziti, rigatoni, rotini, fusilli, elbow macaroni, macaroni, farfalle, small pasta`, pack('box', '16 oz', 4.5)),
  ...each(`rice, white rice, brown rice, jasmine rice, basmati rice, sushi rice, long grain rice, arborio rice`, pack('bag', '2 lb', 4.75)),
  almond: pack('bag', '8 oz', 1.75),
  'baking powder': pack('can', '8 oz', 1.1),
  'baking soda': pack('box', '16 oz', 2),
  breadcrumb: pack('container', '15 oz', 4),
  'brown sugar': pack('bag', '2 lb', 4.25),
  'caster sugar': pack('box', '16 oz', 2.25),
  cashew: pack('bag', '8 oz', 1.75),
  'chocolate chip': pack('bag', '12 oz', 2),
  'cocoa powder': pack('container', '8 oz', 2.5),
  cornstarch: pack('box', '16 oz', 3.5),
  cornflake: pack('box', '18 oz', 18),
  couscous: pack('box', '10 oz', 1.67),
  'egg noodle': pack('bag', '12 oz', 7),
  flour: pack('bag', '5 lb', 18),
  lentil: pack('bag', '16 oz', 2.5),
  orzo: pack('box', '16 oz', 2.5),
  panko: pack('box', '8 oz', 4),
  peanut: pack('jar', '16 oz', 3),
  pecan: pack('bag', '8 oz', 2),
  'powdered sugar': pack('bag', '2 lb', 7.5),
  quinoa: pack('bag', '16 oz', 2.67),
  raisin: pack('box', '12 oz', 2.25),
  'rice noodle': pack('package', '8 oz'),
  'rolled oat': pack('container', '18 oz', 6),
  'soba noodle': pack('package', '8 oz'),
  sugar: pack('bag', '4 lb', 9),
  'active dry yeast': pack('packet', '0.25 oz', 0.047),
  arrowroot: pack('bag', '16 oz', 3.5),
  'buckwheat groat': pack('bag', '16 oz', 2.5),
  'coconut sugar': pack('bag', '16 oz', 3),
  gnocchi: pack('package', '16 oz'),
  'popcorn kernel': pack('bag', '32 oz', 4.5),
  salt: pack('container', '26 oz', 2.6),
  'shredded coconut': pack('bag', '14 oz', 4.5),
  'taco seasoning': pack('packet', '1 oz', 0.16),
  'tapioca flour': pack('bag', '16 oz', 3.75),
  'tortilla chip': pack('bag', '11 oz', 7),
  walnut: pack('bag', '8 oz', 2),
}

const DAIRY_AND_CHILLED: Record<string, StoreSize> = {
  ...each('cheddar, mozzarella, monterey jack, pepper jack, cotija, parmesan, gruyere, swiss cheese, mexican blend cheese', pack('package', '8 oz', 2)),
  ...each('heavy cream, half and half, buttermilk', pack('carton', '16 oz', 2)),
  ...each('yogurt, greek yogurt', pack('tub', '32 oz', 3.75)),
  'blue cheese': pack('package', '5 oz', 1),
  butter: { ...pack('box', '16 oz', 2), holds: { stick: 4 } },
  'cottage cheese': pack('tub', '16 oz', 2),
  'cream cheese': pack('package', '8 oz', 1),
  egg: { unit: 'dozen', holds: { piece: 12 } },
  feta: pack('package', '6 oz', 1.25),
  'goat cheese': pack('package', '4 oz', 0.5),
  'mexican crema': pack('bottle', '15 oz', 1.75),
  milk: { unit: 'carton', size: '½ gallon', cups: 8, oz: 64 },
  ricotta: pack('tub', '15 oz', 1.75),
  'sour cream': pack('tub', '16 oz', 2),
  tofu: { ...pack('package', '14 oz', 2), holds: { block: 1, piece: 1 } },
}

const FROZEN_AND_BAKERY: Record<string, StoreSize> = {
  ...each('frozen pea, frozen corn, frozen mixed vegetable, frozen pea and carrot', pack('bag', '12 oz', 2.5)),
  bacon: pack('package', '12 oz', undefined, { slice: 12, strip: 12, piece: 12 }),
  bread: { unit: 'loaf', holds: { slice: 20 } },
  'corn tortilla': { unit: 'package', size: '30 count', holds: { piece: 30 } },
  edamame: pack('bag', '12 oz', 2.25),
  'flour tortilla': { unit: 'package', size: '10 count', holds: { piece: 10 } },
  'frozen broccoli': pack('bag', '12 oz', 3.5),
  'frozen spinach': pack('box', '10 oz', 1.5),
  'hamburger bun': { unit: 'package', size: '8 count', holds: { piece: 8 } },
  nori: { unit: 'package', size: '10 sheets', oz: 1, holds: { piece: 10, sheet: 10 } },
  ravioli: pack('package', '20 oz'),
  'smoked salmon': pack('package', '4 oz'),
  'puff pastry': { unit: 'box', size: '2 sheets', oz: 17, holds: { sheet: 2 } },
  'taco shell': { unit: 'box', size: '12 count', holds: { piece: 12 } },
}

/** Jars from the spice rack, about a third of a cup each. Their weights differ too much to name one. */
const SPICES = each(`
  allspice, bay leaf, black pepper, cardamom, cayenne pepper, chili powder, cinnamon, cumin, curry powder, dried basil,
  dried dill, dried oregano, dried parsley, dried rosemary, dried sage, dried thyme, garlic powder, ginger powder,
  ground coriander, italian seasoning, nutmeg, onion powder, paprika, red pepper flakes, smoked paprika, turmeric, white pepper,
  cajun seasoning, celery salt, chipotle powder, dried onion, dry mustard, fennel seed, furikake, garlic salt, lemon pepper seasoning,
  mace, peppercorn, saffron, seasoned salt, sesame seed, black sesame seed, white sesame seed, sichuan peppercorn
`, { unit: 'jar', cups: 0.33, holds: { leaf: 20, piece: 20 } })

// ───────────────────────── Meat and fish ─────────────────────────

const MEAT_AND_FISH: Record<string, StoreSize> = {
  ...each('ground beef, ground pork, ground turkey, ground chicken, ground lamb', meat()),
  ...each('salmon, cod, halibut, haddock, snapper, trout, sablefish, mahi mahi, sea bass', meat({ piece: 2.67, fillet: 2.67 })),
  ...each('italian sausage, sausage, chicken sausage', meat({ piece: 5 })),
  'chicken breast': meat({ piece: 2 }),
  'chicken drumstick': meat({ piece: 4 }),
  'chicken tender': meat({ piece: 8 }),
  'chicken thigh': meat({ piece: 4 }),
  'chicken wing': meat({ piece: 10 }),
  'pork chop': meat({ piece: 2 }),
  shrimp: meat({ piece: 28 }),
  tilapia: meat({ piece: 3, fillet: 3 }),
}

export const PRODUCE_SIZES: Readonly<Record<string, StoreSize>> = { ...VEGETABLES, ...FRUIT, ...HERBS }
export const PACKAGED_SIZES: Readonly<Record<string, StoreSize>> = {
  ...CANS, ...JARS_AND_BOTTLES, ...DRY_GOODS, ...DAIRY_AND_CHILLED, ...FROZEN_AND_BAKERY, ...SPICES,
}

/** By `foodKey`. Kinds without an entry of their own ("yellow onion") use the plain food's. */
export const STORE_SIZES: Readonly<Record<string, StoreSize>> = { ...PRODUCE_SIZES, ...PACKAGED_SIZES, ...MEAT_AND_FISH }

export const hasStoreSize = (key: string): boolean => Object.hasOwn(STORE_SIZES, key)
