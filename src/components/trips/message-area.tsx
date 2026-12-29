'use client'

import { useSyncExternalStore } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { clearMessage, getMessage, subscribeToMessage } from './data/messages'

const BUTTON = 'min-h-9 rounded-md px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white'

/** Shows the current message. `TripScreen` includes it; other pages add it once. */
export function MessageArea() {
  const message = useSyncExternalStore(subscribeToMessage, getMessage, () => null)
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-3 print:hidden"
    >
      {message && (
        <div
          key={message.id}
          data-testid="message"
          role={message.tone === 'error' ? 'alert' : undefined}
          className={cn(
            'pointer-events-auto flex max-w-lg items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white shadow-lg',
            message.tone === 'error' ? 'bg-red-800' : 'bg-gray-900'
          )}
        >
          <span className="min-w-0 break-words">{message.text}</span>
          {message.undo && (
            <button
              type="button"
              data-testid="message-undo"
              className={cn(BUTTON, 'border border-white/60')}
              onClick={() => {
                const { undo } = message
                clearMessage()
                undo?.()
              }}
            >
              Undo
            </button>
          )}
          <button type="button" aria-label="Dismiss" className={BUTTON} onClick={clearMessage}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  )
}
