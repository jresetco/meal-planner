/** `list` with the entry at `from` moved to `to`. An index outside the list changes nothing. */
export function moveEntry<T>(list: T[], from: number, to: number): T[] {
  if (from === to || !(from in list) || !(to in list)) return list
  const moved = [...list]
  moved.splice(to, 0, ...moved.splice(from, 1))
  return moved
}
