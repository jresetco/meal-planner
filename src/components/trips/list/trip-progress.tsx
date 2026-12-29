import { Progress } from '@/components/ui/progress'
import type { Trip } from '../data/types'
import { tripProgress } from '../trip-view'

export function TripProgress({ trip }: { trip: Trip }) {
  const { done, total, percent } = tripProgress(trip)
  return (
    <div className="flex items-center gap-3">
      <Progress aria-hidden value={percent} className="h-2 flex-1 bg-gray-200" />
      <span data-testid="progress-text" className="shrink-0 text-sm">{done} of {total} bought</span>
    </div>
  )
}
