'use client'

import { useRef, useState } from 'react'
import * as Popover from '@radix-ui/react-dialog'
import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { StoreSection, TripItem } from '../data/types'
import { sectionLabel } from '../trip-view'

export interface ItemActions {
  onEdit: () => void
  onMove: (section: StoreSection) => void
  onKeep: () => void
  onHide: () => void
  onAlwaysHide: () => void
}

const ENTRY =
  'flex min-h-11 w-full items-center rounded-md px-3 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:min-h-9'

/**
 * What else can be done with an item. A small non-modal dialog rather than a
 * menu, because it holds a select. Escape closes it and returns the focus.
 */
export function ItemMenu({ focusId, item, sections, actions }: {
  focusId: string
  item: TripItem
  sections: StoreSection[]
  actions: ItemActions
}) {
  const [isOpen, setIsOpen] = useState(false)
  // Every action but "keep" decides itself where the focus goes.
  const isFocusSet = useRef(false)
  const run = (action: () => void, { setsFocus = true } = {}) => {
    isFocusSet.current = setsFocus
    setIsOpen(false)
    action()
  }
  return (
    <Popover.Root modal={false} open={isOpen} onOpenChange={setIsOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          data-testid={`item-menu-${item.id}`}
          data-focus-id={focusId}
          aria-label={`More for ${item.name}`}
          className="h-11 w-11 shrink-0 text-muted-foreground sm:h-9 sm:w-9 print:hidden"
        >
          <MoreHorizontal className="h-5 w-5" />
        </Button>
      </Popover.Trigger>
      <Popover.Content
        aria-describedby={undefined}
        onOpenAutoFocus={event => {
          isFocusSet.current = false
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.scrollIntoView({ block: 'nearest' })
        }}
        onCloseAutoFocus={event => {
          if (isFocusSet.current) event.preventDefault()
        }}
        className="absolute right-1 top-full z-20 w-72 max-w-full rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg focus:outline-none"
      >
        <Popover.Title className="sr-only">More for {item.name}</Popover.Title>
        <button type="button" data-testid={`item-edit-${item.id}`} className={ENTRY} onClick={() => run(actions.onEdit)}>
          Edit name or amount
        </button>
        <div className="px-3 py-2">
          <label className="block text-sm">
            Move to section
            <select
              data-testid={`item-move-${item.id}`}
              value={item.section}
              onChange={event => {
                const section = sections.find(s => s === event.target.value)
                if (section) run(() => actions.onMove(section))
              }}
              className="mt-1 h-11 w-full rounded-md border bg-background px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:text-sm"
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
      </Popover.Content>
    </Popover.Root>
  )
}
