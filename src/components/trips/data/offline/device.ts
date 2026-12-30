/**
 * What is kept on the device for shopping without a connection: the active trip
 * and the unsent changes, in IndexedDB, each marked with the account it belongs
 * to. The page itself is kept by the service worker (`worker.ts`).
 */
import type { Trip } from '../types'
import { currentAccount } from './account'
import type { QueuedChange } from './changes'
import type { ChangeStorage } from './outbox'
import { forgetList, keepList } from './worker'

const DATABASE = 'meal-planner'
const TRIP = 'trip'
const CHANGES = 'changes'
const ACTIVE = 'active'
/** Safari sometimes never answers. The list must not wait for that. */
const PATIENCE_MS = 2_000

type OfAccount<T> = T & { account: string }

/** After signing out nothing is saved any more until the page is loaded again. */
let isClosed = false

/** Opened for each use: Safari can drop a connection that is kept open while the app is in the background. */
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(TRIP)
      request.result.createObjectStore(CHANGES, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('The database is blocked'))
  })
}

async function runNow<T>(
  stores: string[],
  mode: IDBTransactionMode,
  start: (transaction: IDBTransaction) => IDBRequest<T> | void
): Promise<T | undefined> {
  const database = await open()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(stores, mode)
      const request = start(transaction)
      transaction.oncomplete = () => resolve(request?.result)
      transaction.onerror = transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    database.close()
  }
}

/** Until then the database isn't asked again, so that not every tap waits for it. */
let stuckUntil = 0

async function run<T>(...what: Parameters<typeof runNow<T>>): Promise<T | undefined> {
  if (Date.now() < stuckUntil) throw new Error('The database does not answer')
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      stuckUntil = Date.now() + 30_000
      reject(new Error('The database does not answer'))
    }, PATIENCE_MS)
  })
  try {
    return await Promise.race([runNow(...what), late])
  } finally {
    clearTimeout(timer)
  }
}

export const deviceChanges: ChangeStorage = {
  async read() {
    const all = await run<OfAccount<QueuedChange>[]>([CHANGES], 'readonly', t => t.objectStore(CHANGES).getAll())
    const mine = currentAccount()
    // Another person's stay where they are, until that person signs in again.
    return (all ?? []).flatMap(({ account, ...change }) => (account === mine ? [change] : []))
  },
  async write({ put = [], remove = [] }) {
    const account = currentAccount()
    if (account === null) throw new Error('Nobody is signed in')
    if (isClosed || put.length + remove.length === 0) return
    await run([CHANGES], 'readwrite', t => {
      const store = t.objectStore(CHANGES)
      for (const change of put) store.put({ ...change, account })
      for (const id of remove) store.delete(id)
    })
  },
}

interface SavedTrip {
  account: string
  trip: Trip
}

const readSaved = () => run<SavedTrip>([TRIP], 'readonly', t => t.objectStore(TRIP).get(ACTIVE))
const dropSaved = () => run([TRIP], 'readwrite', t => void t.objectStore(TRIP).delete(ACTIVE))

/** The trip that was last active here, if it is this one. */
export async function readTrip(id: string): Promise<Trip | null> {
  try {
    const saved = await readSaved()
    return saved?.trip.id === id && saved.account === currentAccount() ? saved.trip : null
  } catch {
    return null
  }
}

/** Keep the active trip. One that isn't active any more is dropped. */
export async function keepTrip(trip: Trip): Promise<void> {
  const account = currentAccount()
  if (isClosed || account === null) return
  try {
    if (trip.status === 'ACTIVE') {
      keepList(trip.id)
      await run([TRIP], 'readwrite', t => void t.objectStore(TRIP).put({ account, trip } satisfies SavedTrip, ACTIVE))
    } else if (await readTrip(trip.id)) {
      await dropSaved()
      void forgetList()
    }
  } catch {
    // Without it the list still works while there is a connection.
  }
}

/** When someone else has signed in, the page and trip of the person before must not be shown to them. */
export async function dropTripOfOthers(): Promise<void> {
  try {
    const saved = await readSaved()
    if (!saved || saved.account === currentAccount()) return
    await dropSaved()
    await forgetList()
  } catch {
    // `readTrip` checks as well.
  }
}

/** For signing out: nothing of this account stays on the device. */
export async function clearDevice(): Promise<void> {
  isClosed = true
  const account = currentAccount()
  const clearDatabase = () => runNow([TRIP, CHANGES], 'readwrite', t => {
    t.objectStore(TRIP).clear()
    const cursor = t.objectStore(CHANGES).openCursor()
    cursor.onsuccess = () => {
      if (!cursor.result) return
      if (cursor.result.value.account === account) cursor.result.delete()
      cursor.result.continue()
    }
  })
  const tooLong = new Promise(resolve => setTimeout(resolve, PATIENCE_MS))
  await Promise.race([Promise.allSettled([forgetList(), clearDatabase()]), tooLong])
}
