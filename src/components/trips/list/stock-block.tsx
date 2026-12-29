'use client'

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatAmount } from '../amounts'
import type { TripItem } from '../data/types'
import { NeedsMoreTag } from './item-row'
import { itemSource, type Row } from './list-view'

/** "Check you have": staples to look for at home before buying them. Starts collapsed. */
export function StockBlock({ rows, onAnswer }: {
  rows: Row[]
  /** Left out on a finished trip. */
  onAnswer?: (key: string, item: TripItem, answer: 'HAVE' | 'NEED') => void
}) {
  const [isOpen, setIsOpen] = useState(false)
  if (rows.length === 0) return null
  return (
    <section className="rounded-lg border border-blue-200 bg-blue-50">
      <h2>
        <button
          type="button"
          data-testid="stock-section-toggle"
          aria-expanded={isOpen}
          aria-controls="stock-items"
          onClick={() => setIsOpen(!isOpen)}
          className="flex min-h-12 w-full items-center gap-2 rounded-lg px-4 text-left font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex-1">Check you have ({rows.length})</span>
          <span className="text-sm font-normal text-muted-foreground">{isOpen ? 'Hide' : 'Show'}</span>
          <ChevronDown aria-hidden className={cn('h-4 w-4 transition-transform', isOpen && 'rotate-180')} />
        </button>
      </h2>
      {isOpen && (
        <ul id="stock-items">
          {rows.map(({ key, item }) => (
            <li key={key} className="flex flex-wrap items-center gap-2 border-t border-blue-200 px-4 py-2">
              <div className="min-w-0 flex-1 basis-40">
                <span className="break-words">{item.name}</span>{' '}
                <span className="text-sm text-muted-foreground">{formatAmount(item.quantity, item.unit)}</span>
                <div className="break-words text-sm text-muted-foreground">
                  {itemSource(item)} {item.needsMore && <NeedsMoreTag item={item} />}
                </div>
              </div>
              {onAnswer && (
                <div className="flex gap-2 print:hidden">
                  <Button
                    variant="outline"
                    className="max-md:h-11"
                    data-testid={`stock-have-${item.id}`}
                    data-focus-id={`stock-${key}`}
                    aria-label={`Have it: ${item.name}`}
                    onClick={() => onAnswer(key, item, 'HAVE')}
                  >
                    Have it
                  </Button>
                  <Button
                    variant="outline"
                    className="max-md:h-11"
                    data-testid={`stock-need-${item.id}`}
                    aria-label={`Need it: ${item.name}`}
                    onClick={() => onAnswer(key, item, 'NEED')}
                  >
                    Need it
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
