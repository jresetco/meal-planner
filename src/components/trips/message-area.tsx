'use client'

import { useSyncExternalStore, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { clearMessage, getMessage, subscribeToMessage } from './data/messages'

const BUTTON = 'min-h-11 min-w-11 md:min-h-9 md:min-w-0 rounded-md px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white'

/** Shows the current message. `TripScreen` includes it; other pages add it once. */
export function MessageArea({ children }: {
  /** Stays above the message, such as `<SyncNotice />`. */
  children?: ReactNode
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      // On a phone above the bottom navigation, and above the review's own bar where there is one.
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 px-3 max-md:in-[body:has([data-bottom-bar])]:bottom-[calc(9rem+env(safe-area-inset-bottom))] md:bottom-20 print:hidden"
    >
      {children}
      <MessageCard testId="message" />
    </div>
  )
}

/** The current message at the bottom of a dialog that scrolls, which covers the one of the page. */
export function DialogMessage() {
  return (
    <div className="pointer-events-none sticky bottom-0 z-10 flex justify-center empty:hidden">
      <MessageCard testId="dialog-message" />
    </div>
  )
}

function MessageCard({ testId }: { testId: string }) {
  const message = useSyncExternalStore(subscribeToMessage, getMessage, () => null)
  if (!message) return null
  return (
    <div
      key={message.id}
      data-testid={testId}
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
  )
}
