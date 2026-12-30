'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { outbox, useOutbox } from './data/offline'
import { describeChange } from './data/offline/changes'
import { changeCount } from './data/offline/notice'
import { canResend } from './data/offline/outbox'

export const REFUSED_ID = 'refused-changes'

/** Changes made without a connection that the server then refused. They stay until the user has read them. */
export function RefusedChanges() {
  const { refused } = useOutbox()
  const [isBusy, setIsBusy] = useState(false)
  if (refused.length === 0) return null

  const run = async (action: () => Promise<unknown>) => {
    setIsBusy(true)
    await action()
    setIsBusy(false)
  }

  return (
    <section
      id={REFUSED_ID}
      tabIndex={-1}
      aria-label="Changes that could not be saved"
      data-testid="refused-changes"
      className="space-y-3 rounded-lg border border-amber-300 bg-amber-100 px-4 py-3 text-sm text-amber-900 focus:outline-none print:hidden"
    >
      <h2 className="text-base font-semibold">{changeCount(refused.length)} could not be saved</h2>
      <ul className="space-y-1.5">
        {refused.map(change => (
          <li key={change.id} className="break-words">
            <strong>{change.itemName}</strong>, {describeChange(change)}. {change.refused?.text}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {refused.some(canResend) && (
          <Button
            variant="outline"
            data-testid="refused-retry"
            className="max-md:h-11"
            disabled={isBusy}
            onClick={() => void run(outbox.resendRefused)}
          >
            Try again
          </Button>
        )}
        <Button
          variant="outline"
          data-testid="refused-dismiss"
          className="max-md:h-11"
          disabled={isBusy}
          onClick={() => void run(outbox.dismissRefused)}
        >
          Dismiss
        </Button>
      </div>
    </section>
  )
}
