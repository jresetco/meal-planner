'use client'

import type { ComponentType } from 'react'
import * as Popup from '@radix-ui/react-dialog'
import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { StoreSection, TripItem } from '../data/types'
import {
  EditItemIcon, HideItemIcon, KeepIcon, MergeIcon, MoveItemIcon, PantryIcon, RecurringIcon,
} from '../icons'
import { sectionLabel } from '../trip-view'
import { useHasRowIcons, useIsPhone } from '../use-is-phone'
import { ACTION_LABELS, MOVE_NOTE, type ActionName, type ItemActions } from './item-actions'
import { ItemToolbar } from './item-toolbar'
import { useHeldMenu } from './use-held-menu'

export type { ItemActions } from './item-actions'

interface ItemMenuProps {
  focusId: string
  item: TripItem
  sections: StoreSection[]
  actions: ItemActions
}

/** What else can be done with an item: icons in the row on a wide screen, else a "..." menu. */
export function ItemMenu(props: ItemMenuProps) {
  return useHasRowIcons() ? <ItemToolbar {...props} /> : <MoreMenu {...props} />
}

const ENTRY =
  'flex min-h-12 w-full items-center rounded-md px-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:min-h-9 md:text-sm'

const EntryIcon = ({ Icon }: { Icon: ComponentType<{ className?: string }> }) =>
  <Icon className="mr-3 h-5 w-5 shrink-0 text-muted-foreground md:mr-2 md:h-4 md:w-4" />

/**
 * A dialog rather than a menu, because it holds a select: a small one beside the
 * row, or on a phone a sheet at the bottom of the screen. Escape closes it and
 * returns the focus.
 */
function MoreMenu({ focusId, item, sections, actions }: ItemMenuProps) {
  const isPhone = useIsPhone()
  const { isOpen, setIsOpen, run, onCloseAutoFocus } = useHeldMenu(actions.onMenu)

  const entry = (
    name: ActionName, Icon: ComponentType<{ className?: string }>, action: () => void, options?: { setsFocus: boolean }
  ) => (
    <button
      type="button"
      data-testid={`item-${name}-${item.id}`}
      className={ENTRY}
      onClick={() => run(action, options)}
    >
      <EntryIcon Icon={Icon} />{ACTION_LABELS[name]}
    </button>
  )

  const entries = (
    <>
      {actions.onMerge && entry('merge', MergeIcon, actions.onMerge)}
      {entry('edit', EditItemIcon, actions.onEdit)}
      <div className="px-3 py-2">
        <label className="block md:text-sm">
          <span className="flex items-center"><EntryIcon Icon={MoveItemIcon} />{ACTION_LABELS.move}</span>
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
        <p className="mt-1 text-xs text-muted-foreground">{MOVE_NOTE}</p>
      </div>
      {item.origin === 'MANUAL' && entry('keep', KeepIcon, actions.onKeep, { setsFocus: false })}
      {entry('hide', HideItemIcon, actions.onHide)}
      {item.origin !== 'UNIVERSAL' && (
        <>
          {entry('hide-always', PantryIcon, actions.onAlwaysHide)}
          {actions.isRecurring ? (
            <p data-testid={`item-is-recurring-${item.id}`} className={cn(ENTRY, 'text-muted-foreground hover:bg-transparent')}>
              <EntryIcon Icon={RecurringIcon} />Already a recurring buy
            </p>
          ) : (
            entry('recurring', RecurringIcon, actions.onRecurring, { setsFocus: false })
          )}
        </>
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
          title="More"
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
          data-testid="item-popup"
          aria-describedby={undefined}
          onOpenAutoFocus={event => {
            if (event.currentTarget instanceof HTMLElement) event.currentTarget.scrollIntoView({ block: 'nearest' })
          }}
          onCloseAutoFocus={onCloseAutoFocus}
          className="absolute right-1 top-full z-20 w-80 max-w-full rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg focus:outline-none"
        >
          <Popup.Title className="sr-only">More for {item.name}</Popup.Title>
          {entries}
        </Popup.Content>
      )}
    </Popup.Root>
  )
}
