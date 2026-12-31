'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { useIsOffline } from './data/connection'
import { useOutbox } from './data/offline'
import { changeCount, noticeFor } from './data/offline/notice'
import type { PollProblem } from './data/poller'
import { OfflineIcon } from './icons'
import { REFUSED_ID } from './refused-changes'
import { useIsPhone } from './use-is-phone'

const PILL = 'pointer-events-auto rounded-full border px-4 py-1.5 text-center text-sm shadow'
const WARN = 'border-amber-300 bg-amber-100 text-amber-900'

/**
 * Says whether there is a connection and what waits for one, and is silent
 * otherwise. Shown above the messages by `TripScreen`.
 */
export function SyncNotice({ problem = null, worksOffline = false }: {
  /** From polling, on a screen that does. */
  problem?: PollProblem | null
  /** Whether what is on the screen can be changed without a connection. */
  worksOffline?: boolean
}) {
  const pathname = usePathname()
  const outbox = useOutbox()
  const isOffline = useIsOffline()
  const isPhone = useIsPhone()
  const notice = noticeFor({ problem, isOffline, outbox, worksOffline, isPhone })
  return (
    <>
      {outbox.refused.length > 0 && <RefusedPill count={outbox.refused.length} />}
      {notice && (
        <p
          data-testid={notice.tone === 'ok' ? 'sync-done' : 'sync-problem'}
          className={cn(PILL, notice.tone === 'ok' ? 'border-green-300 bg-green-100 text-green-900' : WARN)}
        >
          {notice.tone === 'warn' && !notice.asksToSignIn && (
            <OfflineIcon aria-hidden className="mr-1.5 inline h-4 w-4 align-[-0.2em]" />
          )}
          {notice.text}
          {notice.asksToSignIn && (
            <>
              {' '}
              <a href={`/auth/login?from=${encodeURIComponent(pathname)}`} className="font-semibold underline">Sign in</a>
            </>
          )}
        </p>
      )}
    </>
  )
}

/** Leads to the box at the top of the page while that is scrolled out of sight. */
function RefusedPill({ count }: { count: number }) {
  const [isInSight, setIsInSight] = useState(true)
  useEffect(() => {
    const box = document.getElementById(REFUSED_ID)
    if (!box) return
    const observer = new IntersectionObserver(([entry]) => setIsInSight(entry.isIntersecting))
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  if (isInSight) return null
  return (
    <button
      type="button"
      data-testid="refused-pill"
      className={cn(PILL, WARN, 'min-h-11 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
      onClick={() => {
        const box = document.getElementById(REFUSED_ID)
        box?.scrollIntoView({ block: 'center' })
        box?.focus({ preventScroll: true })
      }}
    >
      {changeCount(count)} could not be saved. <span className="underline">Show</span>
    </button>
  )
}
