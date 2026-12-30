'use client'

import Link from 'next/link'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { formatAmount } from '../amounts'
import type { ItemChange, StoreSection, TripItem } from '../data/types'
import { STICKY_HEADING } from '../sticky-bar'
import { sectionLabel } from '../trip-view'
import type { ItemActions } from './item-menu'
import { EditItemRow, ItemRow } from './item-row'
import { itemSource, type Row, type SectionRows } from './list-view'

/** What the rows can do on the active trip; a finished one has none of it. */
export interface RowHandlers {
  editingKey: string | null
  onSaveEdit: (row: Row, change: ItemChange | null) => void
  onCancelEdit: (row: Row) => void
  onCheck: (row: Row, isChecked: boolean) => void
  actionsFor: (row: Row) => ItemActions
}

/** The list by store section, other stores last under their own heading. */
export function ListSections({ sections, sectionOrder, checkedBy, handlers }: {
  sections: SectionRows[]
  sectionOrder: StoreSection[]
  /** The name to show as having checked an item off, if any. */
  checkedBy: (item: TripItem) => string | null
  handlers?: RowHandlers
}) {
  const block = ({ section, rows, left }: SectionRows, Heading: 'h2' | 'h3') => (
    <section key={section} data-section={section} aria-label={sectionLabel(section)}>
      <div data-testid={`section-heading-${section}`} className={cn('flex items-baseline justify-between gap-2 px-1 md:mb-1', STICKY_HEADING)}>
        <Heading className="font-semibold">{sectionLabel(section)}</Heading>
        <span className="shrink-0 text-sm text-muted-foreground">{left > 0 ? `${left} left` : 'Done'}</span>
      </div>
      <Card>
        <ul className="divide-y">
          {rows.map(row =>
            handlers && row.key === handlers.editingKey ? (
              <EditItemRow
                key={row.key}
                item={row.item}
                onSave={change => handlers.onSaveEdit(row, change)}
                onCancel={() => handlers.onCancelEdit(row)}
              />
            ) : (
              <ItemRow
                key={row.key}
                rowKey={row.key}
                item={row.item}
                sections={sectionOrder}
                checkedBy={checkedBy(row.item)}
                onCheck={handlers && (isChecked => handlers.onCheck(row, isChecked))}
                actions={handlers?.actionsFor(row)}
              />
            )
          )}
        </ul>
      </Card>
    </section>
  )
  const others = sections.filter(s => s.isOtherStore)
  return (
    <>
      {sections.filter(s => !s.isOtherStore).map(s => block(s, 'h2'))}
      {others.length > 0 && <h2 className="border-t pt-4 text-lg font-semibold">Other stores</h2>}
      {others.map(s => block(s, 'h3'))}
    </>
  )
}

/** Ingredients left off because the household always has them. */
export function ExcludedItems({ items }: { items: TripItem[] }) {
  if (items.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No pantry staples were left off this trip.</p>
  }
  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">
        Left off because you always have them. Change this in <Link href="/settings" className="underline">Settings</Link>.
      </p>
      <Card>
        <ul className="divide-y">
          {items.map(item => (
            <li key={item.id} data-testid={`excluded-${item.id}`} className="flex min-h-12 items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block break-words">{item.name}</span>
                <span className="block break-words text-sm text-muted-foreground">{itemSource(item)}</span>
              </span>
              <span className="text-sm text-muted-foreground">{formatAmount(item.quantity, item.unit)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}
