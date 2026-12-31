/** The items that were just checked or unchecked here, each with an offer to undo it. */
export interface CheckToast {
  id: number
  /** Of the row. */
  key: string
  name: string
  amount: string
  isChecked: boolean
  undo: () => void
}

const MOST = 3
const SHOWN_MS = 5_000

export function createCheckToasts() {
  let toasts: CheckToast[] = []
  let nextId = 1
  let movedAt = -Infinity
  const timers = new Map<number, ReturnType<typeof setTimeout>>()
  const listeners = new Set<() => void>()

  const show = (next: CheckToast[]) => {
    const gone = toasts.filter(toast => !next.includes(toast))
    for (const { id } of gone) {
      clearTimeout(timers.get(id))
      timers.delete(id)
    }
    // A new one covers what was there, and they stand on the bottom of the screen, so one that goes lets the others down.
    movedAt = Date.now()
    toasts = next
    for (const listener of listeners) listener()
  }

  return {
    get: () => toasts,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** The newest comes first. An item is in it once, with what was done last. */
    add(toast: Omit<CheckToast, 'id'>) {
      const added = { ...toast, id: nextId++ }
      timers.set(added.id, setTimeout(() => show(toasts.filter(other => other !== added)), SHOWN_MS))
      show([added, ...toasts.filter(({ key }) => key !== toast.key)].slice(0, MOST))
    },
    /** For an item that something else is said about now. */
    remove(key: string) {
      if (toasts.some(toast => toast.key === key)) show(toasts.filter(toast => toast.key !== key))
    },
    clear() {
      if (toasts.length > 0) show([])
    },
    /** When one last came to where something else was. */
    movedAt: () => movedAt,
  }
}

export const checkToasts = createCheckToasts()
