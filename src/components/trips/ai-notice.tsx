'use client'

import { useAiFailed } from './data/ai-notice'

/** Says that the AI helper failed for this trip. Shows nothing otherwise. */
export function AiNotice({ tripId }: { tripId: string }) {
  if (!useAiFailed(tripId)) return null
  return (
    <p role="status" data-testid="ai-notice" className="rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-900">
      Couldn&apos;t reach the AI helper, so some meals may need your pick.
    </p>
  )
}
