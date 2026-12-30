'use client'

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog, LoadingBlock, TripScreen, tripName } from '@/components/trips'
import { showError, tripsApi, useTripList } from '@/components/trips/data'
import { useToday } from '@/components/trips/use-today'

const MAX_TEXT = 10_000
const SLOW_AFTER_MS = 8000

interface Draft {
  label: string
  /** "" when it was cleared; null for today, until the user chooses. */
  startDate: string | null
  endDate: string
  text: string
}
const BLANK: Draft = { label: '', startDate: null, endDate: '', text: '' }

/** Paste what to cook. The app then matches it, and the review screen shows how. */
export function NewTripScreen({ fromTripId }: { fromTripId: string | null }) {
  const [initial, setInitial] = useState<Draft | null>(fromTripId ? null : BLANK)

  useEffect(() => {
    if (!fromTripId) return
    let isCurrent = true
    void tripsApi.get(fromTripId).then(result => {
      if (!isCurrent) return
      if (!result.ok) showError(`Your earlier list could not be loaded. ${result.message}`)
      if (!result.ok) return setInitial(BLANK)
      const { label, startDate, endDate, pastedText, status } = result.data
      setInitial({
        label: label ?? '',
        text: pastedText ?? '',
        // The dates of a trip that is past its review are over.
        ...(status === 'REVIEW'
          ? { startDate: startDate?.slice(0, 10) ?? '', endDate: endDate?.slice(0, 10) ?? '' }
          : { startDate: BLANK.startDate, endDate: BLANK.endDate }),
      })
    })
    return () => {
      isCurrent = false
    }
  }, [fromTripId])

  return (
    <TripScreen
      title="New trip"
      description="Paste what you plan to cook. You review the matches before the list is built."
    >
      {initial ? <NewTripForm initial={initial} /> : <LoadingBlock />}
    </TripScreen>
  )
}

const isReversed = (start: string, end: string) => start !== '' && end !== '' && end < start
/** While a year is typed, the field gives years such as 0002. */
const isWholeYear = (date: string) => date >= '1000'

/** What keeps the list from being sent, or null. */
function findProblem({ text }: Draft): string | null {
  if (text.length > MAX_TEXT) {
    return `The list is too long: ${text.length.toLocaleString('en-US')} of ${MAX_TEXT.toLocaleString('en-US')} characters.`
  }
  return null
}

function NewTripForm({ initial }: { initial: Draft }) {
  const router = useRouter()
  const { data: trips } = useTripList()
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [isSending, setIsSending] = useState(false)
  /** The name of the trip under review that this one would replace, while asking. */
  const [replacing, setReplacing] = useState<string | null>(null)

  const today = useToday()
  const startDate = draft.startDate ?? today
  const { endDate } = draft
  const endField = useRef<HTMLInputElement>(null)
  const dateErrorId = useId()
  /** Shown beside the dates at once: the start date may be one the user never touched. */
  const hasDateError = isReversed(startDate, endDate) && isWholeYear(startDate) && isWholeYear(endDate)

  const set = (field: keyof Draft) => (event: { target: { value: string } }) =>
    setDraft({ ...draft, [field]: event.target.value })

  const send = async (isConfirmed: boolean) => {
    const problem = findProblem(draft)
    setError(problem)
    setReplacing(null)
    if (problem) return
    if (isReversed(startDate, endDate)) {
      if (!hasDateError) setError('Check the years of the two dates.')
      endField.current?.focus()
      return
    }
    setIsSending(true)

    if (!isConfirmed) {
      // Asked now, not when the page loaded: a review may have been started elsewhere since.
      const list = await tripsApi.list()
      if (!list.ok || list.data.review) {
        setIsSending(false)
        if (!list.ok) setError(list.message)
        else if (list.data.review) setReplacing(tripName(list.data.review))
        return
      }
    }
    const result = await tripsApi.create({
      text: draft.text,
      label: draft.label.trim() || null,
      startDate: startDate || null,
      endDate: endDate || null,
    })
    if (!result.ok) {
      setIsSending(false)
      setError(result.message)
      return
    }
    // The button stays off until the next screen is there.
    router.push(`/trips/${result.data.id}/review`)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!isSending) void send(false)
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {trips?.review && (
        <p data-testid="review-waiting" className="rounded-md border bg-card px-4 py-3 text-sm">
          {tripName(trips.review)} is still in review.{' '}
          <Link href={`/trips/${trips.review.id}/review`} className="font-medium underline underline-offset-2">
            Continue review
          </Link>
        </p>
      )}
      <fieldset disabled={isSending} className="min-w-0 space-y-5">
        <Field label="Trip label (optional)">
          {id => (
            <Input
              id={id}
              autoComplete="off"
              maxLength={200}
              data-testid="trip-label"
              placeholder={startDate
                ? tripName({ label: null, startDate, createdAt: startDate })
                : 'For example: Holiday week'}
              value={draft.label}
              onChange={set('label')}
            />
          )}
        </Field>
        <div className="space-y-1.5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Start date (optional)">
              {id => (
                <Input id={id} type="date" data-testid="trip-start" value={startDate} onChange={set('startDate')} />
              )}
            </Field>
            <Field label="End date (optional)">
              {id => (
                <Input
                  ref={endField}
                  id={id}
                  type="date"
                  data-testid="trip-end"
                  aria-invalid={hasDateError}
                  aria-describedby={hasDateError ? dateErrorId : undefined}
                  value={endDate}
                  onChange={set('endDate')}
                />
              )}
            </Field>
          </div>
          {hasDateError && (
            <p id={dateErrorId} role="alert" data-testid="trip-dates-error" className="text-sm font-medium text-destructive">
              The end date is before the start date. Change one of them, or clear the start date.
            </p>
          )}
        </div>
        <Field label="Recipes, meals and loose items, one per line">
          {id => (
            // Tab moves on to the next control. Pasted tabs are kept: they show what belongs to a meal.
            <Textarea
              id={id}
              rows={16}
              data-testid="paste-input"
              spellCheck={false}
              className="[tab-size:4]"
              placeholder="Leave empty to build a list from recurring buys and universal items only"
              value={draft.text}
              onChange={set('text')}
            />
          )}
        </Field>
        <FormatHint />
      </fieldset>
      {error && (
        <p role="alert" data-testid="new-trip-error" className="text-sm font-medium text-destructive">{error}</p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" size="lg" data-testid="resolve-btn" disabled={isSending}>
          {isSending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {isSending ? 'Matching recipes…' : 'Resolve recipes'}
        </Button>
        {isSending && <SlowNotice />}
      </div>

      <ConfirmDialog
        open={replacing !== null}
        title="Replace the trip in review?"
        confirmLabel="Replace it"
        confirmTestId="confirm-replace-btn"
        cancelTestId="cancel-replace-btn"
        onConfirm={() => void send(true)}
        onCancel={() => setReplacing(null)}
      >
        {replacing} is still in review. Its matches and the choices you made there will be lost.
      </ConfirmDialog>
    </form>
  )
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      {children(id)}
    </div>
  )
}

const EXAMPLE = [
  'White Chicken Chili (Paprika)',
  'Burgers',
  '\tRed onion',
  '\tFrozen fries',
  'Tacos: ground beef, salsa',
  'Misc Items',
  '\tEggs',
  'Costco',
  '\tFrozen veggies',
].join('\n')

function FormatHint() {
  return (
    <details data-testid="format-hint" className="text-sm text-muted-foreground">
      <summary className="w-fit cursor-pointer rounded font-medium focus-visible:outline-2 focus-visible:outline-ring">
        How to write the list
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>One meal per line. Put its ingredients under it, indented or starting with a dash.</li>
        <li>Add (Paprika) or (YouTube) to say where the recipe is.</li>
        <li>Headers like &quot;Misc Items&quot; or &quot;Costco&quot; hold loose items.</li>
      </ul>
      <pre className="mt-2 overflow-x-auto rounded-md border bg-card p-3 text-xs [tab-size:4]">{EXAMPLE}</pre>
    </details>
  )
}

/** Matching can wait for the AI, so say that it is still going. */
function SlowNotice() {
  const [isSlow, setIsSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <span role="status" className="text-sm text-muted-foreground">
      {isSlow ? 'Still matching. A long list can take up to a minute.' : 'Reading your list and looking up recipes.'}
    </span>
  )
}
