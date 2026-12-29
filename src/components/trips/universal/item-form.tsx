'use client'

import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { STORE_SECTIONS } from '@/lib/constants'
import { cn } from '@/lib/utils'
import { parseAmount } from '@/components/trips'
import type { StoreSection } from '@/components/trips/data'
import { NativeSelect } from '@/components/trips/settings/native-select'

export interface ItemFields {
  name: string
  amount: string
  /** '' lets the server choose one from the name. */
  section: StoreSection | ''
}

export const NO_FIELDS: ItemFields = { name: '', amount: '', section: '' }

export interface ItemValues {
  name: string
  quantity: number | null
  unit: string | null
  section?: StoreSection
}

/** Name, amount and section of a universal item, for adding (`universal-add-…`) and editing (`universal-edit-…`). */
export function ItemForm({ idPrefix, fields, onChange, onSubmit, children }: {
  idPrefix: 'universal-add' | 'universal-edit'
  fields: ItemFields
  onChange: (fields: ItemFields) => void
  onSubmit: (values: ItemValues) => void
  /** The buttons. */
  children: ReactNode
}) {
  const isAdding = idPrefix === 'universal-add'
  const errorId = useId()
  const [error, setError] = useState<string | null>(null)

  const change = (part: Partial<ItemFields>) => {
    setError(null)
    onChange({ ...fields, ...part })
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const name = fields.name.trim()
    if (!name) return setError('Enter a name.')
    const amount = parseAmount(fields.amount)
    if (!amount) return setError('Enter an amount such as "2", "1½ lb" or "3 cans".')
    onSubmit({ name, ...amount, section: fields.section || undefined })
  }

  return (
    <form onSubmit={submit} className="w-full space-y-2">
      <div className="flex flex-wrap gap-2">
        <Input
          aria-label="Item name"
          placeholder="Add an item"
          autoComplete="off"
          maxLength={200}
          data-testid={`${idPrefix}-name`}
          // On a phone the bar for adding is one row; the section is chosen by the server and can be edited.
          className={cn('min-w-0 flex-1 max-md:h-11', isAdding ? 'basis-24 md:basis-48' : 'basis-48')}
          value={fields.name}
          onChange={event => change({ name: event.target.value })}
        />
        <Input
          aria-label="Amount, optional"
          placeholder="Amount"
          autoComplete="off"
          maxLength={40}
          data-testid={`${idPrefix}-qty`}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          className={cn('w-28 max-md:h-11', isAdding && 'max-md:w-24')}
          value={fields.amount}
          onChange={event => change({ amount: event.target.value })}
        />
        <NativeSelect
          aria-label="Store section"
          data-testid={`${idPrefix}-section`}
          className={cn('min-w-0 flex-1 basis-36 max-md:h-11 md:flex-none', isAdding && 'max-md:hidden')}
          value={fields.section}
          onChange={event => change({ section: event.target.value as ItemFields['section'] })}
        >
          {isAdding && <option value="">Section: automatic</option>}
          {STORE_SECTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </NativeSelect>
        {children}
      </div>
      {error && <p id={errorId} role="alert" className="text-sm text-red-700">{error}</p>}
    </form>
  )
}
