'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { MergeIcon } from '../icons'
import type { MergeQuestion } from './merge-questions'
import type { Merging } from './use-merge'

/** Says which item is being merged while the other one is chosen. Stays in view, wherever the list is scrolled to. */
export function MergeBar({ name, onCancel }: { name: string; onCancel: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => cancel.current?.focus({ preventScroll: true }), [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // In the dialog, Escape goes back to choosing.
      if (event.key === 'Escape' && !document.querySelector('[role=dialog]')) onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])
  return (
    <div
      data-testid="merge-bar"
      data-bottom-bar
      className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3 md:bottom-4 print:hidden"
    >
      <div className="flex w-full max-w-xl items-center gap-3 rounded-lg border border-blue-300 bg-blue-50 py-2 pl-4 pr-2 shadow-lg">
        <MergeIcon aria-hidden className="h-5 w-5 shrink-0" />
        <p role="status" className="min-w-0 flex-1 break-words text-sm">Merge <strong>{name}</strong> with which item?</p>
        <Button ref={cancel} variant="outline" data-testid="merge-cancel" className="max-md:h-11" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

export function MergeDialog({ merging }: { merging: Merging }) {
  const { from, into, isBusy, back, merge } = merging
  return (
    <Dialog open={into !== null} onOpenChange={isOpen => !isOpen && !isBusy && back()}>
      <DialogContent data-testid="merge-dialog" className="w-[calc(100%-2rem)] max-w-md rounded-lg">
        {from && into && (
          <MergeForm key={into.id} from={from.name} into={into.name} isBusy={isBusy} onCancel={back} onMerge={merge} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function MergeForm({ from, into, isBusy, onCancel, onMerge }: {
  from: string
  into: string
  isBusy: boolean
  onCancel: () => void
  onMerge: (name: string, isAlways: boolean) => Promise<void>
}) {
  const [name, setName] = useState(into)
  const [isAlways, setIsAlways] = useState(true)
  const nameId = useId()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim()) void onMerge(name.trim(), isAlways)
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader className="pr-6 text-left">
        <DialogTitle className="break-words leading-snug">Merge {from} and {into}</DialogTitle>
        <DialogDescription>
          Both keep their recipes. Amounts are added where they can be, otherwise both are shown.
        </DialogDescription>
      </DialogHeader>
      <div>
        <label htmlFor={nameId} className="mb-1 block text-sm font-medium">Name on the list</label>
        <Input
          id={nameId}
          data-testid="merge-name"
          required
          maxLength={200}
          autoComplete="off"
          value={name}
          onChange={event => setName(event.target.value)}
          className="h-11"
        />
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          data-testid="merge-always"
          checked={isAlways}
          onChange={event => setIsAlways(event.target.checked)}
          className="h-5 w-5 shrink-0"
        />
        <span>
          Always merge these from now on
          {!isAlways && <span className="block text-muted-foreground">This trip only</span>}
        </span>
      </label>
      <DialogFooter className="gap-2 sm:space-x-0">
        <Button type="button" variant="outline" className="max-md:h-11" disabled={isBusy} onClick={onCancel}>Cancel</Button>
        <Button type="submit" data-testid="merge-confirm" className="max-md:h-11" disabled={isBusy || !name.trim()}>Merge</Button>
      </DialogFooter>
    </form>
  )
}

/** One question at a time about items that may be the same. */
export function MergeQuestionBar({ question: { item, other, isTwice }, isBusy, onAnswer }: {
  question: MergeQuestion
  isBusy: boolean
  onAnswer: (isSame: boolean) => void
}) {
  return (
    <section
      data-testid="merge-question"
      aria-label="Question about two items"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950 print:hidden"
    >
      <p className="min-w-0 flex-1 basis-56 break-words">
        {isTwice ? <><strong>{item.name}</strong> is on the list twice. Merge them?</> : (
          <>
            Are <strong>{item.name}</strong> and {other.item ? <strong>{other.item.name}</strong> : <>your pantry staple <strong>{other.staple}</strong></>} the same thing?
          </>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" data-testid="merge-yes" className="max-md:h-11" disabled={isBusy} onClick={() => onAnswer(true)}>
          Yes, merge
        </Button>
        <Button variant="outline" size="sm" data-testid="merge-no" className="max-md:h-11" disabled={isBusy} onClick={() => onAnswer(false)}>
          No, keep apart
        </Button>
      </div>
    </section>
  )
}
