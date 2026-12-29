/** Where the rows of a list go while one of them is dragged. Pure functions. */
export interface RowBounds {
  top: number
  height: number
}

/**
 * The index at which the row at `from` lands when dropped `offset` pixels from
 * its place. It passes another row once its edge is over that row's middle, so
 * it reaches the first and last place without leaving the list.
 */
export function dropIndex(rows: RowBounds[], from: number, offset: number): number {
  const top = rows[from].top + offset
  const bottom = top + rows[from].height
  return rows.filter((row, n) => {
    const middle = row.top + row.height / 2
    return n < from ? middle < top : n > from && middle < bottom
  }).length
}

/** How many places row `n` moves up (-1) or down (1) to make room for the row dragged from `from` to `to`. */
export function makeRoom(n: number, from: number, to: number): -1 | 0 | 1 {
  if (from < n && n <= to) return -1
  if (to <= n && n < from) return 1
  return 0
}

/** Pixels to scroll per frame when the pointer is near an edge of what is in sight: faster the closer it is. */
export function edgeScroll(y: number, top: number, bottom: number, zone = 64, fastest = 12): number {
  const speed = (distance: number) => Math.ceil(fastest * Math.min(1, Math.max(0, 1 - distance / zone)))
  return speed(bottom - y) - speed(y - top)
}
