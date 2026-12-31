'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { parseAmount } from '../amounts'
import { CheckInput } from '../blocks'
import type { ItemChange, StoreSection, TripItem } from '../data/types'
import { StoreAmountIcon } from '../icons'
import { neededAmount, shownAmounts, type MergeChoice } from '../merged-items'
import { Tag } from '../tags'
import { AMOUNT_PROBLEM } from './add-item-bar'
import { ItemMenu, type ItemActions } from './item-menu'
import { ItemDetails } from './item-source'

export function NeedsMoreTag({ item }: { item: TripItem }) {
  return (
    <Tag tone="warn" data-testid={`needs-more-${item.id}`}>
      Needs more: recipes now call for {neededAmount(item) || 'more'}
    </Tag>
  )
}

/** Changes when the row itself moves; see `useKeepPlace`. */
const placeOf = (item: TripItem) => `${item.section} ${item.isChecked}`

/** What to buy, with a sign where the app worked it out from the recipes' amounts. */
export function ItemAmount({ item, className }: { item: TripItem; className?: string }) {
  const { amount, isConverted } = shownAmounts(item)
  if (!amount) return null
  return (
    <span data-testid={`item-amount-${item.id}`} className={cn('tabular-nums', className)}>
      {isConverted && (
        <span role="img" aria-label="Store amount:" title="Converted to a store amount">
          <StoreAmountIcon aria-hidden className="mr-1.5 inline h-4 w-4 align-[-0.15em] text-green-700" />
        </span>
      )}
      {amount}
    </span>
  )
}

/** What a row needs for merging. */
export interface RowMerging {
  /** Set while the item to merge another one with is chosen. */
  pick?: { withName: string; isFrom: boolean; onPick: () => void }
  merges: MergeChoice[]
  onSeparate?: (choice: MergeChoice) => void
}

/** One item to buy. The name's label covers the row up to the menu, so a tap on it checks the item off. */
export function ItemRow({ rowKey, item, sections, onCheck, actions, merging }: {
  rowKey: string
  item: TripItem
  sections: StoreSection[]
  /** Left out, with `actions`, on a finished trip. */
  onCheck?: (isChecked: boolean) => void
  actions?: ItemActions
  merging?: RowMerging
}) {
  const detailsId = useId()
  const checkId = useId()
  const { recipes } = shownAmounts(item)
  const pick = merging?.pick
  const isEdited = item.sourceKey !== null && (item.userEditedQuantity || item.userEditedName)
  const text = cn(item.isChecked && 'line-through', (item.isChecked || item.isOptional) && 'text-muted-foreground', item.isOptional && 'italic')
  return (
    <li
      data-testid={`item-${item.id}`}
      data-place={placeOf(item)}
      className={cn('relative flex items-center pr-1', pick?.isFrom && 'bg-blue-50')}
    >
      <div className="relative isolate flex min-h-15 min-w-0 flex-1 touch-manipulation items-center gap-3 py-2 pl-3 pr-2 md:min-h-12">
        <CheckInput
          id={checkId}
          data-testid={`item-check-${item.id}`}
          data-focus-id={`check-${rowKey}`}
          aria-label={`${item.name} bought`}
          aria-describedby={detailsId}
          checked={item.isChecked}
          disabled={!onCheck}
          onChange={event => onCheck?.(event.target.checked)}
          className="relative z-10 h-6 w-6 md:h-5 md:w-5"
        />
        <span className="min-w-0 flex-1">
          <label
            htmlFor={checkId}
            className={cn('block break-words first-letter:uppercase after:absolute after:inset-0', onCheck && 'cursor-pointer', text)}
          >
            {item.name}
          </label>
          <span id={detailsId} className="block break-words text-sm text-muted-foreground">
            {item.noLongerNeeded ? (
              <Tag data-testid={`not-needed-${item.id}`}>No longer needed</Tag>
            ) : (
              <ItemDetails
                item={item}
                before={<>{item.isOptional && 'Optional · '}{recipes && `Recipes: ${recipes} · `}</>}
                merges={merging?.merges}
                onSeparate={merging?.onSeparate}
              />
            )}
            {item.needsMore && <> <NeedsMoreTag item={item} /></>}
            {isEdited && <> <Tag>edited</Tag></>}
          </span>
        </span>
        <label
          htmlFor={checkId}
          className={cn(
            // Above the name's label, so that the sign's tooltip shows.
            'relative z-10 max-w-[40%] break-words text-right font-medium', onCheck && 'cursor-pointer', text,
            // Leaves the name room beside "Merge here".
            pick && !pick.isFrom && 'max-md:hidden'
          )}
        >
          <ItemAmount item={item} />
        </label>
      </div>
      {pick && !pick.isFrom && (
        <Button
          variant="outline"
          size="sm"
          data-testid={`merge-here-${item.id}`}
          aria-label={`Merge ${pick.withName} with ${item.name}`}
          className="mr-1 shrink-0 max-md:h-11"
          onClick={pick.onPick}
        >
          Merge here
        </Button>
      )}
      {actions && !pick && <ItemMenu focusId={`menu-${rowKey}`} item={item} sections={sections} actions={actions} />}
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
  // As the row shows it, without the size of a package.
  const [startAmount] = useState(() => shownAmounts(item).amount.replace(/\s*\([^)]*\)/g, ''))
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
