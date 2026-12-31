'use client'

import { useId, useState, type ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Line } from '../data'
import { readWebAddress } from './review-view'

/** A field that saves a line's web address when it is left. Returns the address that is typed now. */
function useAddress(line: Line, onSave: (sourceUrl: string | null) => void) {
  const [text, setText] = useState(line.sourceUrl ?? '')
  const [isInvalid, setIsInvalid] = useState(false)
  const address = readWebAddress(text)
  const save = () => {
    setIsInvalid(address === null)
    if (address === null) return
    setText(address)
    if (address !== (line.sourceUrl ?? '')) onSave(address || null)
  }
  return { text, setText, address, isInvalid: isInvalid && address === null, save }
}

function AddressInput({ id, testId, placeholder, field }: {
  id: string
  testId: string
  placeholder: string
  field: ReturnType<typeof useAddress>
}) {
  return (
    <>
      <Input
        id={id}
        inputMode="url"
        autoComplete="off"
        maxLength={2000}
        placeholder={placeholder}
        data-testid={testId}
        value={field.text}
        aria-invalid={field.isInvalid}
        aria-describedby={field.isInvalid ? `${id}-error` : undefined}
        onChange={event => field.setText(event.target.value)}
        onBlur={field.save}
        onKeyDown={event => event.key === 'Enter' && field.save()}
      />
      {field.isInvalid && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          Enter a web address, for example https://example.com/recipe
        </p>
      )}
    </>
  )
}

/** For a recipe that isn't in Paprika yet: open its page, save it with the bookmarklet, then re-sync. */
export function LinkPanel({ index, line, onSave, resync }: {
  index: number
  line: Line
  onSave: (sourceUrl: string | null) => void
  resync: ReactNode
}) {
  const id = useId()
  const field = useAddress(line, onSave)
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor={id} className="block text-sm font-medium">Recipe web address</label>
        <div className="flex flex-wrap gap-2">
          <div className="min-w-0 flex-1 basis-48 space-y-1.5">
            <AddressInput id={id} testId={`url-input-${index}`} placeholder="Paste a link" field={field} />
          </div>
          {field.address && (
            <Button variant="outline" asChild>
              <a href={field.address} target="_blank" rel="noopener noreferrer" data-testid={`open-page-${index}`}>
                Open page<ExternalLink className="ml-2 h-4 w-4" />
              </a>
            </Button>
          )}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Open the page, click your Paprika bookmarklet there to save the recipe, then re-sync.
      </p>
      {resync}
    </div>
  )
}

/** The optional link kept with a simple meal that was found on the web. */
export function MealLink({ index, line, source, onSave }: {
  index: number
  line: Line
  source: string
  onSave: (sourceUrl: string | null) => void
}) {
  const id = useId()
  const field = useAddress(line, onSave)
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{source} link (optional)</label>
      <AddressInput id={id} testId={`link-input-${index}`} placeholder="Paste the link to keep it with this meal" field={field} />
    </div>
  )
}
