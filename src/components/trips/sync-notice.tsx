'use client'

import { usePathname } from 'next/navigation'
import type { PollProblem } from './data/poller'

/** Says that what others change doesn't arrive at the moment. Shown above the messages by `TripScreen`. */
export function SyncNotice({ problem }: { problem: PollProblem | null }) {
  const pathname = usePathname()
  if (!problem) return null
  return (
    <p
      data-testid="sync-problem"
      className="pointer-events-auto rounded-full border border-amber-300 bg-amber-100 px-4 py-1.5 text-center text-sm text-amber-900 shadow"
    >
      {problem === 'signed_out' ? (
        <>
          You are signed out.{' '}
          <a href={`/auth/login?from=${encodeURIComponent(pathname)}`} className="font-semibold underline">Sign in</a>
        </>
      ) : (
        'No connection. This list may be out of date.'
      )}
    </p>
  )
}
