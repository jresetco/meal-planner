import { describe, expect, it } from 'vitest'
import { foodKey, isMaybeSame, readFood, splitFoods } from './food'
import { SAME_FOOD } from './food-words'
import { PACKAGED_SIZES, PRODUCE_SIZES, STORE_SIZES } from './store-sizes'

describe('one key for every wording of a food', () => {
  it.each<[string, string[]]>([
    // Reported from the live app.
    ['garlic', ['garlic', 'garlic minced', 'Garlic', '3 garlic cloves', 'cloves garlic, minced', 'head of garlic', 'garlic freshly minced']],
    ['avocado', ['1 large avocado - diced', 'avocado', 'Sliced Avocado', 'Avocados', 'ripe avocado, pitted and diced']],
    ['lime', ['Juice of 1 lime', 'Fresh lime wedges', 'limes', 'lime juice', 'juice of 1/2 a lime', 'limes juice of', 'squeeze of lime juice', '1 lime, cut into 8 wedges', 'lime zest']],
    ['cucumber', ['~2 cups diced cucumbers', 'Cucumbers', '~2 cups diced cucumbers I used two small ones', 'cucumber sliced into rounds']],
    ['cilantro', ['1 cup finely chopped cilantro', 'chopped fresh cilantro', 'cilantro leaves', 'fresh cilantro for garnish', 'cilantro sprigs']],

    ['green onion', ['scallions', 'spring onions, thinly sliced', 'green onions', 'Chopped green onions to garnish']],
    ['ground beef', ['lean ground beef', 'minced beef', 'beef mince', '80/20 ground beef']],
    ['chicken breast', ['boneless, skinless chicken breasts', 'chicken breast halves', 'thinly sliced chicken breasts']],
    ['salmon', ['salmon fillets', 'skinless salmon filets', 'sushi-grade salmon, diced', 'Salmon']],
    ['black pepper', ['freshly ground black pepper', 'pepper', 'ground black pepper', 'freshly cracked pepper']],
    ['red pepper flakes', ['crushed red pepper', 'red chili flakes', 'red pepper flakes', 'crushed red pepper flakes']],
    ['cumin', ['ground cumin', 'cumin', 'cumin ground']],
    ['chicken broth', ['low-sodium chicken broth', 'chicken stock', 'chicken or vegetable broth', 'reduced-sodium chicken broth']],
    ['olive oil', ['extra virgin olive oil', 'extra-virgin olive oil or vegetable oil', 'olive oil divided']],
    ['black bean', ['canned black beans', 'black beans, drained and rinsed']],
    ['parmesan', ['grated Parmesan cheese', 'Parmigiano Reggiano', 'freshly grated parmesan']],
    ['bell pepper', ['peppers', 'chopped peppers', 'bell peppers, any color']],
    ['egg', ['eggs', 'hard-boiled eggs, sliced', 'egg yolks', 'eggs, lightly whisked']],
    ['flour', ['all-purpose flour', 'flour', 'plain flour']],
    ['white rice', ['cooked white rice', 'white rice']],
    ['dried oregano', ['oregano', 'dried oregano']],
    ['fresh oregano', ['fresh oregano', 'oregano leaves', 'chopped oregano']],
    ['broccoli', ['broccoli florets', 'crowns broccoli broken into florets', 'broccoli florets, fresh or frozen']],
    ['black sesame seed', ['black sesame seeds', 'roasted black or white sesame seeds']],
    ['white onion', ['white onions', 'medium white or yellow onion diced']],
    ['brown rice', ['brown rice', 'brown or basmati rice']],
    ['corn', ['sweet corn', 'fresh/frozen or canned corn']],
    ['broth', ['low sodium broth', 'water or low sodium broth']],
    ['ranch dressing', ['ranch', 'ranch or blue cheese dressing']],
    ['tamari', ['tamari', 'reduced sodium, gluten-free tamari']],
    ['frozen pea', ['frozen peas', 'peas frozen or fresh', 'peas, frozen']],
    ['pickled onion', ['pickled onions', 'pickled onions SOUR']],
    ['nonfat greek yogurt', ['nonfat Greek yogurt', '0% fat Greek yogurt', 'fat-free Greek yogurt']],
    ['seasoned salt', ['seasoned salt', "seasoned salt- Any Brand's"]],
    ['active dry yeast', ['dry active yeast', 'active dry yeast', 'yeast']],
    ['parsley', ['flat-leaf parsley', 'Italian parsley', 'fresh parsley leaves']],
    ['pine nut', ['pine nuts', 'pinenuts']],
    ['kosher salt', ['Diamond Crystal kosher salt', 'kosher salt']],
    ['jalapeno', ['jalapeños', 'jalapeno pepper, seeded', 'Jalapeño']],
  ])('%s', (key, names) => {
    expect(names.map(name => [name, foodKey(name)])).toEqual(names.map(name => [name, key]))
  })
})

describe('words that change what is bought keep foods apart', () => {
  it.each<[string, string]>([
    ['ground beef', 'beef'], ['ground beef', 'ground turkey'], ['garlic', 'garlic powder'], ['garlic', 'garlic salt'],
    ['onion', 'onion powder'], ['fresh basil', 'dried basil'], ['parsley', 'dried parsley'], ['thyme sprigs', 'dried thyme'],
    ['tomatoes', 'canned tomatoes'], ['tomatoes', 'crushed tomatoes'], ['tomatoes', 'tomato paste'], ['tomatoes', 'cherry tomatoes'],
    ['tomatoes', 'sun-dried tomatoes'], ['coconut milk', 'milk'], ['coconut milk', 'shredded coconut'], ['frozen peas', 'peas'],
    ['frozen corn', 'corn'], ['sliced bread', 'breadcrumbs'], ['green onions', 'onions'], ['red onion', 'onion'], ['red onion', 'yellow onion'],
    ['sweet potatoes', 'potatoes'], ['peanut butter', 'butter'], ['peanut butter', 'peanuts'], ['almond milk', 'milk'],
    ['chicken breast', 'chicken thighs'], ['chicken breast', 'chicken broth'], ['ginger', 'ground ginger'], ['ginger', 'ginger ale'],
    ['smoked paprika', 'paprika'], ['smoked salmon', 'salmon'], ['rice', 'rice vinegar'], ['rice', 'brown rice'], ['corn', 'cornstarch'],
    ['corn', 'corn tortillas'], ['corn tortillas', 'tortilla chips'], ['lemon', 'lemon pepper'], ['lime', 'kaffir lime leaves'],
    ['orange', 'orange juice'], ['coriander', 'cilantro'], ['cinnamon stick', 'cinnamon'], ['celery', 'celery salt'], ['celery', 'celery root'],
    ['egg', 'egg noodles'], ['egg', 'egg whites'], ['cream cheese', 'cream'], ['sour cream', 'heavy cream'], ['sugar', 'brown sugar'],
    ['bell pepper', 'black pepper'], ['red bell pepper', 'red pepper flakes'], ['roasted red peppers', 'red bell pepper'],
    ['white wine', 'white wine vinegar'], ['wine', 'rice wine'], ['soy sauce', 'tamari'], ['butter', 'buttermilk'], ['butter', 'butter beans'],
    ['green beans', 'black beans'], ['dried black beans', 'black beans'], ['mozzarella', 'fresh mozzarella'], ['hot sauce', 'hot dogs'],
    ['whole wheat flour', 'flour'], ['spaghetti', 'spaghetti squash'], ['pineapple', 'crushed pineapple'], ['pickled onions', 'onions'],
    ['tahini', 'tofu'], ['sesame seeds', 'sesame oil'], ['bacon', 'turkey bacon'], ['oat milk', 'oats'], ['mint', 'mint tea'],
  ])('%s and %s', (a, b) => {
    expect(foodKey(a)).not.toBe(foodKey(b))
  })

  it('tells canned and fresh apart by the unit', () => {
    expect(foodKey('tomatoes', 'can')).toBe('canned tomato')
    expect(foodKey('diced tomatoes', 'can')).toBe('canned diced tomato')
    expect(foodKey('canned diced tomatoes')).toBe('canned diced tomato')
    expect(foodKey('diced tomatoes', 'cup')).toBe('tomato')
    expect(foodKey('tuna', 'can')).toBe('canned tuna')
  })

  it('tells fresh and dried herbs apart by the unit', () => {
    expect(foodKey('thyme', 'sprig')).toBe('fresh thyme')
    expect(foodKey('thyme', 'tsp')).toBe('dried thyme')
  })
})

describe('readFood', () => {
  it.each<[string, string, number | null, string | null, string | null]>([
    ['Juice of 1 lime', 'lime', 1, null, 'juice'],
    ['juice of 1/2 a lime', 'lime', 0.5, null, 'juice'],
    ['juice of a lemon', 'lemon', 1, null, 'juice'],
    ['zest and juice of 1 lemon', 'lemon', 1, null, 'juice'],
    ['lime juice', 'lime', null, null, 'juice'],
    ['lemon zest', 'lemon', null, null, 'zest'],
    ['lime wedges', 'lime', null, 'wedge', null],
    ['garlic cloves', 'garlic', null, 'clove', null],
    ['~2 cups diced cucumbers', 'cucumber', 2, 'cup', null],
    ['1 large avocado - diced', 'avocado', 1, null, null],
    ['cooked brown rice', 'brown rice', null, null, 'cooked'],
  ])('%s', (name, key, quantity, unit, form) => {
    expect(readFood(name)).toMatchObject({ key, quantity, unit, form })
  })

  it('keeps what a part was before it stood for the whole', () => {
    expect(readFood('lemon juice')).toMatchObject({ key: 'lemon', own: 'lemon juice' })
    expect(readFood('Juice of 1 lemon')).toMatchObject({ key: 'lemon', own: 'lemon' })
  })

  it('labels a food without its preparation, as it was written', () => {
    expect(readFood('Finely chopped Cilantro').label).toBe('Cilantro')
    expect(readFood('boneless, skinless chicken thighs')).toMatchObject({ label: 'chicken thighs', fullLabel: 'boneless skinless chicken thighs' })
    expect(readFood('Paper towels').label).toBe('Paper towels')
  })

  it.each(['7 Up', '00 flour', '5 spice powder', '2 percent milk', '2% milk', 'half and half', 'A1', 'Birthday candles', '???', ''])(
    'copes with "%s"', name => {
      expect(readFood(name).key).toBe(foodKey(readFood(name).key))
      expect(readFood(name).quantity).toBeNull()
    })
})

it('gives the same key when a key is read again', () => {
  const keys = [...Object.keys(STORE_SIZES), ...Object.values(SAME_FOOD)]
  expect(keys.map(key => [key, foodKey(key)]).filter(([key, again]) => key !== again)).toEqual([])
})

it('splits salt and pepper, and nothing else', () => {
  expect(splitFoods('Salt and pepper to taste')).toEqual(['Salt', 'pepper'])
  expect(splitFoods('kosher salt & freshly ground black pepper')).toEqual(['kosher salt', 'freshly ground black pepper'])
  expect(splitFoods('salt/pepper')).toEqual(['salt', 'pepper'])
  expect(splitFoods('salt')).toEqual(['salt'])
  expect(splitFoods('half and half')).toEqual(['half and half'])
  expect(splitFoods('peas and carrots')).toEqual(['peas and carrots'])
})

describe('splitFoods', () => {
  it.each<[string, string[]]>([
    ['Salt & pepper', ['Salt', 'pepper']],
    ['fresh cilantro and lime wedges for garnish', ['fresh cilantro', 'lime wedges']],
    ['Avocado, tomatoes, lettuce, red onion and lime for serving', ['Avocado', 'tomatoes', 'lettuce', 'red onion', 'lime']],
    ['half and half', ['half and half']],
    ['macaroni and cheese', ['macaroni and cheese']],
    ['onion, chopped', ['onion, chopped']],
    ['cucumber, peeled, seeded and diced', ['cucumber, peeled, seeded and diced']],
    ['red, yellow and orange bell peppers', ['red, yellow and orange bell peppers']],
  ])('%s', (name, foods) => expect(splitFoods(name)).toEqual(foods))

  it('leaves a name with an amount alone, except salt and pepper', () => {
    expect(splitFoods('carrots and celery', true)).toEqual(['carrots and celery'])
    expect(splitFoods('salt and pepper', true)).toEqual(['salt', 'pepper'])
  })
})

describe('isMaybeSame', () => {
  const ask = (a: string, b: string) => isMaybeSame(foodKey(a), foodKey(b))
  it.each([
    ['onion', 'yellow onion'], ['salt', 'kosher salt'], ['frozen peas', 'peas'], ['sesame oil', 'toasted sesame oil'],
    ['butter', 'unsalted butter'], ['greek yogurt', 'yogurt'], ['bell pepper', 'red bell pepper'],
  ])('asks about %s and %s', (a, b) => {
    expect([ask(a, b), ask(b, a)]).toEqual([true, true])
  })
  it.each([
    ['onion', 'onions'], ['onion', 'green onion'], ['onion', 'red onion'], ['red bell pepper', 'green bell pepper'], ['potato', 'sweet potato'],
    ['paprika', 'smoked paprika'], ['garlic', 'garlic powder'], ['chicken breast', 'chicken thighs'], ['milk', 'coconut milk'],
  ])('does not ask about %s and %s', (a, b) => {
    expect([ask(a, b), ask(b, a)]).toEqual([false, false])
  })
})

it('has sizes for enough foods', () => {
  expect(Object.keys(PRODUCE_SIZES).length).toBeGreaterThanOrEqual(80)
  expect(Object.keys(PACKAGED_SIZES).length).toBeGreaterThanOrEqual(40)
})
