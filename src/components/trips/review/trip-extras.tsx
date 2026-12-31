'use client'

import { X } from 'lucide-react'
import Link from 'next/link'
import { RecurringIcon } from '@/components/household-icons'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { formatAmount } from '../amounts'
import { CheckInput, SectionHeading } from '../blocks'
import { useUniversalItems, type Disposition, type LooseItem, type Trip, type TripChange } from '../data'
import { SegmentedControl } from '../segmented-control'
import { Tag } from '../tags'
import { sectionLabel, slug } from '../trip-view'
import { listedRecurringIds } from './review-view'

type Save = (change: TripChange) => void

/** Pasted items that belong to no meal, and for how long to keep each. */
export function LooseItems({ items, onSave }: { items: LooseItem[]; onSave: Save }) {
  if (items.length === 0) return null
  return (
    <section className="space-y-3">
      <SectionHeading
        title="Loose items"
        count={items.length}
        description={'"Every trip" adds it to your recurring buys, "Until bought" keeps it on the universal list until you buy it once, and "This trip only" drops it when the trip ends.'}
      />
      <Card>
        <ul className="divide-y">
          {items.map(item => <LooseRow key={item.id} item={item} onSave={onSave} />)}
        </ul>
      </Card>
    </section>
  )
}

function LooseRow({ item, onSave }: { item: LooseItem; onSave: Save }) {
  const id = slug(item.name)
  return (
    <li data-testid={`loose-row-${id}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2">
      <span className="min-w-0 flex-1 basis-32 break-words text-sm font-medium">
        {item.name}{' '}
        {item.quantity !== undefined && (
          <span className="font-normal text-muted-foreground">{formatAmount(item.quantity, item.unit ?? null)}</span>
        )}{' '}
        {item.isSectionChosen && <Tag tone="info">{sectionLabel(item.section)}</Tag>}
      </span>
      {item.recurringItemId && item.disposition === 'RECURRING' ? (
        <Tag tone="ok"><RecurringIcon className="mr-1 inline h-3.5 w-3.5 align-[-0.15em]" />Already a recurring buy</Tag>
      ) : (
        <SegmentedControl<Disposition>
          className="order-last sm:order-none"
          label={`How long to keep ${item.name}`}
          value={item.disposition}
          onChange={disposition => onSave({ looseItems: [{ id: item.id, disposition }] })}
          options={[
            { value: 'RECURRING', label: 'Every trip', Icon: RecurringIcon, testId: `loose-every-${id}` },
            { value: 'UNIVERSAL', label: 'Until bought', testId: `loose-until-${id}` },
            { value: 'TRIP_ONLY', label: 'This trip only', testId: `loose-once-${id}` },
          ]}
        />
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-11 w-11 shrink-0 md:h-9 md:w-9"
        data-testid={`loose-remove-${id}`}
        aria-label={`Remove ${item.name}`}
        title="Remove"
        onClick={() => onSave({ looseItems: [{ id: item.id, remove: true }] })}
      >
        <X className="h-4 w-4" />
      </Button>
    </li>
  )
}

/** The household's recurring buys. Each tick is saved on the trip at once. */
export function RecurringBuys({ trip, onSave }: { trip: Trip; onSave: Save }) {
  const { recurringItems } = trip
  const ticked = recurringItems.filter(item => item.ticked).map(item => item.id)
  const listed = listedRecurringIds(trip)
  /** The amount for this trip: the one in the pasted list, else the saved one. */
  const amountOf = ({ id, quantity, unit }: Trip['recurringItems'][number]) => {
    const pasted = listed.has(id) ? trip.looseItems.find(item => item.recurringItemId === id) : undefined
    return pasted?.quantity === undefined ? formatAmount(quantity, unit) : formatAmount(pasted.quantity, pasted.unit ?? null)
  }
  return (
    <section className="space-y-3">
      <SectionHeading
        title="Recurring buys"
        Icon={RecurringIcon}
        count={recurringItems.length > 0 ? `${ticked.length} of ${recurringItems.length}` : undefined}
        description="Tick what you need this time."
      />
      <Card className="p-4">
        {recurringItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No recurring buys yet. Add them in{' '}
            <Link href="/settings" className="underline underline-offset-2">Settings</Link>.
          </p>
        ) : (
          <ul className="grid gap-x-6 sm:grid-cols-2">
            {recurringItems.map(item => (
              <li key={item.id}>
                <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
                  {/* A pasted item keeps its buy ticked, so that one is taken off under "Loose items". */}
                  <CheckInput
                    data-testid={`recurring-${slug(item.name)}`}
                    checked={item.ticked}
                    disabled={listed.has(item.id)}
                    onChange={event => onSave({
                      recurringItemIds: event.target.checked
                        ? [...ticked, item.id]
                        : ticked.filter(id => id !== item.id),
                    })}
                  />
                  <span className="min-w-0 break-words">
                    {item.name}{' '}
                    <span className="text-xs text-muted-foreground">
                      {[amountOf(item), listed.has(item.id) && 'in your list']
                        .filter(Boolean).join(', ')}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  )
}

/** What waits on the universal list. It joins every trip until it is bought. */
export function CarriedOver() {
  const { items, error, refresh } = useUniversalItems()
  const waiting = items?.filter(item => !item.boughtAt)
  return (
    <section className="space-y-3" data-testid="carried-over">
      <SectionHeading title="Carried over from the universal list" count={waiting?.length} />
      <Card className="p-4 text-sm">
        {waiting ? (
          waiting.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5">
              {waiting.map(item => <li key={item.id}><Tag tone="info">{item.name}</Tag></li>)}
            </ul>
          ) : (
            <p className="text-muted-foreground">Nothing waiting on the universal list.</p>
          )
        ) : error ? (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            {error.message}
            <Button type="button" variant="outline" size="sm" onClick={() => void refresh()}>Try again</Button>
          </div>
        ) : (
          <Skeleton className="h-6" />
        )}
      </Card>
    </section>
  )
}
