'use client'

import { useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

/** One more line for a trip, read the same way as the pasted list. `onAdd` resolves to whether it was added. */
export function AddMeal({ isAdding, onAdd }: { isAdding: boolean; onAdd: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim() || isAdding) return
    if (await onAdd(text.trim())) setText('')
  }
  return (
    <form onSubmit={submit} className="space-y-1.5 print:hidden">
      <label htmlFor="add-meal" className="block text-sm font-medium">Add another meal</label>
      <div className="flex gap-2">
        <Input
          id="add-meal"
          autoComplete="off"
          className="max-md:h-11"
          maxLength={500}
          placeholder="Tacos: ground beef, salsa"
          data-testid="add-meal-input"
          value={text}
          readOnly={isAdding}
          onChange={event => setText(event.target.value)}
        />
        <Button type="submit" variant="outline" className="max-md:h-11" data-testid="add-meal-btn" disabled={isAdding || !text.trim()}>
          {isAdding && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {isAdding ? 'Matching…' : 'Add'}
        </Button>
      </div>
    </form>
  )
}
