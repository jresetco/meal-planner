import { afterEach, describe, expect, it, vi } from 'vitest'
import { REAL_LIST } from './fixture'
import { outlineFromRoles, parseOutline, readOutline, splitLines, type LineRole } from './parse-lines'

const names = (pasted: string) => parseOutline(pasted).meals.map(m => m.name)
const meal = (sourceLine: string, overrides = {}) => ({ sourceLine, name: sourceLine, hint: null, items: [], ...overrides })

const MISC = [
  'Eggs', 'Bread', 'Pasta', 'Berries', 'Cuties', 'Yogurt', 'Cottage Cheese', 'Frozen Veggies', 'Quinoa',
  'Frozen Sweet Potatoes',
]
const REAL_OUTLINE = {
  meals: [
    meal('Tofu Stir Fry', { items: ['Firm Tofu', 'Sheet pan or stir fry veggies'] }),
    meal('White Chicken Chili', { hint: 'PAPRIKA' }),
    meal('Burgers + fries', { items: ['Red Onion', 'Frozen Fries'] }),
    meal('Sushi Crispy Rice (Salmon) - Paprika', { name: 'Sushi Crispy Rice (Salmon)', hint: 'PAPRIKA' }),
    meal('Salads'),
    meal('Chicken Gyros', {
      items: ['Pita', 'Tzatziki', 'Pickeld onions', 'Cucumbers', 'Chicken', 'Humus', 'Lettuce'],
    }),
    meal('1-pan dumpling bake (Youtube)', { name: '1-pan dumpling bake', hint: 'WEB', items: ['Frozen dumplins'] }),
    meal('Soba Noodles (Paprika?)', { name: 'Soba Noodles', hint: 'PAPRIKA' }),
  ],
  looseItems: MISC.map(name => ({ name, group: 'Misc Items' })),
  storeItems: [{ name: 'Frozen Veggies', store: 'Costco' }],
}

afterEach(() => vi.restoreAllMocks())

describe('parseOutline with one name per line', () => {
  it('returns one meal per non-blank line, in order', () => {
    expect(names('Tacos\n\n   \r\nChili\rSoup')).toEqual(['Tacos', 'Chili', 'Soup'])
    expect(parseOutline('Tacos\nChili')).toEqual({ meals: [meal('Tacos'), meal('Chili')], looseItems: [], storeItems: [] })
  })

  it.each([
    ['- Tacos'], ['* Tacos'], ['• Tacos'], ['– Tacos'], ['-Tacos'], ['1. Tacos'], ['12) Tacos'],
    ['(3) Tacos'], ['1.Tacos'], ['- [ ] Tacos'], ['[x] Tacos'], ['☐ Tacos'], ['  - 2. Tacos  '],
  ])('strips the marker from %j', line => {
    expect(names(line)).toEqual(['Tacos'])
  })

  it.each([
    ['3 bean chili'], ['1.5 lb roast'], ['7-layer dip'], ['Mac & cheese'], ['salmon, rice, broccoli'],
    ['Burgers + fries'], ['Pad Thai - Weeknight'], ['Chicken (smoked paprika)'], ['Other'], ['Paprika Chicken'],
    ['https://example.com/a,b'],
  ])('keeps %j unchanged', line => expect(parseOutline(line).meals).toEqual([meal(line)]))

  it('keeps the original text for display', () => {
    expect(parseOutline('  - 1.  Salmon,  rice ').meals)
      .toEqual([meal('- 1.  Salmon,  rice', { name: 'Salmon, rice' })])
  })

  it('drops lines that are only markers, and handles empty input', () => {
    expect(names('-\n•\n---\n1.')).toEqual([])
    expect(names('')).toEqual([])
  })

  it('reads a list bulleted at one level as meals', () => {
    expect(names('- Tacos\n- Chili\n* Soup')).toEqual(['Tacos', 'Chili', 'Soup'])
    expect(names('\t- Tacos\n\t- Chili')).toEqual(['Tacos', 'Chili'])
  })
})

describe('parseOutline with items', () => {
  it('reads the real list', () => expect(parseOutline(REAL_LIST)).toEqual(REAL_OUTLINE))

  it.each([
    ['indented lines', 'Tacos\n  beef\n    salsa\nChili'],
    ['dashes under a plain line', 'Tacos\n- beef\n- salsa\nChili'],
    ['dashes under a numbered line', '1. Tacos\n- beef\n- salsa\n2. Chili'],
    ['nested bullets', '- Tacos\n  - beef\n  - salsa\n- Chili'],
    ['a colon', 'Tacos: beef, salsa\nChili'],
    ['a dash on the line', 'Tacos - beef, and salsa\nChili'],
    ['a heading colon', 'Tacos:\n\tbeef\n\tsalsa\nChili'],
  ])('reads %s', (_form, pasted) => {
    expect(parseOutline(pasted).meals.map(m => [m.name, m.items])).toEqual([['Tacos', ['beef', 'salsa']], ['Chili', []]])
  })

  it('does not split inside parentheses, or read a dash list after a blank line as items', () => {
    expect(parseOutline('Tacos: cheese (cheddar, jack), beef').meals[0].items).toEqual(['cheese (cheddar, jack)', 'beef'])
    expect(names('Tacos\n\n- Chili\n- Soup')).toEqual(['Tacos', 'Chili', 'Soup'])
  })
})

describe('source hints', () => {
  it.each([
    ['Chili (Paprika)', 'PAPRIKA'], ['Chili (Paprika?)', 'PAPRIKA'], ['Chili - Paprika', 'PAPRIKA'], ['Chili: paprika', 'PAPRIKA'],
    ['Chili\n\tpaprika', 'PAPRIKA'], ['Chili\n\tfrom Paprika', 'PAPRIKA'], ['Chili\n- Paprika recipe', 'PAPRIKA'],
    ['Chili (Youtube)', 'WEB'], ['Chili (from the web)', 'WEB'], ['Chili (online)', 'WEB'], ['Chili (link?)', 'WEB'],
  ])('reads %j', (pasted, hint) => {
    expect(parseOutline(pasted).meals).toMatchObject([{ name: 'Chili', hint, items: [] }])
  })

  it('goes together with items', () => {
    expect(parseOutline('Chili (web): beans, beef\n\tcumin').meals).toMatchObject([
      { name: 'Chili', hint: 'WEB', items: ['beans', 'beef', 'cumin'] },
    ])
  })
})

describe('group and store headers', () => {
  it('reads groups only when they have items', () => {
    expect(parseOutline('Extras:\n- eggs\n- milk').looseItems)
      .toEqual([{ name: 'eggs', group: 'Extras' }, { name: 'milk', group: 'Extras' }])
    expect(parseOutline('Misc: eggs').looseItems).toEqual([{ name: 'eggs', group: 'Misc' }])
    expect(names('Extras\nTacos')).toEqual(['Extras', 'Tacos'])
  })

  const costco = (...items: string[]) => items.map(name => ({ name, store: 'Costco' }))

  it('takes a store\'s indented items and nothing after them', () => {
    const outline = parseOutline('Costco\n\teggs\n\tmilk\nTacos')
    expect([outline.storeItems, outline.meals.map(m => m.name)]).toEqual([costco('eggs', 'milk'), ['Tacos']])
  })

  it('without indented items takes the lines up to the next blank line or store', () => {
    const outline = parseOutline('costco:\neggs\nmilk\n\nTacos\n\nCostco\nbread\nAsian market\nrice')
    expect(outline.storeItems).toEqual([...costco('eggs', 'milk', 'bread'), { name: 'rice', store: 'Asian Store' }])
    expect(outline.meals.map(m => m.name)).toEqual(['Tacos'])
  })

  it('reads items on the store\'s own line', () => {
    expect(parseOutline('Costco: eggs\nTacos')).toMatchObject({ storeItems: costco('eggs'), meals: [{ name: 'Tacos' }] })
  })
})

describe('AI structuring', () => {
  const role = (line: number, kind: LineRole['kind'], name: string, overrides: Partial<LineRole> = {}): LineRole =>
    ({ line, kind, name, parent: null, hint: null, items: [], ...overrides })
  const pasted = 'Gyros (web)\n  Humus\n\nCostco\nEggs\nMisc\n  Bread'
  const roles = [
    role(1, 'MEAL', 'Gyros', { hint: 'WEB' }), role(2, 'ITEM', 'Hummus', { parent: 1 }),
    role(4, 'HEADER', 'Costco'), role(5, 'ITEM', 'Eggs', { parent: 4 }),
    role(6, 'HEADER', 'Misc'), role(7, 'ITEM', 'Bread', { parent: 6 }),
  ]

  it('is used when it accounts for every line', async () => {
    const aiStructure = vi.fn(async () => roles)
    expect(await readOutline(pasted, aiStructure)).toEqual({
      meals: [meal('Gyros (web)', { name: 'Gyros', hint: 'WEB', items: ['Hummus'] })],
      looseItems: [{ name: 'Bread', group: 'Misc' }],
      storeItems: [{ name: 'Eggs', store: 'Costco' }],
    })
    expect(aiStructure).toHaveBeenCalledWith(splitLines(pasted))
  })

  it.each([
    ['a missing line', roles.slice(1)],
    ['a repeated line', [...roles.slice(1), roles[1]]],
    ['an extra line', [...roles, role(9, 'MEAL', 'Invented')]],
    ['a missing name', [role(1, 'MEAL', ' '), ...roles.slice(1)]],
    ['an unknown parent', [...roles.slice(0, 5), role(7, 'ITEM', 'Bread', { parent: 5 })]],
  ])('falls back to the parser for %s', async (_case, bad) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => outlineFromRoles(splitLines(pasted), bad)).toThrow()
    expect(await readOutline(pasted, async () => bad)).toEqual(parseOutline(pasted))
  })

  it('falls back when the AI fails, and is not asked about a blank paste', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await readOutline('Tacos', async () => { throw new Error('down') })).toEqual(parseOutline('Tacos'))
    const aiStructure = vi.fn()
    expect((await readOutline(' \n', aiStructure)).meals).toEqual([])
    expect(aiStructure).not.toHaveBeenCalled()
  })
})
