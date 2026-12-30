'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { formatAmount, parseAmount } from '../amounts'
import { CheckInput } from '../blocks'
import type { ItemChange, StoreSection, TripItem } from '../data/types'
import { Tag } from '../tags'
import { AMOUNT_PROBLEM } from './add-item-bar'
import { ItemMenu, type ItemActions } from './item-menu'
import { itemSource } from './list-view'

export function NeedsMoreTag({ item }: { item: TripItem }) {
  return (
    <Tag tone="warn" data-testid={`needs-more-${item.id}`}>
      Needs more: recipes now call for {formatAmount(item.derivedQuantity, item.derivedUnit) || 'more'}
    </Tag>
  )
}

/** Changes when the row itself moves; see `useKeepPlace`. */
const placeOf = (item: TripItem) => `${item.section} ${item.isChecked}`

/** One item to buy. The label covers everything but the menu, so a tap on the row checks it off. */
export function ItemRow({ rowKey, item, sections, checkedBy, onCheck, actions }: {
  rowKey: string
  item: TripItem
  sections: StoreSection[]
  /** The other person who checked it off, if one did. */
  checkedBy: string | null
  /** Left out, with `actions`, on a finished trip. */
  onCheck?: (isChecked: boolean) => void
  actions?: ItemActions
}) {
  const detailsId = useId()
  const isEdited = item.sourceKey !== null && (item.userEditedQuantity || item.userEditedName)
  const text = cn(item.isChecked && 'line-through', (item.isChecked || item.isOptional) && 'text-muted-foreground', item.isOptional && 'italic')
  return (
    <li data-testid={`item-${item.id}`} data-place={placeOf(item)} className="relative flex items-center pr-1">
      <label
        className={cn(
          'flex min-h-15 min-w-0 flex-1 touch-manipulation items-center gap-3 py-2 pl-3 pr-2 md:min-h-12',
          onCheck && 'cursor-pointer'
        )}
      >
        <CheckInput
          data-testid={`item-check-${item.id}`}
          data-focus-id={`check-${rowKey}`}
          aria-label={`${item.name} bought`}
          aria-describedby={detailsId}
          checked={item.isChecked}
          disabled={!onCheck}
          onChange={event => onCheck?.(event.target.checked)}
          className="h-6 w-6 md:h-5 md:w-5"
        />
        <span className="min-w-0 flex-1">
          <span className={cn('block break-words', text)}>{item.name}</span>
          <span id={detailsId} className="block break-words text-sm text-muted-foreground">
            {item.noLongerNeeded ? (
              <Tag data-testid={`not-needed-${item.id}`}>No longer needed</Tag>
            ) : (
              `${item.isOptional ? 'Optional · ' : ''}${itemSource(item)}`
            )}
            {item.needsMore && <> <NeedsMoreTag item={item} /></>}
            {isEdited && <> <Tag>edited</Tag></>}
            {checkedBy && <span data-testid={`checked-by-${item.id}`} className="block text-xs">Checked by {checkedBy}</span>}
          </span>
        </span>
        <span className={cn('max-w-[40%] break-words text-right text-sm tabular-nums', text)}>
          {formatAmount(item.quantity, item.unit)}
        </span>
      </label>
      {actions && <ItemMenu focusId={`menu-${rowKey}`} item={item} sections={sections} actions={actions} />}
    </li>
  )
}

/** The same row while its name and amount are being edited. */
export function EditItemRow({ item, onSave, onCancel }: {
  /** The item as it was when the edit began. */
  item: TripItem
  /** Gets only what was changed; null when nothing was. */
  onSave: (change: ItemChange | null) => void
  onCancel: () => void
}) {
  const startAmount = formatAmount(item.quantity, item.unit)
  const [name, setName] = useState(item.name)
  const [amount, setAmount] = useState(startAmount)
  const [problem, setProblem] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)
  const amountInput = useRef<HTMLInputElement>(null)
  const problemId = useId()

  useEffect(() => {
    nameInput.current?.focus()
    nameInput.current?.select()
  }, [])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const newName = name.trim()
    if (!newName) {
      setProblem('The item needs a name.')
      nameInput.current?.focus()
      return
    }
    const isAmountChanged = amount.trim() !== startAmount
    const parsed = isAmountChanged ? parseAmount(amount) : {}
    if (!parsed) {
      setProblem(AMOUNT_PROBLEM)
      amountInput.current?.focus()
      return
    }
    const change: ItemChange = { ...(newName !== item.name && { name: newName }), ...parsed }
    onSave(Object.keys(change).length > 0 ? change : null)
  }

  return (
    <li data-testid={`item-${item.id}`} data-place={placeOf(item)} className="p-2">
      <form
        onSubmit={submit}
        noValidate
        onKeyDown={event => {
          if (event.key === 'Escape') onCancel()
        }}
        className="flex flex-wrap gap-2"
      >
        <Input
          ref={nameInput}
          data-testid="item-edit-name"
          aria-label="Item name"
          aria-describedby={problem ? problemId : undefined}
          autoComplete="off"
          maxLength={200}
          value={name}
          onChange={event => setName(event.target.value)}
          className="h-11 min-w-0 flex-[2_1_10rem] max-md:basis-full md:h-10"
        />
        <Input
          ref={amountInput}
          data-testid="item-edit-qty"
          aria-label="Amount"
          aria-describedby={problem ? problemId : undefined}
          placeholder="Amount"
          autoComplete="off"
          maxLength={40}
          value={amount}
          onChange={event => setAmount(event.target.value)}
          className="h-11 min-w-0 flex-[1_1_6rem] md:h-10"
        />
        <Button type="submit" data-testid="item-edit-save" className="h-11 md:h-10">Save</Button>
        <Button type="button" variant="ghost" data-testid="item-edit-cancel" className="h-11 md:h-10" onClick={onCancel}>
          Cancel
        </Button>
      </form>
      {problem && <p id={problemId} role="alert" className="mt-1 text-sm text-red-700">{problem}</p>}
    </li>
  )
}
