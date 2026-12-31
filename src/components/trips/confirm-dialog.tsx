'use client'

import { useRef, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'

export interface ConfirmDialogProps {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  /** While the request runs: the buttons are disabled and the dialog stays open. */
  busy?: boolean
  destructive?: boolean
  confirmTestId?: string
  cancelTestId?: string
}

/** Asks before something that is hard to take back. Escape cancels; focus returns to where it was. */
export function ConfirmDialog({
  open, title, children, confirmLabel, onConfirm, onCancel, busy = false, destructive = false, confirmTestId, cancelTestId,
}: ConfirmDialogProps) {
  const opener = useRef<Element | null>(null)
  return (
    <Dialog open={open} onOpenChange={isOpen => !isOpen && !busy && onCancel()}>
      <DialogContent
        className="w-[calc(100%-2rem)] max-w-md rounded-lg"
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
          <DialogDescription>{children}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" data-testid={cancelTestId} disabled={busy} onClick={onCancel}>Cancel</Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            data-testid={confirmTestId}
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
