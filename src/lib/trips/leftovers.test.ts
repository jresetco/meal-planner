import { describe, expect, it } from 'vitest'
import { findLeftovers, matchAnswers, splitByUniversal, type LeftoverAnswer, type LeftoverRow } from './leftovers'

const row = (id: string, fields: Partial<LeftoverRow> = {}): LeftoverRow => ({
  id, name: id, quantity: 1, unit: null, origin: 'RECIPE', universalItemId: null, mergedIntoId: null,
  isChecked: false, isHidden: false, isStaple: false, stockCheck: 'NONE', needsMore: false, noLongerNeeded: false, ...fields,
})
const ids = (rows: LeftoverRow[]) => findLeftovers(rows).map(({ item }) => item.id)

describe('findLeftovers', () => {
  it('takes what the list shows as not bought, with the stock checks last', () => {
    expect(ids([
      row('paprika', { stockCheck: 'PENDING' }),
      row('rice'),
      row('bought', { isChecked: true }),
      row('hidden', { isHidden: true }),
      row('salt', { isStaple: true }),
      row('have', { stockCheck: 'HAVE' }),
      row('have too little', { stockCheck: 'HAVE', needsMore: true }),
      row('need', { stockCheck: 'NEED' }),
      row('no longer needed', { noLongerNeeded: true }),
    ])).toEqual(['rice', 'need', 'paprika', 'have too little'])
  })

  it('takes rows merged by hand as one', () => {
    const [leftover, ...others] = findLeftovers([row('b', { mergedIntoId: 'a' }), row('a'), row('c', { mergedIntoId: 'b' })])
    expect(others).toEqual([])
    expect(leftover.item.id).toBe('a')
    expect(leftover.merged.map(({ id }) => id)).toEqual(['b', 'c'])
  })

  it.each<[string, Partial<LeftoverRow>, string]>([
    ['a recipe item', {}, 'LEAVE_OFF'],
    ['a recurring buy', { origin: 'RECURRING' }, 'LEAVE_OFF'],
    ['a typed item', { origin: 'MANUAL' }, 'UNIVERSAL'],
    ['a universal item', { origin: 'UNIVERSAL', universalItemId: 'u' }, 'KEEP'],
    ['a stock check', { stockCheck: 'PENDING' }, 'LEAVE_OFF'],
  ])('suggests for %s', (_, fields, preset) => {
    const [leftover] = findLeftovers([row('a', fields)])
    expect(leftover.preset).toBe(preset)
    expect(leftover.choices).toContain(preset)
    expect(leftover.choices.includes('KEEP')).toBe(preset === 'KEEP')
  })

  it('a universal item inside a merged row decides, and what else is in it is known', () => {
    const [leftover] = findLeftovers([row('a'), row('b', { mergedIntoId: 'a', universalItemId: 'u' })])
    expect(leftover).toMatchObject({ preset: 'KEEP', choices: ['KEEP', 'BOUGHT'] })
    const { kept, dropped } = splitByUniversal(leftover)
    expect([kept, dropped].map(rows => rows.map(({ id }) => id))).toEqual([['b'], ['a']])
  })
})

describe('matchAnswers', () => {
  const leftovers = findLeftovers([row('a', { unit: 'cups' }), row('b', { universalItemId: 'u' })])
  const answer = (itemId: string, fields: Partial<LeftoverAnswer> = {}): LeftoverAnswer =>
    ({ itemId, choice: 'BOUGHT', name: itemId, quantity: 1, unit: null, ...fields })
  const a = answer('a', { unit: 'cup' })

  it('pairs each leftover with its answer, in any order', () => {
    expect(matchAnswers(leftovers, [answer('b'), a])?.map(pair => [pair.leftover.item.id, pair.answer.itemId]))
      .toEqual([['a', 'a'], ['b', 'b']])
    expect(matchAnswers([], [])).toEqual([])
  })

  it.each<[string, LeftoverAnswer[]]>([
    ['one is missing', [a]],
    ['one is too many', [a, answer('b'), answer('c')]],
    ['one is there twice', [a, a]],
    ['a name changed', [a, answer('b', { name: 'B' })]],
    ['an amount changed', [a, answer('b', { quantity: 2 })]],
    ['a unit changed', [answer('a', { unit: 'oz' }), answer('b')]],
    ['the item can\'t have the choice', [a, answer('b', { choice: 'STAPLE' })]],
  ])('refuses when %s', (_, answers) => {
    expect(matchAnswers(leftovers, answers)).toBeNull()
  })
})
