'use client'

import { useLayoutEffect, useRef, useState, type ComponentProps, type ComponentType, type KeyboardEvent } from 'react'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { StoreSection, TripItem } from '../data/types'
import {
  EditItemIcon, HideItemIcon, KeepIcon, MergeIcon, MoveItemIcon, PantryIcon, RecurringIcon,
} from '../icons'
import { sectionLabel } from '../trip-view'
import { ACTION_LABELS, MOVE_NOTE, type ActionName, type ItemActions } from './item-actions'
import { useHeldMenu } from './use-held-menu'

/** When a row shows its icons: always, or only while it is pointed at or has the focus. */
export type RowIcons = 'always' | 'pointed'
export const ROW_ICONS: RowIcons = 'always'

/** For "pointed". Screens without a mouse keep the icons in sight. */
const HIDDEN_UNTIL_POINTED =
  '[@media(hover:hover)]:[li:not(:hover,:focus-within)_&:not(:has([data-state=open]))]:opacity-0'

const SIZE = 'h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11'

const ICONS: Record<ActionName, ComponentType<{ className?: string }>> = {
  merge: MergeIcon, edit: EditItemIcon, move: MoveItemIcon, keep: KeepIcon, hide: HideItemIcon,
  'hide-always': PantryIcon, recurring: RecurringIcon,
}

/**
 * The actions of an item as icons, for wide screens. One Tab stop: the arrow
 * keys, Home and End go from icon to icon. An action the item doesn't have
 * leaves its place empty, so that icons and amounts line up from row to row.
 */
export function ItemToolbar({ focusId, item, sections, actions, rowIcons = ROW_ICONS }: {
  /** Goes to the icon that is the Tab stop; see `useNextFocus`. */
  focusId: string
  item: TripItem
  sections: StoreSection[]
  actions: ItemActions
  rowIcons?: RowIcons
}) {
  const picker = useHeldMenu(actions.onMenu)
  const [lastUsed, setLastUsed] = useState<ActionName>('edit')
  const toolbar = useRef<HTMLDivElement>(null)
  const hasFocus = useRef(false)

  const isUniversal = item.origin === 'UNIVERSAL'
  const canKeep = item.origin === 'MANUAL'
  const isGone = (lastUsed === 'keep' && !canKeep)
    || (lastUsed === 'merge' && !actions.onMerge)
    || (isUniversal && (lastUsed === 'hide-always' || lastUsed === 'recurring'))
  const stop = isGone ? 'edit' : lastUsed

  // "Keep until bought" removes icons, also the one just pressed.
  useLayoutEffect(() => {
    if (hasFocus.current && document.activeElement === document.body) {
      toolbar.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true })
    }
  }, [item.origin])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // The section picker's keys arrive here too, although it is elsewhere on the page.
    if (!(event.target instanceof HTMLElement) || !event.currentTarget.contains(event.target)) return
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const buttons = [...event.currentTarget.querySelectorAll('button')]
    const at = buttons.findIndex(button => button === event.target)
    const next = {
      ArrowRight: (at + 1) % buttons.length,
      ArrowLeft: (at - 1 + buttons.length) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    buttons[next].focus()
  }

  const propsOf = (name: ActionName) => ({
    name,
    item,
    tabIndex: name === stop ? 0 : -1,
    'data-focus-id': name === stop ? focusId : undefined,
    onFocus: () => setLastUsed(name),
  })
  const place = <span aria-hidden className={SIZE} />

  return (
    <div
      ref={toolbar}
      role="toolbar"
      aria-label={`Actions for ${item.name}`}
      data-testid={`item-toolbar-${item.id}`}
      onKeyDown={onKeyDown}
      onFocus={() => { hasFocus.current = true }}
      onBlur={() => { hasFocus.current = false }}
      className={cn('flex shrink-0 print:hidden', rowIcons === 'pointed' && HIDDEN_UNTIL_POINTED)}
    >
      {canKeep ? <ActionButton {...propsOf('keep')} onClick={actions.onKeep} /> : place}
      {actions.onMerge && <ActionButton {...propsOf('merge')} onClick={actions.onMerge} />}
      <ActionButton {...propsOf('edit')} onClick={actions.onEdit} />
      <DropdownMenu open={picker.isOpen} onOpenChange={picker.setIsOpen}>
        <DropdownMenuTrigger asChild><ActionButton {...propsOf('move')} /></DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          collisionPadding={8}
          data-testid="section-picker"
          onCloseAutoFocus={picker.onCloseAutoFocus}
          className="max-h-(--radix-dropdown-menu-content-available-height) min-w-52 overflow-y-auto"
        >
          <DropdownMenuLabel className="pb-0">{ACTION_LABELS.move}</DropdownMenuLabel>
          <p className="px-2 pb-1.5 text-xs text-muted-foreground">{MOVE_NOTE}</p>
          <DropdownMenuRadioGroup value={item.section}>
            {sections.map(section => (
              <DropdownMenuRadioItem
                key={section}
                value={section}
                data-testid={`move-to-${section}`}
                className="pointer-coarse:min-h-11"
                onSelect={event => {
                  if (section === item.section) return
                  // Closed here instead, together with the move: the row then leaves this place.
                  event.preventDefault()
                  picker.run(() => actions.onMove(section))
                }}
              >
                {sectionLabel(section)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <ActionButton {...propsOf('hide')} onClick={actions.onHide} />
      {isUniversal ? <>{place}{place}</> : (
        <>
          <ActionButton {...propsOf('hide-always')} onClick={actions.onAlwaysHide} />
          <ActionButton
            {...propsOf('recurring')}
            title={actions.isRecurring
              ? `A recurring buy. ${actions.canUndoRecurring ? 'Press again to undo.' : 'Change it in Settings.'}`
              : ACTION_LABELS.recurring}
            aria-pressed={actions.isRecurring}
            onClick={actions.onRecurring}
          />
        </>
      )}
    </div>
  )
}

/** One icon. Pressed, it looks like the mark buttons of the review page. */
function ActionButton({ name, item, ...props }: { name: ActionName; item: TripItem } & Omit<ComponentProps<'button'>, 'name'>) {
  const Icon = ICONS[name]
  return (
    <button
      type="button"
      data-testid={`item-${name}-${item.id}`}
      aria-label={`${ACTION_LABELS[name]}: ${item.name}`}
      title={ACTION_LABELS[name]}
      {...props}
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        SIZE,
        props['aria-pressed']
          ? 'bg-green-100 text-green-800 ring-1 ring-inset ring-green-700'
          : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground'
      )}
    >
      <Icon className="h-4 w-4" />
    </button>
  )
}
