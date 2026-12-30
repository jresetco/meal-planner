import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { contentHash, normalizeIngredients, NORMALIZER_VERSION, parseIngredientLine, withLines } from './ingredients'
import type { NormalizedIngredient } from './types'

const parse = (line: string) => {
  const ing = parseIngredientLine(line)
  return ing && [ing.quantity, ing.unit, ing.name]
}

afterEach(() => vi.restoreAllMocks())

describe('parseIngredientLine', () => {
  it.each<[string, number | null, string | null, string]>([
    // amounts
    ['2 cups flour', 2, 'cup', 'flour'],
    ['1/2 cup milk', 0.5, 'cup', 'milk'],
    ['1 1/2 cups sugar', 1.5, 'cup', 'sugar'],
    ['1-1/2 cups sugar', 1.5, 'cup', 'sugar'],
    ['½ tsp salt', 0.5, 'tsp', 'salt'],
    ['1½ tsp salt', 1.5, 'tsp', 'salt'],
    ['1 ½ tsp salt', 1.5, 'tsp', 'salt'],
    ['1⁄4 cup oil', 0.25, 'cup', 'oil'],
    ['0.5 lb beef', 0.5, 'lb', 'beef'],
    ['.5 lb beef', 0.5, 'lb', 'beef'],
    ['1,000 g potatoes', 1000, 'g', 'potatoes'],
    ['2-3 carrots', 3, null, 'carrots'],
    ['2 to 3 carrots', 3, null, 'carrots'],
    ['1/2 - 1 cup broth', 1, 'cup', 'broth'],
    ['1 dozen eggs', 12, null, 'eggs'],
    // units
    ['200g spinach', 200, 'g', 'spinach'],
    ['1 lb. ground beef', 1, 'lb', 'ground beef'],
    ['2 T butter', 2, 'tbsp', 'butter'],
    ['2 t butter', 2, 'tsp', 'butter'],
    ['4 fl oz cream', 4, 'fl oz', 'cream'],
    ['3 cloves garlic, minced', 3, 'clove', 'garlic'],
    ['3 garlic cloves, minced', 3, 'clove', 'garlic'],
    ['1 bunch of cilantro', 1, 'bunch', 'cilantro'],
    ['a pinch of salt', 1, 'pinch', 'salt'],
    ['Pinch of salt', 1, 'pinch', 'salt'],
    ['5 cloves', 5, null, 'cloves'],
    // two amounts
    ['1 cup plus 2 tbsp sugar', 1.125, 'cup', 'sugar'],
    ['1 cup + 2 tbsp sugar', 1.125, 'cup', 'sugar'],
    ['2 lb. 3 oz. beef', 2, 'lb', 'beef'],
    ['1 cup / 240ml milk', 1, 'cup', 'milk'],
    // package sizes
    ['1 (14.5 oz) can diced tomatoes', 1, 'can', 'diced tomatoes'],
    ['2 14-oz cans black beans', 2, 'can', 'black beans'],
    ['14 oz can tomatoes', 1, 'can', 'tomatoes'],
    ['1-inch piece ginger', 1, 'knob', 'ginger'],
    ['1- inch of ginger chopped', 1, 'knob', 'ginger chopped'],
    ['2 inches ginger', 2, 'knob', 'ginger'],
    ['2 (1-inch) pieces fresh ginger, sliced', 2, 'knob', 'fresh ginger'],
    ['1/2 inch piece of peeled ginger', 0.5, 'knob', 'peeled ginger'],
    ['3 inch cinnamon stick', 3, null, 'inch cinnamon stick'],
    ['2, 15 oz cans cut green beans, drained', 2, 'can', 'cut green beans'],
    ['Two 6-ounce cans white meat tuna packed in water, drained', 2, 'can', 'white meat tuna packed in water'],
    ['4mini or 1 large, thin-skinned cucumber, thinly sliced', 4, null, 'thin-skinned cucumber'],
    ['Heaping ¼ cup kimchi*, (see note)', 0.25, 'cup', 'kimchi'],
    ['20 cranks black pepper', 20, 'dash', 'black pepper'],
    ['1 teaspoon kosher salt or to taste', 1, 'tsp', 'kosher salt'],
    ['2 x 400g tins tomatoes', 2, 'can', 'tomatoes'],
    // names
    ['2 large eggs', 2, null, 'eggs'],
    ['1 onion, diced', 1, null, 'onion'],
    ['2 green onions - sliced', 2, null, 'green onions'],
    ['1 cup (240 ml) milk', 1, 'cup', 'milk'],
    ['1 lb boneless, skinless chicken thighs, cubed', 1, 'lb', 'boneless skinless chicken thighs'],
    ['Salt to taste', null, null, 'Salt'],
    ['cilantro for garnish', null, null, 'cilantro'],
    ['• 2 lemons', 2, null, 'lemons'],
    ['large tortillas', null, null, 'large tortillas'],
    // about, words and loose amounts
    ['~2 cups diced cucumbers', 2, 'cup', 'diced cucumbers'],
    ['~.35 ounce yeast', 0.35, 'oz', 'yeast'],
    ['about 3 carrots', 3, null, 'carrots'],
    ['Two cloves garlic', 2, 'clove', 'garlic'],
    ['Dash nutmeg', 1, 'dash', 'nutmeg'],
    ['drizzle olive oil', 1, 'drizzle', 'olive oil'],
    ['scant tablespoon honey', 1, 'tbsp', 'honey'],
    ['4 6-ounce cod fillets', 4, null, 'cod fillets'],
    ['1.5 lbs 3 large turnips', 1.5, 'lb', 'turnips'],
    // numbers that belong to the name
    ['7 Up', null, null, '7 Up'],
    ['00 flour', null, null, '00 flour'],
    ['5 spice powder', null, null, '5 spice powder'],
    ['2 percent milk', null, null, '2 percent milk'],
    ['2% milk', null, null, '2% milk'],
    ['80/20 ground beef', null, null, '80/20 ground beef'],
    ['1 tsp 5 spice powder', 1, 'tsp', '5 spice powder'],
    ['2 cups 00 flour', 2, 'cup', '00 flour'],
    ['1 cup 2 percent milk', 1, 'cup', '2 percent milk'],
  ])('parses %j', (line, quantity, unit, name) => {
    expect(parse(line)).toEqual([quantity, unit, name])
  })

  it.each([
    'Please note that the patties need 30 minutes.', 'To Make the Patties', '1x 2x 3x', 'Note: use ripe ones',
    'Add ½ lb ground beef, ¼ lb ground pork, and the other half of the onion to a large bowl.',
  ])('finds nothing to buy in %j', line => {
    expect(parseIngredientLine(line)).toBeNull()
  })

  it.each([
    ['1 avocado (optional)', 'avocado'],
    ['1 avocado, optional', 'avocado'],
    ['Optional: 1 avocado', 'avocado'],
  ])('detects the optional ingredient in %j', (line, name) => {
    expect(parseIngredientLine(line)).toMatchObject({ name, quantity: 1, optional: true })
  })

  it('assigns the store section', () => {
    expect(parseIngredientLine('2 carrots')).toMatchObject({ section: 'PRODUCE', optional: false })
  })

  it.each([[''], ['  '], ['For the sauce:'], ['For the marinade'], ['FOR THE SAUCE'], ['---']])('returns null for %j', line => {
    expect(parseIngredientLine(line)).toBeNull()
  })
})

describe('parseIngredientLine, wordings found in real recipes', () => {
  it.each<[string, number | null, string | null, string]>([
    ['15 oz black beans drained and rinsed, one can', 1, 'can', 'black beans drained and rinsed'],
    ['15 oz crushed pineapple 2 cans', 2, 'can', 'crushed pineapple'],
    ['14 ounces diced tomatoes', 1, 'can', 'diced tomatoes'],
    ['12 ounces diced tomatoes', 12, 'oz', 'diced tomatoes'],
    ['50gm/1.8oz smoked trout', 50, 'g', 'smoked trout'],
    ['4 cod fillets 6 ounces each', 4, null, 'cod fillets'],
    ['2 cups short-grain rice optional arborio', 2, 'cup', 'short-grain rice'],
    ['¼ cup reduced sodium, gluten-free tamari', 0.25, 'cup', 'reduced sodium gluten-free tamari'],
    ['red, yellow and orange bell peppers', null, null, 'red yellow and orange bell peppers'],
    ['2 cups peas, frozen', 2, 'cup', 'frozen peas'],
    ['Optional toppings: avocado, sour cream, and lime wedges', null, null, 'avocado, sour cream, and lime wedges'],
  ])('%s', (line, quantity, unit, name) => {
    expect(parseIngredientLine(line)).toMatchObject({ quantity, unit, name })
  })

  it.each(['Topping ideas', 'Soup ingredients', 'This is all you need for the dip'])('leaves out "%s"', line => {
    expect(parseIngredientLine(line)).toBeNull()
  })

  it('takes the section from the food, not from the remarks', () => {
    expect(parseIngredientLine('1 tbsp cornstarch dissolved in 3 tbsp water')?.section).toBe('PANTRY')
  })
})

describe('withLines', () => {
  const ingredient = (name: string, quantity: number | null = null, unit: string | null = null): NormalizedIngredient =>
    ({ name, quantity, unit, section: 'OTHER', optional: false })
  const raw = (...lines: string[]) => lines.map(name => ({ name }))

  it('gives every ingredient its own line, also when the AI worded it differently', () => {
    const lines = raw('Sauce:', '1 (28 oz) can crushed tomatoes', '2 cloves garlic, minced', '3 scallions, sliced')
    expect(withLines([ingredient('crushed tomatoes', 1, 'can'), ingredient('garlic', 2, 'clove'), ingredient('green onions', 3)], lines))
      .toMatchObject([
        { line: '1 (28 oz) can crushed tomatoes', packageOz: 28 }, { line: '2 cloves garlic, minced' }, { line: '3 scallions, sliced' },
      ])
  })

  it('uses each line once, and leaves an ingredient without a line when none fits', () => {
    const result = withLines([ingredient('garlic'), ingredient('garlic'), ingredient('garlic'), ingredient('basil')], raw('1 clove garlic', '2 cloves garlic'))
    expect(result.map(item => item.line)).toEqual(['1 clove garlic', '2 cloves garlic', undefined, undefined])
  })

  it('has no lines for structured ingredients', () => {
    expect(withLines([ingredient('rice', 1, 'cup')], [{ name: 'rice', quantity: 1, unit: 'cup' }])[0].line).toBeUndefined()
  })
})

describe('normalizeIngredients', () => {
  const carrots: NormalizedIngredient = { name: 'carrots', quantity: 9, unit: 'pounds', section: 'PRODUCE', optional: false }

  it('parses raw Paprika lines and drops headings', async () => {
    const { ingredients: result } = await normalizeIngredients([{ name: 'Soup:' }, { name: '2 carrots, sliced' }])
    expect(result).toEqual([{ name: 'carrots', quantity: 2, unit: null, section: 'PRODUCE', optional: false }])
  })

  it('reads structured entries, including text amounts and the optional flag', async () => {
    const { ingredients: result } = await normalizeIngredients([
      { name: 'Flour', quantity: 2, unit: 'Cups' },
      { name: 'Milk (optional)', quantity: '1 1/2', unit: 'cups' },
      { name: 'Basil', quantity: 1, unit: '', optional: true },
      { name: 'Salt', quantity: null, unit: null },
    ])
    expect(result.map(i => [i.quantity, i.unit, i.name, i.optional])).toEqual([
      [2, 'cup', 'Flour', false],
      [1.5, 'cup', 'Milk', true],
      [1, null, 'Basil', true],
      [null, null, 'Salt', false],
    ])
  })

  it('drops the title of the lines below it, but keeps a sauce to buy', async () => {
    const names = async (...lines: string[]) => (await normalizeIngredients(lines)).ingredients.map(({ name }) => name)
    expect(await names('SAUCE', '2 tbsp soy sauce', '**Stir fry**', '1 lb beef')).toEqual(['soy sauce', 'beef'])
    expect(await names('chicken', 'salad', 'sauce', 'rice')).toEqual(['chicken', 'salad', 'sauce', 'rice'])
  })

  it('ignores malformed data', async () => {
    expect((await normalizeIngredients(null)).ingredients).toEqual([])
    expect((await normalizeIngredients([null, 3, {}, { name: 5 }, '1 egg'])).ingredients).toHaveLength(1)
  })

  it('uses the AI result for raw lines, with canonical units', async () => {
    const aiNormalize = vi.fn(async () => [carrots])
    expect(await normalizeIngredients([{ name: 'Soup:' }, { name: '2 carrots' }], { aiNormalize }))
      .toEqual({ ingredients: [{ ...carrots, unit: 'lb' }], source: 'ai', cacheable: true })
    expect(aiNormalize).toHaveBeenCalledWith(['2 carrots'])
  })

  it('does not send structured recipes to the AI', async () => {
    const aiNormalize = vi.fn(async () => [carrots])
    const result = await normalizeIngredients([{ name: 'Flour', quantity: 2, unit: 'cup' }, { name: 'Salt' }], { aiNormalize })
    expect(result).toMatchObject({ source: 'parser', cacheable: true })
    expect(aiNormalize).not.toHaveBeenCalled()
  })

  it.each<[string, () => Promise<NormalizedIngredient[]>]>([
    ['fails', async () => { throw new Error('down') }],
    ['drops an ingredient', async () => []],
    ['returns an empty name', async () => [{ ...carrots, name: ' ' }]],
  ])('falls back to the parser when the AI %s', async (_case, aiNormalize) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await normalizeIngredients([{ name: '2 carrots' }], { aiNormalize })
    expect(result).toMatchObject({
      ingredients: [{ name: 'carrots', quantity: 2, unit: null }], source: 'parser', cacheable: false,
    })
  })
})

describe('contentHash', () => {
  it('depends on the normalizer version', () => {
    const hashAt = (version: number) => createHash('sha256').update(JSON.stringify([version, ['1 egg']])).digest('hex')
    expect(contentHash(['1 egg'])).toBe(hashAt(NORMALIZER_VERSION))
    expect(contentHash(['1 egg'])).not.toBe(hashAt(NORMALIZER_VERSION + 1))
  })

  it('ignores key order but not values or line order', () => {
    const hash = contentHash([{ name: 'a', unit: 'cup' }, { name: 'b' }])
    expect(contentHash([{ unit: 'cup', name: 'a' }, { name: 'b' }])).toBe(hash)
    expect(contentHash([{ name: 'b' }, { name: 'a', unit: 'cup' }])).not.toBe(hash)
    expect(contentHash([{ name: 'a', unit: 'tbsp' }, { name: 'b' }])).not.toBe(hash)
  })
})
