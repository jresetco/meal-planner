import { describe, expect, it } from 'vitest'
import { describeSkipped, findLineProblem, ingredientLines, sortNew, type NewIngredient } from './ingredient-lines'

describe('ingredientLines', () => {
  it('takes one ingredient per line, without markers and blank lines', () => {
    expect(ingredientLines([
      '- 2 lb chicken thighs', '• 1 cucumber, diced', '* salt', '1. red onion', '2) limes', '(3) rice', '[ ] pita', '☐ feta',
      '– dill', '■ mint', '', '   ', '\t2\tcups\tflour', '\u00a0\u200blettuce', '**1 tsp** cumin', '-',
    ].join('\n'))).toEqual([
      '2 lb chicken thighs', '1 cucumber, diced', 'salt', 'red onion', 'limes', 'rice', 'pita', 'feta',
      'dill', 'mint', '2 cups flour', 'lettuce', '1 tsp cumin',
    ])
  })

  it('reads the line breaks of every system', () => {
    expect(ingredientLines('a\r\nb\rc\u2028d')).toEqual(['a', 'b', 'c', 'd'])
  })

  it('keeps numbers that are no numbering', () => {
    const lines = ['3 limes', '1.5 lb beef', '7 Up', '2% milk', '00 flour', '1/2 onion', '½ cup rice']
    expect(ingredientLines(lines.join('\n'))).toEqual(lines)
  })

  it('skips headings', () => {
    expect(ingredientLines('Ingredients\nSauce:\n**For the salad:**\n## Topping\nFor the marinade\nsoy sauce\nDip: hummus'))
      .toEqual(['soy sauce', 'Dip: hummus'])
  })
})

describe('findLineProblem', () => {
  it('allows up to 100 at a time and 200 in a meal', () => {
    expect(findLineProblem(Array(100).fill('rice'), 100)).toBeNull()
    expect(findLineProblem(Array(101).fill('rice'), 0)).toMatch(/101 ingredients.*up to 100/)
    expect(findLineProblem(['rice'], 200)).toMatch(/up to 200/)
    expect(findLineProblem(['rice', 'x'.repeat(501)], 0)).toMatch(/too long/)
  })
})

describe('sortNew', () => {
  const ing = (name: string, quantity: number | null = null, unit: string | null = null): NewIngredient =>
    ({ name, quantity, unit, optional: false, line: name })
  const names = (list: NewIngredient[]) => list.map(item => item.name)

  it('leaves out what is there, in any spelling the ticks treat as one', () => {
    const sorted = sortNew(
      [ing('Limes', 3), ing('pita'), ing('Onion'), ing('cucumber (diced)', 1)],
      [{ name: 'lime', included: true }, { name: 'onions', included: false }, { name: 'cucumber' }]
    )
    expect(names(sorted.added)).toEqual(['pita'])
    expect(describeSkipped(sorted)).toBe(
      '1 ingredient added. Left out, already in this meal: Limes and cucumber (diced). ' +
      'Left out, already here but unticked: Onion. Tick what you want to buy.'
    )
  })

  it('keeps an ingredient needed twice, but not the same line twice', () => {
    const sorted = sortNew([ing('butter', 1, 'tbsp'), ing('butter', 2, 'tbsp'), ing('Butter', 1, 'tbsp')], [])
    expect(sorted.added.map(item => item.quantity)).toEqual([1, 2])
    expect(sorted.repeated).toEqual(['Butter'])
  })

  it('says nothing when all were added, and shortens a long list', () => {
    expect(describeSkipped(sortNew([ing('pita')], []))).toBeNull()
    const many = ['a', 'b', 'c', 'd', 'e', 'f'].map(name => ing(name))
    expect(describeSkipped(sortNew(many, many))).toBe('Left out, already in this meal: a, b, c, d and 2 more.')
  })
})
