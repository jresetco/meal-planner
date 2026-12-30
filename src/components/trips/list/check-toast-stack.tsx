'use client'

import { useSyncExternalStore } from 'react'
import { CheckedIcon, UncheckedIcon } from '../icons'
import { checkToasts, type CheckToast } from './check-toasts'

const NONE: CheckToast[] = []
/** A tap so soon after one appeared or moved was meant for what was there before. */
const TOO_SOON_MS = 350

/** The last items that were checked or unchecked here. Belongs into the message area, above the message. */
export function CheckToastStack() {
  const toasts = useSyncExternalStore(checkToasts.subscribe, checkToasts.get, () => NONE)
  if (toasts.length === 0) return null
  return (
    <ul
      aria-label="Just checked"
      // The checkbox itself already says what changed.
      aria-live="off"
      data-testid="check-toasts"
      // On a phone beside the round buttons on the right.
      className="w-full max-w-sm space-y-1.5 max-md:self-start max-md:pr-16"
    >
      {toasts.map(({ id, key, name, amount, isChecked, undo }) => {
        const Icon = isChecked ? CheckedIcon : UncheckedIcon
        return (
          <li
            key={id}
            data-testid="check-toast"
            className="pointer-events-auto flex min-h-11 items-center gap-2 rounded-lg bg-gray-900 pl-3 text-white shadow-lg"
          >
            <Icon aria-hidden className={isChecked ? 'h-5 w-5 shrink-0 text-green-400' : 'h-5 w-5 shrink-0 text-gray-300'} />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-medium first-letter:uppercase">{name}</span>
              <span className="block truncate text-xs text-gray-300">
                {isChecked ? 'Checked' : 'Unchecked'}{amount && ` · ${amount}`}
              </span>
            </span>
            <button
              type="button"
              aria-label={`Undo ${name}`}
              className="min-h-11 shrink-0 rounded-md px-4 text-sm font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
              onClick={event => {
                // Keys have no `detail`, and go to the one that has the focus.
                if (event.detail > 0 && Date.now() - checkToasts.movedAt() < TOO_SOON_MS) return
                checkToasts.remove(key)
                undo()
              }}
            >
              Undo
            </button>
          </li>
        )
      })}
    </ul>
  )
}
