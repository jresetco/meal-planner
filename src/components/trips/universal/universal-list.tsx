'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight, Pencil, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import {
  CheckInput, EmptyBlock, ErrorBlock, LoadingBlock, Tag, TripScreen, formatAmount, listItems, sectionLabel,
} from '@/components/trips'
import { showMessage, showUndo, tripsApi, useResource, useUniversalItems, type UniversalListItem } from '@/components/trips/data'
import { ItemForm, NO_FIELDS, type ItemFields, type ItemValues } from './item-form'

export function UniversalList() {
  const { items, error, refresh, addItem, updateItem, removeItem } = useUniversalItems()
  // Only for the "on this trip" tags; without an answer they are left out.
  const { data: snapshot, refresh: refreshTrip } = useResource(() => tripsApi.active())
  const [draft, setDraft] = useState(NO_FIELDS)
  const [isBoughtOpen, setIsBoughtOpen] = useState(false)

  const activeTrip = snapshot?.changed ? snapshot.trip : null
  const onTrip = new Set(activeTrip ? listItems(activeTrip).map(item => item.universalItemId) : [])
  const open = items?.filter(item => !item.boughtAt) ?? []
  const bought = (items ?? [])
    .filter(item => item.boughtAt)
    .sort((a, b) => (b.boughtAt ?? '').localeCompare(a.boughtAt ?? ''))

  const add = async (values: ItemValues) => {
    const entered = draft
    // Cleared at once, so that the next item can be typed while this one is being saved.
    setDraft(NO_FIELDS)
    const result = await addItem(values)
    if (result.ok) void refreshTrip()
    else setDraft(current => (current.name ? current : entered))
  }

  const setBought = (item: UniversalListItem, isBought: boolean) => {
    void updateItem(item.id, { isBought }).then(refreshTrip)
    if (isBought) showUndo(`${item.name} marked bought.`, () => setBought(item, false))
  }

  const remove = (item: UniversalListItem) => {
    void removeItem(item.id).then(refreshTrip)
    if (item.boughtAt) showMessage(`${item.name} removed.`)
    else showUndo(`${item.name} removed.`, () => {
      const { name, quantity, unit, section } = item
      void addItem({ name, quantity, unit, section }).then(refreshTrip)
    })
  }

  const row = (item: UniversalListItem) => (
    <ItemRow
      key={item.id}
      item={item}
      isOnTrip={!item.boughtAt && onTrip.has(item.id)}
      onBought={isBought => setBought(item, isBought)}
      onEdit={async values => {
        const result = await updateItem(item.id, values)
        if (result.ok) void refreshTrip()
        return result.ok
      }}
      onRemove={() => remove(item)}
    />
  )

  const content = () => {
    if (!items) return error ? <ErrorBlock error={error} onRetry={refresh} /> : <LoadingBlock />
    const Chevron = isBoughtOpen ? ChevronDown : ChevronRight
    return (
      <>
        <ItemForm idPrefix="universal-add" fields={draft} onChange={setDraft} onSubmit={add}>
          <Button type="submit" data-testid="universal-add-btn" disabled={!draft.name.trim()}>Add</Button>
        </ItemForm>
        {open.length > 0
          ? <Card><ul data-testid="universal-open" className="divide-y">{open.map(row)}</ul></Card>
          : <EmptyBlock title="Nothing waiting to be bought">Items you add here show up on every trip.</EmptyBlock>}
        {bought.length > 0 && (
          <section className="space-y-2">
            <Button
              variant="ghost"
              className="-ml-3 gap-1 px-3"
              data-testid="universal-bought-toggle"
              aria-expanded={isBoughtOpen}
              onClick={() => setIsBoughtOpen(!isBoughtOpen)}
            >
              <Chevron className="h-4 w-4" />
              Bought ({bought.length})
            </Button>
            {isBoughtOpen && <Card><ul data-testid="universal-bought" className="divide-y">{bought.map(row)}</ul></Card>}
          </section>
        )}
      </>
    )
  }

  return (
    <TripScreen
      title="Universal list"
      description="Things to pick up whenever you see them. They stay on every trip until bought."
    >
      {content()}
    </TripScreen>
  )
}

function ItemRow({ item, isOnTrip, onBought, onEdit, onRemove }: {
  item: UniversalListItem
  isOnTrip: boolean
  onBought: (isBought: boolean) => void
  /** Resolves to whether it was saved. */
  onEdit: (values: ItemValues) => Promise<boolean>
  onRemove: () => void
}) {
  const [edit, setEdit] = useState<ItemFields | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const isBought = item.boughtAt !== null
  const amount = formatAmount(item.quantity, item.unit)

  if (edit) {
    const save = async (values: ItemValues) => {
      setIsSaving(true)
      const isSaved = await onEdit(values)
      setIsSaving(false)
      if (isSaved) setEdit(null)
    }
    return (
      <li data-testid={`universal-item-${item.id}`} className="p-3">
        <ItemForm idPrefix="universal-edit" fields={edit} onChange={setEdit} onSubmit={save}>
          <Button type="submit" data-testid="universal-edit-save" disabled={isSaving}>Save</Button>
          <Button type="button" variant="ghost" disabled={isSaving} onClick={() => setEdit(null)}>Cancel</Button>
        </ItemForm>
      </li>
    )
  }

  return (
    <li data-testid={`universal-item-${item.id}`} className="flex min-h-14 items-center gap-1 px-3 py-1.5">
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5">
        <CheckInput
          data-testid={`universal-check-${item.id}`}
          aria-label={`${item.name} bought`}
          checked={isBought}
          onChange={event => onBought(event.target.checked)}
        />
        <span className="min-w-0">
          <span className={cn('break-words font-medium', isBought && 'text-muted-foreground line-through')}>{item.name}</span>
          {amount && <span className="ml-2 text-sm text-muted-foreground">{amount}</span>}
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {sectionLabel(item.section)}
            {isOnTrip && <Tag tone="ok">on this trip</Tag>}
          </span>
        </span>
      </label>
      {!isBought && (
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0"
          data-testid={`universal-edit-${item.id}`}
          aria-label={`Edit ${item.name}`}
          // An item still being added gets a new id, which would close the form.
          disabled={item.id.startsWith('new-')}
          onClick={() => setEdit({ name: item.name, amount, section: item.section })}
        >
          <Pencil className="h-4 w-4" />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        className="shrink-0"
        data-testid={`universal-remove-${item.id}`}
        aria-label={`Remove ${item.name}`}
        onClick={onRemove}
      >
        <X className="h-4 w-4" />
      </Button>
    </li>
  )
}
