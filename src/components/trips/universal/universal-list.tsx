'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight, Pencil, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import {
  CheckInput, EmptyBlock, ErrorBlock, LoadingBlock, Tag, TripScreen, formatAmount, listItems, sectionLabel,
} from '@/components/trips'
import { showMessage, showUndo, useUniversalItems, useUniversalSync, type UniversalListItem } from '@/components/trips/data'
import { StickyBar } from '../sticky-bar'
import { SyncNotice } from '../sync-notice'
import { useKeepPlace } from '../use-keep-place'
import { ItemForm, NO_FIELDS, type ItemFields, type ItemValues } from './item-form'

export function UniversalList() {
  const store = useUniversalItems()
  const { items, error, refresh, addItem, updateItem, removeItem } = store
  // The trip is only for the "on this trip" tags; without an answer they are left out.
  const { activeTrip, problem, pollNow: refreshTrip } = useUniversalSync(store, { around: useKeepPlace() })
  const [draft, setDraft] = useState(NO_FIELDS)
  const [isBoughtOpen, setIsBoughtOpen] = useState(false)
  /** Being edited, as they were when the edit began: they stay in place whatever happens to them elsewhere. */
  const [editing, setEditing] = useState<UniversalListItem[]>([])

  const onTrip = new Set(activeTrip ? listItems(activeTrip).map(item => item.universalItemId) : [])
  const isHeld = (item: UniversalListItem) => editing.some(({ id }) => id === item.id)
  const open = [...(items ?? []).filter(item => !item.boughtAt && !isHeld(item)), ...editing]
  if (editing.length > 0) open.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const bought = (items ?? [])
    .filter(item => item.boughtAt && !isHeld(item))
    .sort((a, b) => (b.boughtAt ?? '').localeCompare(a.boughtAt ?? ''))

  const add = async (values: ItemValues) => {
    const entered = draft
    // Cleared at once, so that the next item can be typed while this one is being saved.
    setDraft(NO_FIELDS)
    const result = await addItem(values)
    if (result.ok) refreshTrip()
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
      onEditing={isOn => setEditing(current => [...current.filter(({ id }) => id !== item.id), ...(isOn ? [item] : [])])}
      onEdit={async values => {
        // Only what was changed, so that nothing the other shopper changed meanwhile is overwritten.
        const change = Object.fromEntries(
          Object.entries(values).filter(([field, value]) => value !== item[field as keyof ItemValues])
        ) as Partial<ItemValues>
        if (Object.keys(change).length === 0) return true
        const result = await updateItem(item.id, change)
        if (result.ok) refreshTrip()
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
        <StickyBar>
          <ItemForm idPrefix="universal-add" fields={draft} onChange={setDraft} onSubmit={add}>
            <Button type="submit" data-testid="universal-add-btn" className="max-md:h-11" disabled={!draft.name.trim()}>Add</Button>
          </ItemForm>
        </StickyBar>
        {open.length > 0
          ? <Card><ul data-testid="universal-open" className="divide-y">{open.map(row)}</ul></Card>
          : <EmptyBlock title="Nothing waiting to be bought">Items you add here show up on every trip.</EmptyBlock>}
        {bought.length > 0 && (
          <section className="space-y-2">
            <Button
              variant="ghost"
              className="-ml-3 gap-1 px-3 max-md:h-11"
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
      notice={<SyncNotice problem={problem} />}
    >
      {content()}
    </TripScreen>
  )
}

function ItemRow({ item, isOnTrip, onBought, onEditing, onEdit, onRemove }: {
  item: UniversalListItem
  isOnTrip: boolean
  onBought: (isBought: boolean) => void
  /** The form was opened or closed. */
  onEditing: (isOn: boolean) => void
  /** Resolves to whether it was saved. */
  onEdit: (values: ItemValues) => Promise<boolean>
  onRemove: () => void
}) {
  const [edit, setEdit] = useState<ItemFields | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const isBought = item.boughtAt !== null
  const amount = formatAmount(item.quantity, item.unit)
  const place = String(isBought)

  if (edit) {
    const close = () => {
      setEdit(null)
      onEditing(false)
    }
    const save = async (values: ItemValues) => {
      setIsSaving(true)
      const isSaved = await onEdit(values)
      setIsSaving(false)
      if (isSaved) close()
    }
    return (
      <li data-testid={`universal-item-${item.id}`} data-place={place} className="p-3">
        <ItemForm idPrefix="universal-edit" fields={edit} onChange={setEdit} onSubmit={save}>
          <Button type="submit" className="max-md:h-11" data-testid="universal-edit-save" disabled={isSaving}>Save</Button>
          <Button type="button" variant="ghost" className="max-md:h-11" disabled={isSaving} onClick={close}>Cancel</Button>
        </ItemForm>
      </li>
    )
  }

  return (
    <li data-testid={`universal-item-${item.id}`} data-place={place} className="flex min-h-15 items-center pr-1 md:min-h-14 md:gap-1 md:px-3 md:py-1.5">
      <label className="flex min-w-0 flex-1 cursor-pointer touch-manipulation items-center gap-3 max-md:min-h-15 max-md:pl-3 py-1.5">
        <CheckInput
          className="h-6 w-6 md:h-5 md:w-5"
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
          className="shrink-0 max-md:h-12 max-md:w-11"
          data-testid={`universal-edit-${item.id}`}
          aria-label={`Edit ${item.name}`}
          // An item still being added gets a new id, which would close the form.
          disabled={item.id.startsWith('new-')}
          onClick={() => {
            setEdit({ name: item.name, amount, section: item.section })
            onEditing(true)
          }}
        >
          <Pencil className="h-4 w-4" />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        className="shrink-0 max-md:h-12 max-md:w-11"
        data-testid={`universal-remove-${item.id}`}
        aria-label={`Remove ${item.name}`}
        onClick={onRemove}
      >
        <X className="h-4 w-4" />
      </Button>
    </li>
  )
}
