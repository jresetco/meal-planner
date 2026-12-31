'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import type { LeftoverAnswer, LeftoverChoice } from '@/lib/trips/leftovers'
import { ConfirmDialog } from './confirm-dialog'
import type { Trip } from './data/types'
import { CHOICE_LABELS, choiceLabel, choiceOrPreset, followsAll, leftoverViews, type LeftoverView } from './leftover-view'
import { DialogMessage } from './message-area'
import { NativeSelect } from './settings/native-select'
import { countLabel, tripName } from './trip-view'

interface FinishTripDialogProps {
  open: boolean
  /** The active trip that will be finished. Its unbought items follow while the dialog is open. */
  trip: Trip | null
  /** It is finished because another trip is being built. */
  starting?: boolean
  /** Gets a choice for each unbought item. */
  onConfirm: (leftovers: LeftoverAnswer[]) => void
  onCancel: () => void
  /** While the request runs: the dialog stays open. */
  busy?: boolean
}

/** Finishing the active trip, on its own or because another trip is being built (`starting`). */
export function FinishTripDialog({ trip, starting = false, open, ...props }: FinishTripDialogProps) {
  const name = trip ? tripName(trip) : ''
  const title = starting ? `Finish '${name}' and start this trip?` : `Finish '${name}'?`
  const confirmLabel = starting ? 'Finish and start' : 'Finish trip'
  const items = trip && open ? leftoverViews(trip) : []
  if (items.length > 0) {
    return <LeftoversDialog key={trip?.id} items={items} title={title} confirmLabel={confirmLabel} starting={starting} {...props} />
  }
  return (
    <ConfirmDialog
      {...props}
      open={open && trip !== null}
      title={title}
      confirmLabel={confirmLabel}
      confirmTestId="confirm-finish-btn"
      cancelTestId="cancel-finish-btn"
      onConfirm={() => props.onConfirm([])}
    >
      Unbought recipe items are dropped. Universal items carry over.
    </ConfirmDialog>
  )
}

/** Asks what becomes of each unbought item. The choices stay while the items change, as when the other shopper buys one. */
function LeftoversDialog({ items, title, confirmLabel, starting, onConfirm, onCancel, busy = false }: {
  items: LeftoverView[]
  title: string
  confirmLabel: string
} & Pick<FinishTripDialogProps, 'starting' | 'onConfirm' | 'onCancel' | 'busy'>) {
  const [chosen, setChosen] = useState<Record<string, LeftoverChoice>>({})
  /** What was last chosen for all; null once they differ. */
  const [all, setAll] = useState<LeftoverChoice | 'PRESET' | null>('PRESET')
  const opener = useRef<Element | null>(null)
  const byAll = (item: LeftoverView, value: LeftoverChoice | 'PRESET' | null) =>
    value !== null && value !== 'PRESET' && followsAll(item, value) ? value : item.preset
  // An item that came later follows the choice for all.
  const choiceOf = (item: LeftoverView) => choiceOrPreset(item, chosen[item.id] ?? byAll(item, all))
  const forAll = (Object.keys(CHOICE_LABELS) as LeftoverChoice[])
    .filter(choice => choice !== 'KEEP' && items.some(item => followsAll(item, choice)))

  const chooseAll = (value: LeftoverChoice | 'PRESET') => {
    setAll(value)
    setChosen(Object.fromEntries(items.map(item => [item.id, byAll(item, value)])))
  }

  return (
    <Dialog open onOpenChange={isOpen => !isOpen && !busy && onCancel()}>
      <DialogContent
        data-testid="leftovers-dialog"
        className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-xl grid-cols-1 gap-3 overflow-y-auto rounded-lg p-4 pb-0 sm:p-6 sm:pb-0"
        onOpenAutoFocus={() => {
          opener.current = document.activeElement
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          if (opener.current instanceof HTMLElement) opener.current.focus()
        }}
      >
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="leading-snug">{title}</DialogTitle>
          <DialogDescription>
            {countLabel(items.length, "item wasn't", "items weren't")} bought. Choose what happens to {items.length === 1 ? 'it' : 'each'}.
            {starting && ' The new list has what you add to the universal list or recurring buys. A new pantry staple is left off it too.'}
          </DialogDescription>
        </DialogHeader>
        {items.length > 1 && (
          <label className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2 text-sm font-medium">
            All items
            <NativeSelect
              data-testid="leftovers-all"
              className="h-11 min-w-0 flex-1 sm:max-w-60"
              disabled={busy}
              value={all ?? ''}
              onChange={event => chooseAll(event.target.value as LeftoverChoice | 'PRESET')}
            >
              {all === null && <option value="" disabled>Different choices</option>}
              <option value="PRESET">As suggested</option>
              {forAll.map(choice => <option key={choice} value={choice}>{CHOICE_LABELS[choice]}</option>)}
            </NativeSelect>
          </label>
        )}
        <ul className="divide-y">
          {items.map(item => {
            const choice = choiceOf(item)
            const note = choice === 'KEEP' ? item.keepNote : item.amountNote(choice)
            return (
              <li key={item.id} data-testid={`leftover-${item.id}`} className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between gap-3 sm:justify-start">
                    <span className="min-w-0 break-words font-medium first-letter:uppercase">{item.name}</span>
                    <span className="max-w-[60%] shrink-0 break-words text-right tabular-nums">{item.amount}</span>
                  </div>
                  <p className="break-words text-sm text-muted-foreground">{item.from}</p>
                  {note && <p data-testid={`leftover-note-${item.id}`} className="text-sm text-amber-900">{note}</p>}
                </div>
                <NativeSelect
                  data-testid={`leftover-choice-${item.id}`}
                  aria-label={`What happens to ${item.name}`}
                  className="h-11 w-full shrink-0 sm:w-56"
                  disabled={busy}
                  value={choice}
                  onChange={event => {
                    setChosen({ ...chosen, [item.id]: event.target.value as LeftoverChoice })
                    setAll(null)
                  }}
                >
                  {item.choices.map(value => <option key={value} value={value}>{choiceLabel(item, value)}</option>)}
                </NativeSelect>
              </li>
            )
          })}
        </ul>
        <div className="sticky bottom-0 -mx-4 space-y-2 border-t bg-background px-4 py-3 sm:-mx-6 sm:px-6">
          <DialogMessage />
          <DialogFooter className="flex-row justify-end gap-2 sm:space-x-0">
            <Button variant="outline" className="h-11 max-sm:flex-1" data-testid="cancel-finish-btn" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
            <Button
              className="h-11 max-sm:flex-1"
              data-testid="confirm-finish-btn"
              disabled={busy}
              onClick={() => onConfirm(items.map(item => item.answer(choiceOf(item))))}
            >
              {busy ? 'Saving…' : confirmLabel}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
