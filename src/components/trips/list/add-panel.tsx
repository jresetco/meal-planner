'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { AddMeal } from '../add-meal'
import type { NewItem } from '../data/types'
import { AddIcon, AddIngredientIcon } from '../icons'
import { SegmentedControl } from '../segmented-control'
import { StickyBar } from '../sticky-bar'
import { AddItemForm } from './add-item-bar'
import { useInSight } from './use-in-sight'

type Kind = 'item' | 'meal'

const PANEL_ID = 'add-panel'
const KINDS = [
  { value: 'item' as const, label: 'Item', testId: 'add-kind-item' },
  { value: 'meal' as const, label: 'Meal', testId: 'add-kind-meal' },
]

/** Whether the panel is open, and whether its button at the top of the page is in sight. */
export function useAddPanel(focusNext: (...focusIds: string[]) => void) {
  const [isOpen, setIsOpen] = useState(false)
  const { isInSight: isButtonSeen, watch: watchButton } = useInSight()
  return {
    isOpen,
    isButtonSeen,
    watchButton,
    open: () => setIsOpen(true),
    close() {
      setIsOpen(false)
      focusNext('add-floating', 'add-open')
    },
  }
}

type PanelState = ReturnType<typeof useAddPanel>

/** At the top of the trip. */
export function AddButton({ panel: { isOpen, watchButton, open, close } }: { panel: PanelState }) {
  return (
    <Button
      ref={watchButton}
      data-testid="add-open-btn"
      data-focus-id="add-open"
      aria-expanded={isOpen}
      aria-controls={PANEL_ID}
      className="px-3 max-md:h-11"
      onClick={isOpen ? close : open}
    >
      <AddIcon aria-hidden className="mr-1.5 h-4 w-4" />Add
    </Button>
  )
}

/**
 * Adds items and meals, one after another, until it is closed. On a phone it
 * stays at the top while the list scrolls. A round button at the bottom opens it
 * from further down, where the one at the top is out of sight.
 */
export function AddPanel({ panel, isAddingMeal, onAddItem, onAddMeal }: {
  panel: PanelState
  isAddingMeal: boolean
  /** Both resolve to whether it was stored. */
  onAddItem: (item: NewItem) => Promise<boolean>
  onAddMeal: (text: string) => Promise<boolean>
}) {
  const [kind, setKind] = useState<Kind>('item')
  const box = useRef<HTMLDivElement>(null)
  const { isOpen, isButtonSeen, open, close } = panel

  useEffect(() => {
    if (isOpen) box.current?.querySelector<HTMLElement>(`[data-kind="${kind}"] input`)?.focus({ preventScroll: true })
  }, [isOpen, kind])

  return (
    <>
      {/* Kept while closed, and both forms while one shows, so that nothing typed is lost. */}
      <StickyBar isHidden={!isOpen}>
        <div
          ref={box}
          id={PANEL_ID}
          role="group"
          aria-label="Add to this trip"
          data-testid="add-panel"
          onKeyDown={event => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) close()
          }}
          className="flex flex-col gap-2 md:gap-3 md:rounded-lg md:border md:bg-card md:p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <SegmentedControl
              label="What to add"
              options={KINDS}
              value={kind}
              onChange={setKind}
              className="w-auto max-md:[&>button]:min-h-11 max-md:[&>button]:min-w-20 max-md:[&>button]:text-sm"
            />
            <Button variant="ghost" data-testid="add-close-btn" className="px-3 max-md:h-11" onClick={close}>Close</Button>
          </div>
          <div data-kind="item" hidden={kind !== 'item'}><AddItemForm onAdd={onAddItem} /></div>
          <div data-kind="meal" hidden={kind !== 'meal'}>
            <AddMeal isAdding={isAddingMeal} onAdd={onAddMeal} isLabelHidden />
          </div>
        </div>
      </StickyBar>
      {!isOpen && !isButtonSeen && (
        <Button
          size="icon"
          data-testid="add-floating-btn"
          data-focus-id="add-floating"
          aria-label="Add an item or meal"
          title="Add an item or meal"
          // Above the bottom navigation, and above a message while one shows.
          className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] right-4 z-20 h-12 w-12 rounded-full shadow-lg in-[body:has([data-testid=message])]:bottom-[calc(8.5rem+env(safe-area-inset-bottom))] in-[body:has([data-pocket-lock])]:hidden md:hidden print:hidden"
          onClick={open}
        >
          {/* The button is round itself, so the plain plus. */}
          <AddIngredientIcon className="h-6 w-6" />
        </Button>
      )}
    </>
  )
}
