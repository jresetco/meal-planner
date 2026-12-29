'use client'

import { useRef, useState } from 'react'
import * as Popup from '@radix-ui/react-dialog'
import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { StoreSection, TripItem } from '../data/types'
import { sectionLabel } from '../trip-view'
import { useIsPhone } from '../use-is-phone'

export interface ItemActions {
  /** The menu was opened or closed. While it is open, the row must not change or leave. */
  onMenu: (isOpen: boolean) => void
  onEdit: () => void
  onMove: (section: StoreSection) => void
  onKeep: () => void
  onHide: () => void
  onAlwaysHide: () => void
}

const ENTRY =
  'flex min-h-12 w-full items-center rounded-md px-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:min-h-9 md:text-sm'

/**
 * What else can be done with an item. A dialog rather than a menu, because it
 * holds a select: a small one beside the row, or on a phone a sheet at the
 * bottom of the screen. Escape closes it and returns the focus.
 */
export function ItemMenu({ focusId, item, sections, actions }: {
  focusId: string
  item: TripItem
  sections: StoreSection[]
  actions: ItemActions
}) {
  const isPhone = useIsPhone()
  const [isOpen, setOpenState] = useState(false)
  const setIsOpen = (next: boolean) => {
    setOpenState(next)
    actions.onMenu(next)
  }
  // Every action but "keep" decides itself where the focus goes.
  const isFocusSet = useRef(false)
  const run = (action: () => void, { setsFocus = true } = {}) => {
    isFocusSet.current = setsFocus
    setIsOpen(false)
    action()
  }
  const onCloseAutoFocus = (event: Event) => {
    if (isFocusSet.current) event.preventDefault()
  }

  const entries = (
    <>
      <button type="button" data-testid={`item-edit-${item.id}`} className={ENTRY} onClick={() => run(actions.onEdit)}>
        Edit name or amount
      </button>
      <div className="px-3 py-2">
        <label className="block md:text-sm">
          Move to section
          <select
            data-testid={`item-move-${item.id}`}
            value={item.section}
            onChange={event => {
              const section = sections.find(s => s === event.target.value)
              if (section) run(() => actions.onMove(section))
            }}
            className="mt-1 h-12 w-full rounded-md border bg-background px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9 md:text-sm"
          >
            {sections.map(section => <option key={section} value={section}>{sectionLabel(section)}</option>)}
          </select>
        </label>
        <p className="mt-1 text-xs text-muted-foreground">Remembered for next time.</p>
      </div>
      {item.origin === 'MANUAL' && (
        <button
          type="button"
          data-testid={`item-keep-${item.id}`}
          className={ENTRY}
          onClick={() => run(actions.onKeep, { setsFocus: false })}
        >
          Keep until bought
        </button>
      )}
      <button type="button" data-testid={`item-hide-${item.id}`} className={ENTRY} onClick={() => run(actions.onHide)}>
        Hide from this trip
      </button>
      {item.origin !== 'UNIVERSAL' && (
        <button
          type="button"
          data-testid={`item-hide-always-${item.id}`}
          className={ENTRY}
          onClick={() => run(actions.onAlwaysHide)}
        >
          Always hide (add to pantry staples)
        </button>
      )}
    </>
  )

  return (
    <Popup.Root modal={isPhone} open={isOpen} onOpenChange={setIsOpen}>
      <Popup.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          data-testid={`item-menu-${item.id}`}
          data-focus-id={focusId}
          aria-label={`More for ${item.name}`}
          className="h-12 w-12 shrink-0 text-muted-foreground md:h-9 md:w-9 print:hidden"
        >
          <MoreHorizontal className="h-5 w-5" />
        </Button>
      </Popup.Trigger>
      {isPhone ? (
        <Popup.Portal>
          <Popup.Overlay data-testid="item-sheet-shade" className="fixed inset-0 z-50 bg-black/50" />
          <Popup.Content
            data-testid="item-sheet"
            aria-describedby={undefined}
            onOpenAutoFocus={event => {
              isFocusSet.current = false
              // The sheet itself, so that no entry looks chosen.
              event.preventDefault()
              if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
            }}
            onCloseAutoFocus={onCloseAutoFocus}
            className="fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-2xl bg-popover px-3 pt-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-popover-foreground shadow-lg focus:outline-none"
          >
            <Popup.Title className="break-words px-3 pb-2 text-lg font-semibold">{item.name}</Popup.Title>
            {entries}
            <div className="mt-1 border-t pt-1">
              <Popup.Close className={cn(ENTRY, 'text-muted-foreground')}>Cancel</Popup.Close>
            </div>
          </Popup.Content>
        </Popup.Portal>
      ) : (
        <Popup.Content
          aria-describedby={undefined}
          onOpenAutoFocus={event => {
            isFocusSet.current = false
            if (event.currentTarget instanceof HTMLElement) event.currentTarget.scrollIntoView({ block: 'nearest' })
          }}
          onCloseAutoFocus={onCloseAutoFocus}
          className="absolute right-1 top-full z-20 w-72 max-w-full rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg focus:outline-none"
        >
          <Popup.Title className="sr-only">More for {item.name}</Popup.Title>
          {entries}
        </Popup.Content>
      )}
    </Popup.Root>
  )
}
