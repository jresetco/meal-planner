import { describe, expect, it } from 'vitest'
import { moveEntry } from './move'

describe('moveEntry', () => {
  const list = ['a', 'b', 'c', 'd']

  it('moves an entry up, down and over several places', () => {
    expect(moveEntry(list, 1, 0)).toEqual(['b', 'a', 'c', 'd'])
    expect(moveEntry(list, 1, 2)).toEqual(['a', 'c', 'b', 'd'])
    expect(moveEntry(list, 0, 3)).toEqual(['b', 'c', 'd', 'a'])
  })

  it('changes nothing outside the list', () => {
    expect(moveEntry(list, 0, -1)).toBe(list)
    expect(moveEntry(list, 3, 4)).toBe(list)
  })
})
