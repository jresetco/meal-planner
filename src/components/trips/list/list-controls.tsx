'use client'

import type { ComponentType, ReactNode, Ref } from 'react'
import { Button, type ButtonProps } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { HideCheckedIcon, KeepAwakeIcon, LockIcon } from '../icons'
import type { AwakeState } from './keep-awake'
import { useInSight } from './use-in-sight'
import type { useKeepAwake } from './use-keep-awake'

/** A row of small buttons for shopping. Their words may take two lines, so that three fit beside each other. */
export function ListControls({ children }: { children: ReactNode }) {
  return <div className="flex gap-2 print:hidden">{children}</div>
}

function ControlButton({ Icon, children, className, ...props }: ButtonProps & {
  Icon: ComponentType<{ className?: string }>
  ref?: Ref<HTMLButtonElement>
}) {
  return (
    <Button
      type="button"
      variant="outline"
      className={cn(
        'h-auto min-h-11 min-w-0 gap-1.5 whitespace-normal px-2 py-1 text-left text-xs leading-tight max-md:flex-1 md:min-h-9 md:px-3 md:text-sm pointer-coarse:min-h-11',
        className
      )}
      {...props}
    >
      <Icon aria-hidden className="h-4 w-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </Button>
  )
}

const ON = 'border-green-700 bg-green-50 text-green-900 hover:bg-green-100 hover:text-green-900'
const WAITING = 'border-amber-400 bg-amber-100 text-amber-900 hover:bg-amber-200 hover:text-amber-900'

const AWAKE_LABELS: Record<AwakeState, string> = {
  off: 'Keep screen on',
  asking: 'Keep screen on',
  on: 'Screen stays on',
  waiting: 'Tap to keep on',
  unsupported: "Can't keep screen on",
}

/** Says what the phone really does, which can differ from what was chosen. */
export function KeepAwakeSwitch({ isOn, state, onToggle }: Pick<ReturnType<typeof useKeepAwake>, 'isOn' | 'state' | 'onToggle'>) {
  const isUnsupported = state === 'unsupported'
  return (
    <ControlButton
      Icon={KeepAwakeIcon}
      role="switch"
      aria-checked={isOn && !isUnsupported}
      data-testid="keep-awake-switch"
      data-state={state}
      className={cn(state === 'on' && ON, state === 'waiting' && WAITING, isUnsupported && 'text-muted-foreground')}
      onClick={onToggle}
    >
      {AWAKE_LABELS[state]}
    </ControlButton>
  )
}

/**
 * Locks the list for the pocket. Further down the list, where the button at the
 * top is out of sight, a round one stands above the round Add button.
 */
export function LockButton({ isAdding, onLock }: {
  /** The panel for adding is open, and the round button would lie over the keyboard. */
  isAdding: boolean
  onLock: () => void
}) {
  const { isInSight, watch } = useInSight()
  return (
    <>
      <ControlButton ref={watch} Icon={LockIcon} data-testid="lock-btn" data-focus-id="lock" onClick={onLock}>
        Lock for pocket
      </ControlButton>
      {!isInSight && !isAdding && (
        <Button
          type="button"
          size="icon"
          variant="outline"
          data-testid="lock-floating-btn"
          data-focus-id="lock-floating"
          aria-label="Lock for pocket"
          title="Lock for pocket"
          className="fixed bottom-[calc(9rem+env(safe-area-inset-bottom))] right-4 z-20 h-12 w-12 rounded-full shadow-lg in-[body:has([data-testid=message])]:bottom-[calc(13.25rem+env(safe-area-inset-bottom))] in-[body:has([data-pocket-lock])]:hidden md:bottom-[calc(1rem+env(safe-area-inset-bottom))]! md:right-[calc(1rem+env(safe-area-inset-right))] print:hidden"
          onClick={onLock}
        >
          <LockIcon className="h-5 w-5" />
        </Button>
      )}
    </>
  )
}

/** Hides what is checked off, or shows it again. */
export function HideCheckedButton({ count, isHiding, onToggle }: { count: number; isHiding: boolean; onToggle: () => void }) {
  return (
    <ControlButton
      Icon={HideCheckedIcon}
      data-testid="hide-checked-btn"
      className={cn(isHiding && ON)}
      onClick={onToggle}
    >
      {isHiding ? 'Show' : 'Hide'} checked ({count})
    </ControlButton>
  )
}
