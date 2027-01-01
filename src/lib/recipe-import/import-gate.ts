/** Limits shared by every way of starting an import. The app runs as one process, so memory is enough. */

/** Videos being imported now. Several writers at once can make Paprika throttle the app. */
export const running = new Set<string>()

/** Limits what a leaked key could cost. Starts over when the app restarts. */
export const DAILY_LIMIT = 100
let today = { date: '', count: 0 }

/** Counts one import. False when today's limit is used up. */
export function takeDailySlot(): boolean {
  const date = new Date().toISOString().slice(0, 10)
  if (today.date !== date) today = { date, count: 0 }
  return ++today.count <= DAILY_LIMIT
}
