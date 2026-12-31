import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchRecipePage, parseRecipeFromHtml } from './recipe-page'
import { safeFetchText } from './safe-fetch'

vi.mock('./safe-fetch', async (original) => ({ ...(await original<object>()), safeFetchText: vi.fn() }))
afterEach(() => vi.resetAllMocks())

const PAGE = 'https://cook.example/recipes/toast'
const ld = (json: string) => `<script type="application/ld+json">${json}</script>`
const recipe = (extra: object = {}) => ({ '@type': 'Recipe', name: 'Toast', recipeIngredient: ['bread', 'butter'], ...extra })
const parse = (extra: object) => parseRecipeFromHtml(ld(JSON.stringify(recipe(extra))), PAGE)!

describe('parseRecipeFromHtml', () => {
  it('reads every field', () => {
    expect(
      parse({
        name: 'Toast &amp; <b>Jam</b>',
        recipeIngredient: ['1&#189; slices bread', '2 tbsp jam &#x2013; <em>any</em>', ' '],
        recipeInstructions: [{ '@type': 'HowToStep', text: 'Toast it.' }],
        recipeYield: ['2', '2 slices'],
        prepTime: 'PT5M',
        cookTime: 'PT1H10M',
        totalTime: 'P0DT75M',
        description: '<p>Quick.</p>',
        image: { '@type': 'ImageObject', url: '/img/toast.jpg' },
        nutrition: { calories: '420 kcal', proteinContent: 12 },
      }),
    ).toEqual({
      name: 'Toast & Jam',
      ingredients: ['1½ slices bread', '2 tbsp jam – any'],
      directions: ['Toast it.'],
      servings: '2 slices',
      prepTime: '5 min',
      cookTime: '1 hr 10 min',
      totalTime: '1 hr 15 min',
      description: 'Quick.',
      nutrition: 'Calories: 420 kcal\nProtein: 12 g',
      imageUrl: 'https://cook.example/img/toast.jpg',
    })
  })

  it.each([
    ['@graph', JSON.stringify({ '@graph': [{ '@type': 'WebPage' }, recipe()] })],
    ['top-level array', JSON.stringify([recipe()])],
    ['mainEntity', JSON.stringify({ '@type': 'WebPage', mainEntity: recipe() })],
    ['type array', JSON.stringify(recipe({ '@type': ['Thing', 'Recipe'] }))],
    ['comment wrapper', `<!--\n${JSON.stringify(recipe())}\n-->`],
    ['CDATA wrapper', `<![CDATA[\n${JSON.stringify(recipe())}\n]]>`],
    ['commented CDATA', `//<![CDATA[\n${JSON.stringify(recipe())}\n//]]>`],
    ['control characters', '{"@type":"Recipe",\u0001"name":"To\tast","recipeIngredient":["bread","butter"]}'],
  ])('handles %s', (_label, json) => {
    expect(parseRecipeFromHtml(ld(json), PAGE)?.ingredients).toEqual(['bread', 'butter'])
  })

  it('skips an invalid block', () => {
    const html = ld('{ nope') + ld(JSON.stringify(recipe()))
    expect(parseRecipeFromHtml(html, PAGE)?.name).toBe('Toast')
  })

  it('picks the recipe with most ingredients', () => {
    const html = ld(JSON.stringify([recipe(), recipe({ name: 'Big', recipeIngredient: ['a', 'b', 'c'] })]))
    expect(parseRecipeFromHtml(html, PAGE)?.name).toBe('Big')
  })

  it.each([
    ['string', 'Slice.\nToast.', ['Slice.', 'Toast.']],
    ['markup string', '<ol><li>Slice.</li><li>Toast.</li></ol>', ['Slice.', 'Toast.']],
    ['string array', ['Slice.', 'Toast.'], ['Slice.', 'Toast.']],
    [
      'sections',
      [{ '@type': 'HowToSection', name: 'Prep', itemListElement: [{ '@type': 'HowToStep', text: 'Slice.' }] }],
      ['Prep:', 'Slice.'],
    ],
  ])('reads %s instructions', (_label, recipeInstructions, expected) => {
    expect(parse({ recipeInstructions }).directions).toEqual(expected)
  })

  it('accepts numeric yields and image arrays', () => {
    const result = parse({ recipeYield: 4, image: ['../a.jpg', 'b.jpg'] })
    expect(result.servings).toBe('4')
    expect(result.imageUrl).toBe('https://cook.example/a.jpg')
  })

  it('returns null without ingredients', () => {
    expect(parseRecipeFromHtml(ld(JSON.stringify(recipe({ recipeIngredient: [] }))), PAGE)).toBeNull()
    expect(parseRecipeFromHtml('<p>hello</p>', PAGE)).toBeNull()
  })

  it('falls back to microdata', () => {
    const html = `<div itemscope itemtype="https://schema.org/Recipe"><h1 itemprop="name">Eggs</h1>
      <ul><li itemprop="recipeIngredient"><span>2</span> eggs</li><li itemprop='ingredients'>salt</li></ul>
      <meta itemprop="cookTime" content="PT8M"><div itemprop="recipeInstructions"><p>Boil.</p><p>Peel.</p></div></div>`
    expect(parseRecipeFromHtml(html, PAGE)).toMatchObject({
      name: 'Eggs',
      ingredients: ['2 eggs', 'salt'],
      directions: ['Boil.', 'Peel.'],
      cookTime: '8 min',
    })
  })

  it('stays fast on hostile markup', () => {
    const started = Date.now()
    parseRecipeFromHtml('<a '.repeat(100_000) + ' itemprop="ingredients"'.repeat(20_000), PAGE)
    parseRecipeFromHtml('<li itemprop="ingredients">x'.repeat(3000) + '<script '.repeat(50_000), PAGE)
    parseRecipeFromHtml('<' + 'a-'.repeat(2_500_000), PAGE)
    expect(Date.now() - started).toBeLessThan(3000)
  })

  it('reads nested instruction elements once and keeps the result small', () => {
    const ingredient = '<li itemprop="ingredients">egg</li>'
    const nested = parseRecipeFromHtml(
      `${ingredient}<div itemprop="recipeInstructions"><p itemprop="recipeInstructions">Boil.</p></div><p itemprop="recipeInstructions">Peel.</p>`,
      PAGE,
    )
    expect(nested?.directions).toEqual(['Boil.', 'Peel.'])

    const started = Date.now()
    const huge = parseRecipeFromHtml(ingredient.repeat(5000) + '<div itemprop="recipeInstructions">step '.repeat(100_000), PAGE)!
    expect(huge.ingredients).toHaveLength(200)
    expect(huge.directions.join('').length).toBeLessThanOrEqual(50_000)
    expect(Date.now() - started).toBeLessThan(3000)
  })

  it('splits an ingredient list given as one string', () => {
    expect(parse({ recipeIngredient: '1 egg\n2 cups flour' }).ingredients).toEqual(['1 egg', '2 cups flour'])
  })
})

describe('fetchRecipePage', () => {
  const reply = (body: string, status = 200) =>
    vi.mocked(safeFetchText).mockResolvedValue({ url: `${PAGE}/final`, status, contentType: 'text/html', body })

  it('returns the recipe and final URL', async () => {
    reply(ld(JSON.stringify(recipe())))
    await expect(fetchRecipePage(PAGE)).resolves.toMatchObject({ url: `${PAGE}/final`, recipe: { name: 'Toast' } })
  })

  it('returns null for a link page without following its links', async () => {
    reply('<a href="/recipes/toast-full">recipe</a>')
    await expect(fetchRecipePage(PAGE)).resolves.toBeNull()
    expect(safeFetchText).toHaveBeenCalledTimes(1)
  })

  it('throws on an HTTP error', async () => {
    reply('blocked', 403)
    await expect(fetchRecipePage(PAGE)).rejects.toThrow('HTTP 403')
  })
})

describe('ingredient groups', () => {
  const list = ['1 tbsp sesame oil', '2 cups rice', '1/4 cup sesame oil', '1 tsp ginger']
  const data = ld(JSON.stringify(recipe({ recipeIngredient: list })))
  const li = (text: string) => `<li class="i"><span>${text}</span></li>`
  const ingredients = (body: string) => parseRecipeFromHtml(`<ul>${li('Home')}${li('About')}</ul><h2>Toast</h2>${body}${data}`, PAGE)!.ingredients
  const items = [li('1 tablespoon <a href="/x">sesame oil</a>'), li('2 cups rice (day old)'), li('¼ cup sesame oil'), li('1 teaspoon ginger')]

  it('copies the headings from the page', () => {
    expect(ingredients(`<h3>Ingredients <button>2x</button></h3><h4>crispy rice</h4><ul>${items[0]}${items[1]}</ul><h4>Dressing:</h4><ul>${items[2]}${items[3]}</ul>`))
      .toEqual(['Crispy rice:', list[0], list[1], 'Dressing:', list[2], list[3]])
  })

  it('leaves a first group without a name alone', () => {
    expect(ingredients(`<h3>Ingredients</h3><ul>${items[0]}${items[1]}</ul><h4>Dressing</h4><ul>${items[2]}${items[3]}</ul>`))
      .toEqual([list[0], list[1], 'Dressing:', list[2], list[3]])
  })

  it.each([
    ['there are no groups', `<h3>Shopping</h3><ul>${items.join('')}</ul>`],
    ['the page lists something else', `<h4>A</h4><ul>${li('beef')}${li('pork')}</ul><h4>B</h4><ul>${li('fish')}${li('eggs')}</ul>`],
    ['the page has no list', '<p>none</p>'],
  ])('changes nothing when %s', (_label, body) => {
    expect(ingredients(body)).toEqual(list)
  })

  it('stays fast on a crafted page', () => {
    const started = Date.now()
    const same = Array.from({ length: 200 }, () => 'rice')
    parseRecipeFromHtml(ld(JSON.stringify(recipe({ recipeIngredient: [...same, 'beef'] }))) + '<li>rice<h4>'.repeat(100_000), PAGE)
    expect(Date.now() - started).toBeLessThan(3000)
  })

  it('adds a missing space between sentences', () => {
    expect(parse({ recipeInstructions: 'Add salt and nutmeg.Add garlic. Bake at 1.5 bar.' }).directions).toEqual(['Add salt and nutmeg. Add garlic. Bake at 1.5 bar.'])
  })
})

it('adds up the total time only when the page gives both parts and no total', () => {
  expect(parse({ prepTime: 'PT10M', cookTime: 'PT1H30M' }).totalTime).toBe('1 hr 40 min')
  expect(parse({ prepTime: 'PT10M', cookTime: 'PT30M', totalTime: 'PT2H' }).totalTime).toBe('2 hr')
  expect(parse({ cookTime: 'PT30M' }).totalTime).toBe('')
  expect(parse({ prepTime: 'a while', cookTime: 'PT30M' }).totalTime).toBe('')
})
