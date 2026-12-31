import { describe, expect, it } from 'vitest'
import { dropIndex, edgeScroll, makeRoom } from './drag'

describe('dropIndex', () => {
  // The third row is taller than the others.
  const rows = [{ top: 0, height: 50 }, { top: 50, height: 50 }, { top: 100, height: 80 }, { top: 180, height: 50 }]

  it.each([
    [0, 0, 0], [0, 24, 0], [0, 26, 1], [0, 89, 1], [0, 91, 2], [0, 180, 3],
    [3, 0, 3], [3, -39, 3], [3, -41, 2], [3, -106, 1], [3, -180, 0],
    [2, -24, 2], [2, -26, 1], [2, 26, 3],
  ])('row %i dropped %i pixels away lands at %i', (from, offset, to) => {
    expect(dropIndex(rows, from, offset)).toBe(to)
  })
})

it('makes room between the old place and the new one', () => {
  const moves = (from: number, to: number) => [0, 1, 2, 3, 4].map(n => makeRoom(n, from, to))
  expect(moves(1, 3)).toEqual([0, 0, -1, -1, 0])
  expect(moves(3, 1)).toEqual([0, 1, 1, 0, 0])
  expect(moves(2, 2)).toEqual([0, 0, 0, 0, 0])
})

it('scrolls near the edges, faster the closer', () => {
  const scroll = (y: number) => edgeScroll(y, 0, 800)
  expect([scroll(400), scroll(64), scroll(736)]).toEqual([0, 0, 0])
  expect(scroll(32)).toBe(-6)
  expect(scroll(768)).toBe(6)
  expect([scroll(-50), scroll(900)]).toEqual([-12, 12])
})
