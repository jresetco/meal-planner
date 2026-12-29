'use client'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { useTrip } from '../data'
import type { Line } from '../data/types'
import { ReviewRow } from '../review/review-row'
import { mealName } from '../review/review-view'
import type { LineActions } from '../review/use-review'
import { useStapleNotes } from '../review/use-staple-notes'

/** The review screen's row for one meal of the active trip. Every choice changes the list at once. */
export function ResolveDialog({ line, index, actions, updateLine, onRemove, onClose }: {
  line: Line
  index: number
  actions: LineActions
  updateLine: ReturnType<typeof useTrip>['updateLine']
  onRemove: () => void
  onClose: () => void
}) {
  const noteFor = useStapleNotes()
  return (
    <Dialog open onOpenChange={isOpen => !isOpen && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-lg p-4 sm:p-6"
        onCloseAutoFocus={event => {
          event.preventDefault()
          // The button that opened it is gone once the meal is chosen; the one beside it stays.
          document.querySelector<HTMLElement>(`[data-focus-id="chip-remove-${CSS.escape(line.id)}"]`)?.focus()
        }}
      >
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="break-words leading-snug">Choose what &apos;{mealName(line)}&apos; is</DialogTitle>
        </DialogHeader>
        <ul className="min-w-0">
          <ReviewRow
            index={index}
            line={line}
            switchingTo={actions.switching[line.id]}
            isMarked={false}
            syncProgress={actions.syncProgress}
            noteFor={noteFor}
            onOutcome={outcome => void actions.switchOutcome(line, outcome)}
            onPick={match => void actions.pickMatch(line, match)}
            onChange={async change => (await updateLine(line.id, change)).ok}
            onRemove={onRemove}
            onResync={() => void actions.resync()}
          />
        </ul>
        <DialogFooter>
          <Button data-testid="resolve-done-btn" className="max-md:h-11" variant={line.isReady ? 'default' : 'outline'} onClick={onClose}>
            {line.isReady ? 'Done' : 'Decide later'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
