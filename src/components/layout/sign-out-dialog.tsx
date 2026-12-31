'use client'

import { ConfirmDialog } from '@/components/trips/confirm-dialog'
import { changeCount } from '@/components/trips/data/offline/notice'
import type { useSignOut } from './use-sign-out'

/** For `useSignOut`: asks before list changes are lost, and says when signing out did not work. */
export function SignOutDialog({ unsaved, hasFailed, isBusy, onConfirm, onCancel }: ReturnType<typeof useSignOut>['dialog']) {
  return (
    <>
      <ConfirmDialog
        open={unsaved > 0}
        title={`Sign out and lose ${changeCount(unsaved)}?`}
        confirmLabel="Sign out"
        confirmTestId="confirm-sign-out-btn"
        cancelTestId="cancel-sign-out-btn"
        destructive
        busy={isBusy}
        onConfirm={onConfirm}
        onCancel={onCancel}
      >
        The server does not have {unsaved === 1 ? 'this change' : 'these changes'} to the shopping list yet. Signing out
        deletes {unsaved === 1 ? 'it' : 'them'} from this device.
      </ConfirmDialog>
      <ConfirmDialog
        open={hasFailed}
        title="You are still signed in"
        confirmLabel="Try again"
        confirmTestId="retry-sign-out-btn"
        busy={isBusy}
        onConfirm={onConfirm}
        onCancel={onCancel}
      >
        Signing out needs a connection, and the server could not be reached.
      </ConfirmDialog>
    </>
  )
}
