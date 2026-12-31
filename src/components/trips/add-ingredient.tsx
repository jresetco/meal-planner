'use client'

import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { showError } from './data'
import { AddIngredientIcon } from './icons'
import { ingredientLines } from './ingredient-lines'
import { countLabel } from './trip-view'

/**
 * A field for more ingredients. It has one line, and Enter adds what is typed.
 * Pasting several lines or pressing Shift+Enter makes it a box with one
 * ingredient per line, where Enter starts the next line and Ctrl/Cmd+Enter adds.
 */
export function AddIngredient({ index, onAdd, disabled = false }: {
  index: number
  /** Gets the lines without bullets and headings. Resolves to whether they were added; the field is then cleared. */
  onAdd: (lines: string[]) => Promise<boolean>
  disabled?: boolean
}) {
  const id = useId()
  const [text, setText] = useState('')
  const [isAdding, setIsAdding] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const isList = text.includes('\n')
  const lines = ingredientLines(text)
  const rows = isList ? Math.min(Math.max(text.split('\n').length, 4), 10) : 1
  const button = useRef<HTMLButtonElement>(null)

  // The box pushes its button down, on a phone under the bar at the bottom.
  useEffect(() => {
    if (rows > 1) button.current?.scrollIntoView({ block: 'nearest' })
  }, [rows])

  const submit = async (event: FormEvent | KeyboardEvent) => {
    event.preventDefault()
    if (disabled || isAdding || !text.trim()) return
    if (lines.length === 0) {
      showError('No ingredient found. Headings such as "Sauce:" are skipped.')
      return
    }
    setIsAdding(true)
    // The button is off without a text, and would lose the focus.
    field.current?.focus()
    if (await onAdd(lines)) setText('')
    setIsAdding(false)
  }

  const change = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const { value } = event.target
    const { inputType } = event.nativeEvent as InputEvent
    // One line copied together with its line break is still one line.
    const isPastedLine = inputType === 'insertFromPaste' && !isList && !value.trim().includes('\n')
    setText(isPastedLine ? value.replace(/\n/g, '') : value)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    if (!isList || event.ctrlKey || event.metaKey) void submit(event)
  }

  return (
    <form onSubmit={submit} className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        Add ingredients{' '}
        <span className="font-normal text-muted-foreground">{isList ? 'one per line' : 'type one or paste a list'}</span>
      </label>
      <div className={cn('flex gap-2', isList && 'flex-col items-start')}>
        <Textarea
          ref={field}
          id={id}
          rows={rows}
          placeholder="e.g. 2 cups rice"
          autoComplete="off"
          enterKeyHint={isList ? 'enter' : 'done'}
          data-testid={`ing-add-${index}`}
          className={cn('max-h-72 min-w-0 flex-1 resize-none max-md:max-h-44', isList ? 'min-h-28 shrink-0 flex-none' : 'min-h-10 overflow-hidden max-md:min-h-11')}
          value={text}
          readOnly={isAdding}
          onChange={change}
          onKeyDown={onKeyDown}
        />
        <Button
          ref={button}
          type="submit"
          variant="outline"
          className={cn('shrink-0 scroll-mb-28 max-md:h-11 max-md:px-3', isList && 'max-sm:w-full')}
          data-testid={`ing-add-btn-${index}`}
          disabled={disabled || isAdding || !text.trim()}
        >
          <AddIngredientIcon className="mr-1 h-4 w-4" />
          {!isList ? 'Add ingredient' : lines.length > 0 ? `Add ${countLabel(lines.length, 'ingredient')}` : 'Add ingredients'}
        </Button>
      </div>
    </form>
  )
}
