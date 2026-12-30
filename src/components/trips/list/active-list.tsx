'use client'

import { useState } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { AddMeal } from '../add-meal'
import { AiNotice } from '../ai-notice'
import { ConfirmDialog } from '../confirm-dialog'
import { showError, showMessage, showUndo, staplesApi, type useTrip } from '../data'
import { getMessage } from '../data/messages'
import type { Line, NewItem, Trip, TripItem } from '../data/types'
import { openLines } from '../review/review-view'
import { useLineActions } from '../review/use-review'
import { BELOW_STICKY } from '../sticky-bar'
import { countLabel, excludedItems, lineName, sectionLabel, stockItems } from '../trip-view'
import { AddItemBar } from './add-item-bar'
import { ExcludedItems, ListSections, type RowHandlers } from './list-sections'
import { checkedByOther, findNewStaple, listSections, neighborKey, type Row } from './list-view'
import { ResolveDialog } from './resolve-dialog'
import { StockBlock } from './stock-block'
import { TripProgress } from './trip-progress'
import { TripRecipes } from './trip-recipes'
import { useNextFocus } from './use-next-focus'

type Tab = 'active' | 'excluded'

/** Tabs across the whole width of a phone. */
export const TAB_LIST = 'max-md:flex max-md:h-13 print:hidden'
export const TAB = 'max-md:h-full max-md:flex-1'

/** For what is said late, once the server answered: it must not replace an error or an offer to undo. */
function showLateMessage(text: string) {
  const current = getMessage()
  if (!current?.undo && current?.tone !== 'error') showMessage(text)
}

/** The active trip's list and everything that changes it. */
export function ActiveList({ trip, store, viewerId }: {
  trip: Trip
  store: ReturnType<typeof useTrip>
  viewerId: string
}) {
  const { updateItem, addItem, updateLine, removeLine, rowId } = store
  const [tab, setTab] = useState<Tab>('active')
  /** The row being edited, as it was when the edit began. */
  const [editing, setEditing] = useState<Row | null>(null)
  /** The row whose menu is open, as it was when it opened. */
  const [menuRow, setMenuRow] = useState<Row | null>(null)
  const [removing, setRemoving] = useState<Line | null>(null)
  /** The meal being chosen in the dialog, by line id. */
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const focusNext = useNextFocus()
  const hasOpenLines = openLines(trip.lines).length > 0
  const lineActions = useLineActions(trip.id, store, { watchSync: hasOpenLines })
  const resolvingIndex = trip.lines.findIndex(line => line.id === resolvingId)

  const sections = listSections(trip, rowId, [editing, menuRow].filter(row => row !== null))
  const rowKeys = sections.flatMap(section => section.rows.map(row => row.key))
  const stock: Row[] = stockItems(trip).map(item => ({ key: rowId(item.id), item }))
  const excluded = excludedItems(trip)

  /** Focus the same control of the next row, for a row that is about to disappear. */
  const focusNeighbor = (control: 'check' | 'menu', key: string) => {
    const neighbor = neighborKey(rowKeys, key)
    focusNext(neighbor === null ? 'list' : `${control}-${neighbor}`)
  }

  const add = async (input: NewItem) => {
    setTab('active')
    const result = await addItem(input)
    if (result.ok) showLateMessage(`${result.data.name} added to ${sectionLabel(result.data.section)}.`)
    return result.ok
  }

  const addMeal = async (text: string) => {
    const known = new Set(trip.lines.map(line => line.id))
    const result = await lineActions.addMeal(text)
    if (!result.ok) return false
    const added = result.data.lines.filter(line => !known.has(line.id))
    const open = openLines(added).length
    showLateMessage(open > 0
      ? `${countLabel(open, 'meal needs', 'meals need')} your pick.`
      : `${added.map(lineName).join(', ') || 'Items'} added.`)
    return true
  }

  const answerStock = (key: string, item: TripItem, answer: 'HAVE' | 'NEED') => {
    const neighbor = neighborKey(stock.map(row => row.key), key)
    focusNext(neighbor === null ? 'list' : `stock-${neighbor}`)
    void updateItem(key, { stockCheck: answer })
    if (answer === 'NEED') showMessage(`${item.name} added to ${sectionLabel(item.section)}.`)
    else showUndo(`${item.name} left off the list.`, () => void updateItem(key, { stockCheck: 'NEED' }))
  }

  const alwaysHide = async ({ key, item }: Row) => {
    // The staples as they were, so that Undo can put them back.
    const before = await staplesApi.list()
    if (!before.ok) return showError(before.message)
    focusNeighbor('menu', key)
    const result = await updateItem(key, { isHidden: true, alwaysHide: true })
    if (!result.ok) return
    const after = await staplesApi.list()
    const staple = after.ok ? findNewStaple(before.data, after.data) : null
    showUndo(`${item.name} added to pantry staples.`, async () => {
      void updateItem(key, { isHidden: false })
      if (!staple) return
      const undone = staple.earlier
        ? await staplesApi.save(staple.name, staple.earlier)
        : await staplesApi.remove(staple.name)
      if (!undone.ok) showError(`${item.name} is still a pantry staple. ${undone.message}`)
    })
  }

  const handlers: RowHandlers = {
    editingKey: editing?.key ?? null,
    onSaveEdit({ key }, change) {
      setEditing(null)
      focusNext(`menu-${key}`)
      if (change) void updateItem(key, change)
    },
    onCancelEdit({ key }) {
      setEditing(null)
      focusNext(`menu-${key}`)
    },
    onCheck({ key, item }, isChecked) {
      const leaves = item.noLongerNeeded && !isChecked
      if (leaves) focusNeighbor('check', key)
      void updateItem(key, { isChecked })
      if (leaves) {
        showUndo(`${item.name} removed. No recipe needs it.`, () => void updateItem(key, { isChecked: true }))
      }
    },
    actionsFor: row => {
      const { key, item } = row
      return {
        onMenu: isOpen => setMenuRow(isOpen ? row : null),
        // Someone else may have changed the item since the menu was opened.
        onEdit: () => setEditing({ key, item: trip.items?.find(({ id }) => rowId(id) === key) ?? item }),
        onMove(section) {
          focusNext(`menu-${key}`)
          void updateItem(key, { section })
          showMessage(`${item.name} moved to ${sectionLabel(section)}. Remembered for next time.`)
        },
        onKeep() {
          void updateItem(key, { keepUntilBought: true })
          showMessage(`${item.name} stays on every trip until bought.`)
        },
        onHide() {
          focusNeighbor('menu', key)
          void updateItem(key, { isHidden: true })
          showUndo(`${item.name} hidden for this trip.`, () => void updateItem(key, { isHidden: false }))
        },
        onAlwaysHide: () => void alwaysHide(row),
      }
    },
  }

  const confirmRemove = () => {
    if (!removing) return
    const neighbor = neighborKey(trip.lines.map(line => line.id), removing.id)
    focusNext(neighbor === null ? 'list' : `chip-remove-${neighbor}`)
    setRemoving(null)
    void removeLine(removing.id)
    showMessage(`${lineName(removing)} removed.`)
  }

  return (
    <>
      <TripProgress trip={trip} />
      <TripRecipes
        lines={trip.lines}
        onServings={(line, servings) => void updateLine(line.id, { servings })}
        onRemove={setRemoving}
        onResolve={line => setResolvingId(line.id)}
      />
      {hasOpenLines && <AiNotice tripId={trip.id} />}
      <AddMeal isAdding={lineActions.isAdding} onAdd={addMeal} />
      <AddItemBar onAdd={add} />
      <Tabs
        value={tab}
        onValueChange={value => {
          setTab(value === 'excluded' ? 'excluded' : 'active')
          setEditing(null)
        }}
        className={cn('space-y-4', BELOW_STICKY)}
      >
        <TabsList className={TAB_LIST}>
          <TabsTrigger value="active" data-testid="tab-active" className={TAB}>Active</TabsTrigger>
          <TabsTrigger value="excluded" data-testid="tab-excluded" className={TAB}>Excluded by pantry ({excluded.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="active" data-focus-id="list" className="space-y-4 md:space-y-6">
          <StockBlock rows={stock} onAnswer={answerStock} />
          <ListSections
            sections={sections}
            sectionOrder={trip.sectionOrder}
            checkedBy={item => checkedByOther(trip, item, viewerId)}
            handlers={handlers}
          />
          {sections.length === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">Nothing on the list yet. Add an item above.</p>
          )}
        </TabsContent>
        <TabsContent value="excluded"><ExcludedItems items={excluded} /></TabsContent>
      </Tabs>
      {resolvingIndex >= 0 && (
        <ResolveDialog
          key={resolvingId}
          line={trip.lines[resolvingIndex]}
          index={resolvingIndex}
          actions={lineActions}
          updateLine={updateLine}
          onRemove={() => {
            setResolvingId(null)
            setRemoving(trip.lines[resolvingIndex])
          }}
          onClose={() => setResolvingId(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title={removing ? `Remove '${lineName(removing)}' from this trip?` : ''}
        confirmLabel="Remove"
        confirmTestId="confirm-remove-btn"
        cancelTestId="cancel-remove-btn"
        onConfirm={confirmRemove}
        onCancel={() => setRemoving(null)}
      >
        Items only it needs leave the list, with any changes you made to them. Items already checked off stay.
      </ConfirmDialog>
    </>
  )
}
