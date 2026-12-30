'use client'

import { Fragment, useId, useState, type ReactNode } from 'react'
import { RecurringIcon } from '@/components/household-icons'
import { Button } from '@/components/ui/button'
import { formatAmount } from '../amounts'
import type { TripItem } from '../data/types'
import { RECURRING, sourcesOf, type ItemSource as Source, type MergeChoice } from '../merged-items'
import { countLabel } from '../trip-view'
import { itemSources } from './list-view'

/** From here on the names of the recipes are counted, and shown when asked for. */
const MANY = 3

const Recurring = ({ name }: { name: string }) => (
  <span className="whitespace-nowrap"><RecurringIcon className="mr-1 inline h-3.5 w-3.5 align-[-0.15em]" />{name}</span>
)

/** Why an item is on the list, with the sign for recurring buys. */
export function ItemSource({ item, isShort = false }: {
  item: TripItem
  /** Say "4 recipes" for many. */
  isShort?: boolean
}) {
  const sources = itemSources(item)
  const recipes = sources.filter(source => !source.isRecurring)
  const names = isShort && recipes.length >= MANY
    ? [{ name: countLabel(recipes.length, 'recipe'), isRecurring: false }, ...sources.filter(source => source.isRecurring)]
    : sources
  return names.map(({ name, isRecurring }, i) => (
    <Fragment key={name}>
      {i > 0 && ', '}
      {isRecurring ? <Recurring name={name} /> : name}
    </Fragment>
  ))
}

/** What one recipe asks for, in its own words where they are known. */
const sourceText = ({ line, quantity, unit, name }: Source) => line ?? [formatAmount(quantity, unit), name].filter(Boolean).join(' ')

/** Why an item is on the list. Pressed, it shows what each recipe asks for, and separates what was merged by hand. */
export function ItemDetails({ item, before, merges = [], onSeparate }: {
  item: TripItem
  /** Shown before it on the line. */
  before?: ReactNode
  merges?: MergeChoice[]
  /** Left out on a finished trip. */
  onSeparate?: (choice: MergeChoice) => void
}) {
  const [isOpen, setIsOpen] = useState(false)
  const listId = useId()
  const sources = sourcesOf(item)
  // A recurring buy by itself has nothing more to show.
  if (!sources || (sources.length === 1 && sources[0].recipe === RECURRING)) return <>{before}<ItemSource item={item} /></>
  return (
    <>
      {before}
      <button
        type="button"
        data-testid={`item-recipes-${item.id}`}
        aria-expanded={isOpen}
        aria-controls={listId}
        title="Show what each recipe asks for"
        onClick={() => setIsOpen(!isOpen)}
        // The room above and below makes it easy to hit without making the row taller.
        className="relative z-10 -my-2 rounded py-2 text-left underline decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:no-underline max-md:-my-3 max-md:py-3"
      >
        <ItemSource item={item} isShort />
      </button>
      {isOpen && (
        <span id={listId} data-testid={`item-recipes-list-${item.id}`} className="relative z-10 mt-1 block">
          {sources.map((source, i) => (
            <span key={i} className="block break-words py-0.5">
              {sourceText(source)} (<span className="font-medium">{source.recipe}</span>)
            </span>
          ))}
          {merges.map(choice => (
            <span key={choice.id} className="flex flex-wrap items-center gap-x-2">
              <span>Merged with {choice.fromName}{choice.isAlways ? '' : ' for this trip'}.</span>
              {onSeparate && (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  data-testid={`separate-${choice.id}`}
                  aria-label={`Separate ${choice.fromName}`}
                  className="h-11 px-1 md:h-7"
                  onClick={() => onSeparate(choice)}
                >
                  Separate
                </Button>
              )}
            </span>
          ))}
        </span>
      )}
    </>
  )
}
