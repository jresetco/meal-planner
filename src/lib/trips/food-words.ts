/**
 * The words `food.ts` reads names with. Lists only: to correct how a name is
 * understood, change a line here and add an example to `food.test.ts`.
 *
 * Everything is lowercase and singular, with spaces instead of hyphens.
 */

const list = (text: string): string[] => text.split(',').map(entry => entry.trim().replace(/\s+/g, ' ')).filter(Boolean)

/** What a recipe does with a food, or how it is served. It is bought the same way with or without them. */
export const PREPARATION = new Set(list(`
  chopped, minced, diced, sliced, grated, shredded, peeled, pitted, seeded, deseeded, deveined, trimmed, halved,
  quartered, cubed, crushed, pressed, smashed, mashed, torn, crumbled, julienned, spiralized, shaved, melted, softened,
  rinsed, drained, cooked, uncooked, raw, warm, warmed, hot, cold, chilled, boiling, boiled, cut, thinly, finely, fine,
  roughly, coarsely, freshly, lightly, loosely, firmly, tightly, packed, fresh, washed, beaten, whisked, thawed,
  defrosted, divided, needed, whole, split, zested, juiced, juicy, squeezed, toasted, roasted, steamed, blanched, sauteed, fried,
  scrubbed, cored, stemmed, hulled, shelled, unpeeled, husked, pounded, butterflied, pulled, leftover, homemade,
  storebought, premade, prepared, favorite, favourite, good, quality, your, my, any, some, extra, more, additional, enough, about,
  approximately, a, an, the, into, very, super, big, large, medium, small, jumbo, tiny, little, thick, thin, ripe,
  overripe, each, total, sized, size, bite, level, few, couple, of, scant, heaping, generous, plus, optional, plain,
  dry, ground, hard, choice, regular, separated, single, patted, slivered, strained, sifted, long, caught,
  hard boiled, hardboiled, soft boiled, thin skinned, store bought, room temperature, day old,
  freshly ground, freshly cracked, cracked, bagged, loose, tip, tail on, organic
`))

/** Phrases that keep words which usually are preparation, because they name another product. */
export const PRODUCTS = list(`
  ground beef, ground pork, ground turkey, ground chicken, ground lamb, ground veal, ground bison, ground meat,
  ground sausage, ground ginger, ground coriander, ground mustard, ground clove,
  minced beef, minced pork, minced turkey, minced chicken, minced lamb, minced veal, fire roasted,
  crushed tomato, crushed pineapple, crushed red pepper, crushed red pepper flake, crushed ice, diced green chile, stewed tomato,
  sliced bread, sliced cheese, sliced almond, slivered almond, sliced turkey, sliced ham, shredded coconut, shredded wheat,
  shredded chicken, shredded pork, shredded beef, pulled pork, pulled chicken,
  whole wheat, whole milk, whole grain, whole chicken, whole turkey,
  hot sauce, hot dog, hot pepper, hot chili, hot paprika, hot italian, hot cocoa, hot chocolate, hot honey, hot mustard,
  cold brew, cold cut, steel cut, cut oat, cooked ham, cooked chicken, cooked shrimp, cooked turkey, cooked beef,
  roasted red pepper, roasted seaweed, roasted chicken, toasted sesame oil, fresh mozzarella, fresh pasta,
  split pea, wild rice, long grain, thin spaghetti, dry mustard, dry yeast, active dry yeast, dry sherry, dry vermouth, dry rub,
  mashed potato, extra firm, extra sharp, melting chocolate, boiled ham, fried onion, fried shallot, fried rice, ground flaxseed,
  baking powder, plain flour, plain yogurt, cracked wheat, prepared horseradish, small pasta, sauteed onion
`)

/** Words about quality. They matter to a shopper but don't make another food; a name keeps them when every recipe uses them. */
export const QUALITY = list(`
  extra virgin, virgin, low sodium, lower sodium, reduced sodium, less sodium, no salt added, low salt, full fat,
  boneless, skinless, skin off, lean, extra lean, grass fed, free range, cage free, center cut, thick cut, thinly cut,
  wild caught, wild, atlantic, sushi grade, sashimi grade, unseasoned, good quality, high quality, hass, gluten free, whole30 compliant, whole30, compliant, unsulphured, seedless,
  mccormick, perfect pinch, kirkland, trader joe, primal kitchen, diamond crystal, lawry, kikkoman, huy fong, house food, original
`)

/** Foods whose part names ("leaves", "wedges") don't make another food, on top of those in `store-sizes.ts`. */
export const PARTS = new Set(list(`
  leaf, sprig, stalk, rib, stick, head, bulb, floret, crown, wedge, slice, round, spear, ear, cob, clove, bunch, strip,
  ring, half, root, stem, piece, chunk, cube, matchstick, ribbon, segment, sheet, coin
`))

/** Parts that say what was counted when a name has no unit: "3 garlic cloves". */
export const COUNTED_PARTS = new Set(list('clove, stalk, sprig, rib, stick, wedge, slice, leaf, ear, head, crown, sheet, strip, bunch'))

/** Fish and meat sold as fillets: "salmon fillet" is salmon. */
export const FISH = new Set(list(`
  salmon, cod, tilapia, halibut, haddock, trout, sea bass, snapper, sole, flounder, mahi mahi, swordfish, sablefish,
  catfish, barramundi, branzino, arctic char, pollock, tuna steak
`))

/** Citrus whose juice, zest and wedges come from the fruit. Other juices are a drink. */
export const CITRUS = new Set(['lemon', 'lime'])

/** Named cheeses that go by the name alone. */
export const CHEESES = new Set(list(`
  parmesan, cheddar, sharp cheddar, extra sharp cheddar, mild cheddar, white cheddar, mozzarella, fresh mozzarella, feta, monterey jack, pepper jack, cotija, gouda, gruyere, provolone,
  ricotta, brie, havarti, manchego, asiago, romano, pecorino, fontina, mascarpone, halloumi, gorgonzola
`))

/** Herbs that a plain name means fresh, whatever the amount. */
export const LEAFY_HERBS = new Set(list('cilantro, basil, parsley, mint, chive, thai basil'))

/** Herbs that a plain name means dried: "1 tsp oregano". Chopped, in sprigs or "fresh" they are fresh. */
export const WOODY_HERBS = new Set(list('oregano, thyme, rosemary, sage, dill, tarragon, marjoram'))
export const FRESH_WORDS = new Set(list('fresh, chopped, minced, torn, leaf, sprig, stem, bunch, stalk'))
export const FRESH_UNITS = new Set(['sprig', 'bunch', 'handful', 'stalk', 'package', 'container'])

/** Vegetables, fruit and fish that are also sold in cans: the unit says which one is meant. */
export const ALSO_CANNED = new Set(list(`
  tomato, diced tomato, cherry tomato, corn, pineapple, tuna, salmon, chicken, pumpkin, mushroom, peach, pear, green bean, pea,
  carrot, potato, beet, artichoke heart, mandarin orange, crab, clam
`))
/** Beans in a recipe are canned ones unless it says "dried". */
export const BEANS = new Set(list(`
  black bean, kidney bean, red kidney bean, cannellini bean, white bean, great northern bean, navy bean, pinto bean, chickpea, butter bean,
  red bean, refried bean, coconut milk, coconut cream, tomato paste, tomato sauce, tomato puree
`))

/** Grains and pasta, bought dry and often listed cooked. One cup dry makes about three cups cooked, for pasta two. */
export const COOKED_YIELD: [RegExp, number][] = [[/\brice$|^quinoa$|^couscous$|^farro$|^barley$/, 3], [/pasta$|noodle$|spaghetti$|^orzo$/, 2]]

/** Another name for the same food: left is what recipes write, right the name used here. */
export const SAME_FOOD: Record<string, string> = Object.fromEntries(
  `
  scallion = green onion
  spring onion = green onion
  salad onion = green onion
  green onion scallion = green onion
  coriander leaf = cilantro
  fresh coriander = cilantro
  cilantro leaf and tender stem = cilantro
  cilantro leaf and stem = cilantro
  flat leaf parsley = parsley
  italian parsley = parsley
  italian flat leaf parsley = parsley
  flat leaf italian parsley = parsley
  curly parsley = parsley
  aubergine = eggplant
  courgette = zucchini
  rocket = arugula
  capsicum = bell pepper
  sweet pepper = bell pepper
  red pepper = red bell pepper
  green pepper = green bell pepper
  yellow pepper = yellow bell pepper
  orange pepper = orange bell pepper
  beetroot = beet
  mange tout = snow pea
  sugar snap pea = snap pea
  swede = rutabaga
  garbanzo bean = chickpea
  garbanzo = chickpea
  chick pea = chickpea
  chickpea garbanzo bean = chickpea
  northern bean = great northern bean
  white kidney bean = cannellini bean
  cannelini bean = cannellini bean
  sweetcorn = corn
  sweet corn = corn
  corn kernel = corn
  frozen corn kernel = frozen corn
  sweet pea = pea
  green pea = pea
  frozen green pea = frozen pea
  ginger root = ginger
  root ginger = ginger
  gingerroot = ginger
  garlic clove = garlic
  clove garlic = garlic
  mushroom champignon = mushroom
  champignon = mushroom
  crimini mushroom = cremini mushroom
  baby bella mushroom = cremini mushroom
  brussel sprout = brussels sprout
  brussels sprouts = brussels sprout
  jalapeno pepper = jalapeno
  jalapeno chile = jalapeno
  jalapeno chili = jalapeno
  serrano pepper = serrano
  serrano chile = serrano
  iceberg = iceberg lettuce
  romaine = romaine lettuce
  hearts of romaine = romaine lettuce
  romaine heart = romaine lettuce
  baby spinach leaf = baby spinach
  idaho potato = russet potato
  baking potato = russet potato
  persian cucumber = persian cucumber
  mini cucumber = persian cucumber
  telegraph cucumber = english cucumber
  hothouse cucumber = english cucumber
  purple cabbage = red cabbage
  chinese cabbage = napa cabbage
  black pepper = black pepper
  pepper = black pepper
  ground pepper = black pepper
  ground black pepper = black pepper
  black peppercorn = peppercorn
  white peppercorn = white pepper
  table salt = salt
  sea salt = sea salt
  coarse salt = salt
  iodized salt = salt
  kosher sea salt = sea salt
  flaky salt = flaky sea salt
  himalayan sea salt = himalayan salt
  himalayan pink salt = himalayan salt
  pink himalayan salt = himalayan salt
  pink salt = himalayan salt
  red pepper flake = red pepper flakes
  crushed red pepper = red pepper flakes
  crushed red pepper flake = red pepper flakes
  crushed red chili flake = red pepper flakes
  crushed chili flake = red pepper flakes
  red chili flake = red pepper flakes
  red chile flake = red pepper flakes
  chili flake = red pepper flakes
  chile flake = red pepper flakes
  chilli flake = red pepper flakes
  hot pepper flake = red pepper flakes
  hot red pepper flake = red pepper flakes
  cayenne = cayenne pepper
  cayenne powder = cayenne pepper
  chilli powder = chili powder
  chile powder = chili powder
  cumin powder = cumin
  coriander powder = ground coriander
  yellow curry powder = curry powder
  madras curry powder = curry powder
  furikake seasoning = furikake
  lemon pepper = lemon pepper seasoning
  turmeric powder = turmeric
  cinnamon powder = cinnamon
  powdered ginger = ginger powder
  ground ginger = ginger powder
  dried ginger = ginger powder
  powdered garlic = garlic powder
  granulated garlic = garlic powder
  granulated onion = onion powder
  dried minced onion = dried onion
  dried onion flake = dried onion
  dried chopped onion = dried onion
  smoked spanish paprika = smoked paprika
  vanilla = vanilla extract
  pure vanilla extract = vanilla extract
  vanilla essence = vanilla extract
  dried bay leaf = bay leaf
  bay = bay leaf
  saffron thread = saffron
  mince = ground beef
  minced beef = ground beef
  beef mince = ground beef
  minced pork = ground pork
  pork mince = ground pork
  minced turkey = ground turkey
  turkey mince = ground turkey
  minced chicken = ground chicken
  chicken mince = ground chicken
  minced lamb = ground lamb
  lamb mince = ground lamb
  hamburger meat = ground beef
  hamburger = ground beef
  chicken breast half = chicken breast
  chicken breast fillet = chicken breast
  chicken breast cutlet = chicken breast
  chicken breast tender = chicken tender
  chicken tenderloin = chicken tender
  chicken thigh fillet = chicken thigh
  rotisserie chicken meat = rotisserie chicken
  prawn = shrimp
  king prawn = shrimp
  bacon rasher = bacon
  streaky bacon = bacon
  egg yolk = egg
  yolk = egg
  heavy whipping cream = heavy cream
  whipping cream = heavy cream
  double cream = heavy cream
  thickened cream = heavy cream
  half half = half and half
  half cream = half and half
  yoghurt = yogurt
  greek yoghurt = greek yogurt
  plain yogurt = yogurt
  plain yoghurt = yogurt
  natural yogurt = yogurt
  natural yoghurt = yogurt
  greek plain yogurt = greek yogurt
  plain greek yogurt = greek yogurt
  greek style yogurt = greek yogurt
  parmigiano reggiano = parmesan
  parmigiano = parmesan
  reggiano parmigiano = parmesan
  parm = parmesan
  parmesan reggiano = parmesan
  cheddar jack = cheddar jack cheese
  bleu cheese = blue cheese
  jack cheese = monterey jack
  mayo = mayonnaise
  light mayo = light mayonnaise
  kewpie mayo = kewpie mayonnaise
  kewpie = kewpie mayonnaise
  japanese mayonnaise = kewpie mayonnaise
  japanese mayo = kewpie mayonnaise
  japanese soy sauce = soy sauce
  shoyu = soy sauce
  soy = soy sauce
  lite soy sauce = light soy sauce
  tamari soy sauce = tamari
  tamari sauce = tamari
  gluten free soy sauce tamari = tamari
  sriracha sauce = sriracha
  sriracha hot sauce = sriracha
  sriracha chili sauce = sriracha
  hoisin = hoisin sauce
  worcestershire = worcestershire sauce
  chinese cooking wine = shaoxing wine
  shaoxing rice wine = shaoxing wine
  shaoxing cooking wine = shaoxing wine
  rice wine vinegar = rice vinegar
  chinese black vinegar = black vinegar
  chinkiang vinegar = black vinegar
  cider vinegar = apple cider vinegar
  white distilled vinegar = white vinegar
  distilled white vinegar = white vinegar
  catsup = ketchup
  tomato ketchup = ketchup
  tomato puree paste = tomato paste
  canned coconut milk = coconut milk
  unsweetened coconut milk = coconut milk
  evoo = olive oil
  rapeseed oil = canola oil
  toasted sesame seed oil = toasted sesame oil
  sesame seed oil = sesame oil
  dark sesame oil = toasted sesame oil
  cooking spray oil = cooking spray
  nonstick cooking spray = cooking spray
  chicken stock = chicken broth
  beef stock = beef broth
  vegetable stock = vegetable broth
  veggie broth = vegetable broth
  veggie stock = vegetable broth
  veg stock = vegetable broth
  turkey stock = turkey broth
  chicken bone broth = bone broth
  beef stock cube = beef bouillon
  chicken stock cube = chicken bouillon
  vegetable stock cube = vegetable bouillon
  beef bouillon cube = beef bouillon
  chicken bouillon cube = chicken bouillon
  all purpose flour = flour
  ap flour = flour
  plain flour = flour
  white flour = flour
  unbleached flour = flour
  unbleached all purpose flour = flour
  granulated sugar = sugar
  white sugar = sugar
  white granulated sugar = sugar
  superfine sugar = caster sugar
  confectioner sugar = powdered sugar
  confectioners sugar = powdered sugar
  icing sugar = powdered sugar
  light brown sugar = brown sugar
  packed brown sugar = brown sugar
  corn starch = cornstarch
  cornflour = cornstarch
  tapioca starch = tapioca flour
  arrowroot starch = arrowroot
  arrowroot flour = arrowroot
  arrowroot powder = arrowroot
  bicarbonate soda = baking soda
  bicarbonate of soda = baking soda
  bread crumb = breadcrumb
  panko breadcrumb = panko
  panko bread crumb = panko
  old fashioned oat = rolled oat
  old fashioned rolled oat = rolled oat
  pure maple syrup = maple syrup
  creamy peanut butter = peanut butter
  sesame seed white = white sesame seed
  toasted white sesame seed = white sesame seed
  desiccated coconut = shredded coconut
  buckwheat noodle = soba noodle
  soba = soba noodle
  soba buckwheat noodle = soba noodle
  spaghetti pasta = spaghetti
  linguine pasta = linguine
  linguini = linguine
  penne pasta = penne
  orzo pasta = orzo
  ziti pasta = ziti
  rigatoni pasta = rigatoni
  fettuccine pasta = fettuccine
  fettucine = fettuccine
  short grain rice = sushi rice
  short grained rice = sushi rice
  sushi rice short grain = sushi rice
  small corn tortilla = corn tortilla
  white corn tortilla = corn tortilla
  yellow corn tortilla = corn tortilla
  corn taco shell = taco shell
  hard taco shell = taco shell
  crunchy taco shell = taco shell
  toasted nori = nori
  nori sheet = nori
  sheet nori = nori
  seaweed = nori
  dried seaweed = nori
  curry paste red = red curry paste
  thai red curry paste = red curry paste
  bean curd = tofu
  pinenut = pine nut
  fermented kimchi = kimchi
  all buckwheat soba noodle = soba noodle
  chipotle chili powder = chipotle powder
  popcorn = popcorn kernel
  corn tortilla chip = tortilla chip
  active yeast = active dry yeast
  dry yeast = active dry yeast
  yeast = active dry yeast
  cooking oil = oil
  neutral oil = oil
  sweet chilli sauce = sweet chili sauce
  chinese chili crisp = chili crisp
  chili crunch = chili crisp
  ranch = ranch dressing
  filo = phyllo dough
  phyllo = phyllo dough
  `.trim().split('\n').map(line => line.split('=').map(side => side.trim()))
)

/**
 * Kinds of a food that a recipe may leave out. "Yellow onion" and "onion" are
 * probably the same thing, so the list asks. `apart` are kinds that are not:
 * nothing is asked, but they come in the same sizes.
 */
export const KINDS: Record<string, { ask?: string[]; apart?: string[] }> = Object.fromEntries(
  Object.entries({
    onion: ['yellow, white, sweet, brown, vidalia, spanish', 'red'],
    'bell pepper': ['red, green, yellow, orange, mini', ''],
    tomato: ['roma, plum, vine, beefsteak, heirloom, campari', ''],
    potato: ['russet, yukon gold, gold, yellow, red, white, new, baby', ''],
    'sweet potato': ['garnet, jewel, japanese', ''],
    mushroom: ['cremini, button, white, brown', 'portobello, shiitake, oyster'],
    cucumber: ['english, mini', 'persian'],
    cabbage: ['green', 'red, napa, savoy'],
    kale: ['curly, lacinato, tuscan, baby', ''],
    lettuce: ['iceberg, romaine, butter, boston, leaf, green leaf, red leaf, bibb', ''],
    spinach: ['baby', ''],
    avocado: ['', ''],
    apple: ['gala, fuji, granny smith, honeycrisp, green, red', ''],
    lemon: ['meyer', ''],
    lime: ['', 'key'],
    carrot: ['rainbow', 'baby'],
    ginger: ['', ''],
    squash: ['', 'butternut, acorn, spaghetti, summer, delicata, kabocha'],
    salt: ['kosher, sea, himalayan, flaky sea', 'seasoned, celery, garlic'],
    butter: ['unsalted, salted', ''],
    'soy sauce': ['light', 'dark, gluten free'],
    'sesame oil': ['toasted', ''],
    'sesame seed': ['white', 'black'],
    yogurt: ['greek, nonfat, low fat', 'vanilla'],
    'greek yogurt': ['nonfat, low fat, 2%, whole milk', 'vanilla'],
    oil: ['vegetable, canola', ''],
    mayonnaise: ['kewpie, light', 'vegan'],
    milk: ['whole, 2%, 1%, skim, low fat, nonfat', 'almond, oat, soy, coconut, condensed, evaporated'],
    'sour cream': ['low fat, light, reduced fat', ''],
    'cream cheese': ['light, low fat, reduced fat', ''],
    tofu: ['firm, extra firm, medium firm, medium', 'soft, silken'],
    cheddar: ['sharp, extra sharp, mild, white', ''],
    mozzarella: ['low moisture, part skim', 'fresh'],
    rice: ['white, jasmine, long grain, long grain white', 'brown, sushi, arborio, basmati, wild'],
    paprika: ['sweet, hungarian', 'smoked, hot'],
    tortilla: ['flour, corn', ''],
    bread: ['white, sandwich, sliced, whole wheat', ''],
    vinegar: ['white', ''],
    shrimp: ['', ''],
    peanut: ['', ''],
    'orange': ['navel', 'mandarin'],
    'green bean': ['', ''],
    'feta': ['', ''],
  }).map(([food, [ask, apart]]) => [food, { ask: list(ask), apart: list(apart) }])
)

/** Lines that name nothing to buy. */
export const NOTHING_TO_BUY = new Set(list(`
  water, ice water, tap water, ad, advertisement, ingredient, garnish, topping, optional topping, to serve, for serving, serving, garnishe,
  dressing ingredient, sauce ingredient, pasta water, reserved pasta water, pasta cooking water, cooking water
`))
