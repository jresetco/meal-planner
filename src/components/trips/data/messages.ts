/**
 * The one short message shown at the bottom of a screen: an error, a
 * confirmation, or an offer to undo. Lives outside React so that a message
 * survives going to another screen. `<MessageArea />` shows it.
 */
export interface Message {
  id: number
  tone: 'info' | 'error'
  text: string
  undo?: () => void
}

const INFO_MS = 4000
const UNDO_MS = 8000
const ERROR_MS = 10_000

let message: Message | null = null
let nextId = 1
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function show(next: Message | null, ms = 0) {
  clearTimeout(timer)
  message = next
  if (next) timer = setTimeout(clearMessage, ms)
  listeners.forEach(listener => listener())
}

export const getMessage = () => message
export function subscribeToMessage(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const showMessage = (text: string) => show({ id: nextId++, tone: 'info', text }, INFO_MS)
export const showError = (text: string) => show({ id: nextId++, tone: 'error', text }, ERROR_MS)
/** Call it after starting the change it undoes: a new change takes the offer away. */
export const showUndo = (text: string, undo: () => void) => show({ id: nextId++, tone: 'info', text, undo }, UNDO_MS)
export const clearMessage = () => show(null)
/** Undo must not revert more than it says, so any later change withdraws it. */
export const clearUndo = () => {
  if (message?.undo) clearMessage()
}
