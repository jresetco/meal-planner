'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ErrorBlock, LoadingBlock, SectionHeading, TripScreen, sectionLabel } from '@/components/trips'
import { sectionOrderApi, useResource, type StoreSection } from '@/components/trips/data'
import { OTHER_STORE_SECTIONS } from '@/lib/trips/section-order'
import { cn } from '@/lib/utils'
import { moveEntry } from './move'
import { useSortDrag } from './use-sort-drag'

export function SectionOrder() {
  const { data: order, error, saving, refresh, mutate } = useResource(sectionOrderApi.get)
  const [result, setResult] = useState<'saved' | 'failed' | null>(null)
  const isOtherStore = (section: StoreSection) => OTHER_STORE_SECTIONS.includes(section)

  // Both ways of reordering end here: the buttons and dragging.
  const save = async (sections: StoreSection[]) => {
    setResult(null)
    const next = [...sections, ...(order ?? []).filter(isOtherStore)]
    const { ok } = await mutate({
      optimistic: () => next,
      send: () => sectionOrderApi.save(next),
      commit: (_, saved) => saved,
    })
    setResult(ok ? 'saved' : 'failed')
  }

  const status = saving ? 'Saving…' : result === 'saved' ? 'Saved' : result === 'failed' ? 'Not saved' : 'Changes save as you make them'

  return (
    <TripScreen
      title="Section order"
      description="Match the order you walk the store. Trip lists show their sections in this order."
      actions={<Button asChild variant="outline" className="max-md:h-11"><Link href="/settings">Back to settings</Link></Button>}
    >
      {!order && (error ? <ErrorBlock error={error} onRetry={refresh} /> : <LoadingBlock rows={6} />)}
      {order && (
        <>
          <section className="space-y-3">
            <SectionHeading title="Your store" description="Drag a section by its handle, or use the arrows.">
              <p role="status" data-testid="section-order-status" className="text-sm text-muted-foreground">{status}</p>
            </SectionHeading>
            <SortableSections sections={order.filter(section => !isOtherStore(section))} onChange={save} />
          </section>
          <section className="space-y-3">
            <SectionHeading title="Other stores" description="Always last." />
            <Card>
              <ul data-testid="other-stores" className="divide-y">
                {order.filter(isOtherStore).map(section => (
                  <li key={section} className="px-4 py-3 text-sm">{sectionLabel(section)}</li>
                ))}
              </ul>
            </Card>
          </section>
        </>
      )}
    </TripScreen>
  )
}

function SortableSections({ sections, onChange }: {
  sections: StoreSection[]
  onChange: (sections: StoreSection[]) => void
}) {
  const listRef = useRef<HTMLUListElement>(null)
  const pressed = useRef<{ section: StoreSection; direction: 'up' | 'down' } | null>(null)

  // At either end the pressed button is disabled and would lose the focus to nothing.
  useEffect(() => {
    if (!pressed.current) return
    const { section, direction } = pressed.current
    pressed.current = null
    const button = (which: string) => listRef.current?.querySelector<HTMLButtonElement>(`[data-testid="section-${which}-${section}"]`)
    const same = button(direction)
    const target = same?.disabled ? button(direction === 'up' ? 'down' : 'up') : same
    target?.focus()
  }, [sections])

  const move = (from: number, to: number) => onChange(moveEntry(sections, from, to))
  const { isDragging, handleProps, placeOf } = useSortDrag(listRef, sections, onChange)

  return (
    <Card>
      <ul ref={listRef} data-testid="section-order" className="divide-y">
        {sections.map((section, n) => {
          const label = sectionLabel(section)
          const button = (direction: 'up' | 'down', to: number) => {
            const Icon = direction === 'up' ? ArrowUp : ArrowDown
            return (
              <Button
                variant="ghost"
                size="icon"
                className="max-md:h-11 max-md:w-11"
                data-testid={`section-${direction}-${section}`}
                aria-label={`Move ${label} ${direction}`}
                disabled={!(to in sections)}
                onClick={() => {
                  pressed.current = { section, direction }
                  move(n, to)
                }}
              >
                <Icon className="h-4 w-4" />
              </Button>
            )
          }
          const { index, isDragged, style } = placeOf(n)
          return (
            <li
              key={section}
              data-testid={`section-row-${section}`}
              style={style}
              className={cn(
                'relative flex items-center gap-1 bg-card py-1 pl-1 pr-2 first:rounded-t-lg last:rounded-b-lg',
                isDragged && 'z-10 rounded-lg shadow-lg ring-1 ring-ring',
                isDragging && !isDragged && 'transition-transform duration-150 motion-reduce:transition-none'
              )}
            >
              {/* Only for pointers: with a keyboard or a screen reader, the arrows do the same. */}
              <span
                aria-hidden
                data-testid={`section-drag-${section}`}
                title="Drag to move"
                className={cn(
                  'flex h-11 w-11 shrink-0 touch-none select-none items-center justify-center text-muted-foreground [-webkit-touch-callout:none] md:h-10 md:w-9',
                  isDragging ? 'cursor-grabbing' : 'cursor-grab'
                )}
                {...handleProps(n)}
              >
                <GripVertical className="h-5 w-5" />
              </span>
              <span className="w-7 shrink-0 text-sm tabular-nums text-muted-foreground">{index + 1}</span>
              <span className="min-w-0 flex-1 break-words text-sm">{label}</span>
              {button('up', n - 1)}
              {button('down', n + 1)}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
