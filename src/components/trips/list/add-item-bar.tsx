'use client'

import { useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { parseAmount } from '../amounts'
import type { NewItem } from '../data/types'

export const AMOUNT_PROBLEM = 'Enter an amount such as 2, 1½ cups or 3 cans.'

/** Name and optional amount. Stays at the top of a narrow screen while the list scrolls. */
export function AddItemBar({ onAdd }: {
  /** Resolves to whether the item was stored. */
  onAdd: (item: NewItem) => Promise<boolean>
}) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [problem, setProblem] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)
  const amountInput = useRef<HTMLInputElement>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const parsed = parseAmount(amount)
    if (!name.trim() || !parsed) {
      setProblem(name.trim() ? AMOUNT_PROBLEM : 'Type an item name first.')
      ;(name.trim() ? amountInput : nameInput).current?.focus()
      return
    }
    setProblem('')
    setName('')
    setAmount('')
    nameInput.current?.focus()
    if (await onAdd({ name: name.trim(), ...parsed })) return
    // Give the text back, unless the next item is already being typed.
    if (nameInput.current?.value === '' && amountInput.current?.value === '') {
      setName(name)
      setAmount(amount)
    }
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="sticky top-0 z-10 -mx-6 border-b bg-gray-50 px-6 py-2 sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 print:hidden"
    >
      <div className="flex gap-2">
        <Input
          ref={nameInput}
          data-testid="add-item-name"
          aria-label="Item name"
          aria-describedby={problem ? 'add-item-problem' : undefined}
          placeholder="Add an item"
          autoComplete="off"
          maxLength={200}
          value={name}
          onChange={event => setName(event.target.value)}
          className="h-11 min-w-0 flex-1 text-base sm:h-10 sm:text-sm"
        />
        <Input
          ref={amountInput}
          data-testid="add-item-qty"
          aria-label="Amount, optional"
          aria-describedby={problem ? 'add-item-problem' : undefined}
          placeholder="Amount"
          autoComplete="off"
          maxLength={40}
          value={amount}
          onChange={event => setAmount(event.target.value)}
          className="h-11 w-24 shrink-0 text-base sm:h-10 sm:w-32 sm:text-sm"
        />
        <Button type="submit" data-testid="add-item-btn" className="h-11 shrink-0 sm:h-10">Add</Button>
      </div>
      {problem && <p id="add-item-problem" role="alert" className="mt-1 text-sm text-red-700">{problem}</p>}
    </form>
  )
}
