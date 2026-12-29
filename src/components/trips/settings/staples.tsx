'use client'

import { useState, type FormEvent } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ErrorBlock, LoadingBlock, slug } from '@/components/trips'
import { showUndo, staplesApi, useResource, type Staple, type StapleMode } from '@/components/trips/data'
import { NativeSelect } from './native-select'

const SUGGESTIONS = ['salt', 'pepper', 'olive oil', 'butter', 'garlic', 'onion']

const byName = (a: Staple, b: Staple) => a.ingredientName.localeCompare(b.ingredientName)
const withStaple = (staples: Staple[], stored: Staple) =>
  [...staples.filter(staple => staple.id !== stored.id), stored].sort(byName)

/** Pantry staples: add, remove, and choose what each one does to a trip's list. */
export function Staples() {
  const { data, error, refresh, mutate } = useResource(staplesApi.list)
  const [name, setName] = useState('')
  const [adding, setAdding] = useState<string | null>(null)
  // A removed staple stays stored, switched off.
  const staples = data?.filter(staple => staple.isActive)

  const add = async (newName: string, mode?: StapleMode) => {
    setAdding(newName)
    const result = await mutate({ send: () => staplesApi.save(newName, mode), commit: withStaple })
    setAdding(null)
    return result.ok
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (name.trim() && (await add(name.trim()))) setName('')
  }

  const setMode = (staple: Staple, mode: StapleMode) =>
    mutate({
      optimistic: all => all.map(other => (other.id === staple.id ? { ...other, mode } : other)),
      send: () => staplesApi.save(staple.ingredientName, mode),
      commit: withStaple,
    })

  const remove = (staple: Staple) => {
    const drop = (all: Staple[]) => all.filter(other => other.id !== staple.id)
    void mutate({ optimistic: drop, send: () => staplesApi.remove(staple.ingredientName), commit: drop })
    showUndo(`${staple.ingredientName} removed.`, () => void add(staple.ingredientName, staple.mode))
  }

  if (!staples) return error ? <ErrorBlock error={error} onRetry={refresh} /> : <LoadingBlock />

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="flex gap-2">
        <Input
          aria-label="New pantry staple"
          placeholder="e.g., salt, olive oil, pepper"
          autoComplete="off"
          maxLength={500}
          data-testid="staple-add-name"
          value={name}
          onChange={event => setName(event.target.value)}
        />
        <Button type="submit" data-testid="staple-add-btn" disabled={!name.trim() || adding !== null}>
          <Plus className="mr-2 h-4 w-4" />
          Add
        </Button>
      </form>

      {staples.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No pantry staples yet. Add items like salt, oil, and common spices.
        </p>
      ) : (
        <ul className="grid md:grid-cols-2 md:gap-x-8">
          {staples.map(staple => {
            const id = slug(staple.ingredientName)
            return (
              <li key={staple.id} data-testid={`staple-${id}`} className="flex items-center gap-2 border-b py-1.5">
                <span className="min-w-0 flex-1 break-words text-sm">{staple.ingredientName}</span>
                <NativeSelect
                  aria-label={`${staple.ingredientName} mode`}
                  data-testid={`staple-mode-${id}`}
                  value={staple.mode}
                  onChange={event => void setMode(staple, event.target.value as StapleMode)}
                >
                  <option value="ALWAYS_HAVE">Always have</option>
                  <option value="CHECK_FIRST">Check first</option>
                </NativeSelect>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  data-testid={`staple-remove-${id}`}
                  aria-label={`Remove ${staple.ingredientName}`}
                  onClick={() => remove(staple)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </li>
            )
          })}
        </ul>
      )}

      <div>
        <p className="mb-2 text-sm font-medium">Quick add:</p>
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map(item => (
            <Button
              key={item}
              variant="outline"
              size="sm"
              disabled={adding !== null || staples.some(staple => staple.ingredientName === item)}
              onClick={() => void add(item)}
            >
              + {item}
            </Button>
          ))}
        </div>
      </div>
    </div>
  )
}
