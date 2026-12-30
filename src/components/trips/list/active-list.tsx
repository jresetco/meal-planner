'use client'

import { useEffect, useState } from 'react'
import { PantryIcon } from '@/components/household-icons'
import { Tabs,TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { AiNotice } from '../ai-notice'
import { ConfirmDialog } from '../confirm-dialog'
import { needsConnection, showError, showMessage, showUndo, staplesApi, type useTrip } from '../data'
import { getMessage } from '../data/messages'
import type { Line, NewItem, Trip, TripItem } from '../data/types'
import { openLines } from '../review/review-view'
import { useLineActions } from '../review/use-review'
import { useIngredientMarks } from '../review/use-staple-notes'
import { BELOW_STICKY } from '../sticky-bar'
import { mergesOf, shownAmounts } from '../merged-items'
import { countLabel, excludedItems, lineName, listItems, sectionLabel, stockItems } from '../trip-view'
import { useIsTouch } from '../use-is-phone'
import { AddButton, AddPanel, useAddPanel } from './add-panel'
import { checkToasts } from './check-toasts'
import { HideCheckedButton, KeepAwakeSwitch, ListControls, LockButton } from './list-controls'
import { ExcludedItems, ListSections, type RowHandlers } from './list-sections'
import { findNewStaple, householdName, listSections, neighborKey, type Row } from './list-view'
import { MergeBar, MergeDialog, MergeQuestionBar } from './merge-controls'
import { canMerge } from './merge-questions'
import { ResolveDialog } from './resolve-dialog'
import { StockBlock } from './stock-block'
import { TripProgress } from './trip-progress'
import { RECIPES_FOCUS, TripRecipes } from './trip-recipes'
import { useHideChecked } from './use-hide-checked'
import { useKeepAwake } from './use-keep-awake'
import { useMerge } from './use-merge'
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
export function ActiveList({ trip, store, onLock }: {
  trip: Trip
  store: ReturnType<typeof useTrip>
  /** Locks the list for the pocket. */
  onLock: () => void
}) {
  const { updateItem, addItem, updateLine, removeLine, setHouseholdItem, rowId } = store
  const marks = useIngredientMarks(trip, setHouseholdItem)
  const [tab, setTab] = useState<Tab>('active')
  /** The row being edited, as it was when the edit began. */
  const [editing, setEditing] = useState<Row | null>(null)
  /** The row whose menu is open, as it was when it opened. */
  const [menuRow, setMenuRow] = useState<Row | null>(null)
  const [removing, setRemoving] = useState<Line | null>(null)
  /** The meal being chosen in the dialog, by line id. */
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const focusNext = useNextFocus()
  const addPanel = useAddPanel(focusNext)
  const isTouch = useIsTouch()
  const keepAwake = useKeepAwake()
  const hasOpenLines = openLines(trip.lines).length > 0
  const lineActions = useLineActions(trip.id, store, { watchSync: hasOpenLines })
  const merging = useMerge(trip, store, item => focusNext(`menu-${rowId(item.id)}`))
  useEffect(() => checkToasts.clear, [])
  const resolvingIndex = trip.lines.findIndex(line => line.id === resolvingId)

  const held = [editing, menuRow].filter(row => row !== null)
  const checkedKeys = listItems(trip).filter(item => item.isChecked).map(item => rowId(item.id))
  const hiding = useHideChecked(checkedKeys, [...held.map(row => row.key), ...(merging.from ? [rowId(merging.from.id)] : [])])
  const sections = listSections(trip, rowId, held, hiding.gone)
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
    if (!result.ok) return false
    const { data } = result
    // Without a connection nobody knows the section yet.
    showLateMessage(data ? `${data.name} added to ${sectionLabel(data.section)}.` : `${input.name} added.`)
    return true
  }

  const addMeal = async (text: string) => {
    if (needsConnection('Adding a meal')) return false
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
    if (needsConnection('Adding a pantry staple')) return
    // The staples as they were, so that Undo can put them back.
    const before = await staplesApi.list()
    if (!before.ok) return showError(before.message)
    focusNeighbor('menu', key)
    const result = await updateItem(key, { isHidden: true, alwaysHide: true })
    // Without data it waits for a connection that was lost just now.
    if (!result.ok || !result.data) return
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

  const addToRecurring = async (item: TripItem) => {
    if (needsConnection('Adding a recurring buy')) return
    const name = householdName(item)
    const result = await setHouseholdItem({ name, isRecurring: true, section: item.section })
    if (!result.ok) return
    showUndo(`${item.name} added to recurring buys.`, () => void setHouseholdItem({ name, isRecurring: false }))
  }

  const handlers: RowHandlers = {
    mergingFor: ({ item }) => ({
      pick: merging.from
        ? { withName: merging.from.name, isFrom: merging.from.id === item.id, onPick: () => merging.choose(item) }
        : undefined,
      merges: mergesOf(trip, item),
      onSeparate: choice => needsConnection('Separating items') || void merging.separate(choice),
    }),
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
      const undo = () => void updateItem(key, { isChecked: !isChecked })
      if (leaves) {
        checkToasts.remove(key)
        showUndo(`${item.name} removed. No recipe needs it.`, undo)
      } else {
        checkToasts.add({ key, name: item.name, amount: shownAmounts(item).amount, isChecked, undo })
      }
    },
    actionsFor: row => {
      const { key, item } = row
      const { isRecurring, canUndoRecurring } = marks.markOf(householdName(item))
      return {
        onMenu: isOpen => setMenuRow(isOpen ? row : null),
        onMerge: canMerge(item) && rowKeys.length > 1 ? () => needsConnection('Merging items') || merging.start(item) : undefined,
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
        isRecurring,
        canUndoRecurring,
        onRecurring() {
          if (!isRecurring) void addToRecurring(item)
          else if (!needsConnection('Changing a recurring buy')) marks.onRecurring(householdName(item))
        },
      }
    },
  }

  const stopMerging = () => {
    if (merging.from) focusNext(`menu-${rowId(merging.from.id)}`)
    merging.stop()
  }

  /** Nothing that is open could be closed while the list is locked. What was typed to add stays. */
  const lock = () => {
    setEditing(null)
    merging.stop()
    if (addPanel.isOpen) addPanel.close()
    onLock()
  }

  const confirmRemove = () => {
    if (!removing) return
    const neighbor = neighborKey(trip.lines.map(line => line.id), removing.id)
    focusNext(...(neighbor === null ? ['list'] : [`chip-remove-${neighbor}`, ...RECIPES_FOCUS]))
    setRemoving(null)
    void removeLine(removing.id)
    showMessage(`${lineName(removing)} removed.`)
  }

  return (
    <>
      <div className="space-y-2">
        <TripProgress trip={trip} />
        <ListControls>
          {isTouch && <KeepAwakeSwitch {...keepAwake} />}
          {isTouch && <LockButton isAdding={addPanel.isOpen} onLock={lock} />}
          <HideCheckedButton count={checkedKeys.length} isHiding={hiding.isHiding} onToggle={hiding.toggle} />
        </ListControls>
      </div>
      <TripRecipes
        tripId={trip.id}
        lines={trip.lines}
        onServings={(line, servings) => needsConnection('Changing servings') || void updateLine(line.id, { servings })}
        onRemove={line => needsConnection('Removing a meal') || setRemoving(line)}
        onResolve={line => needsConnection('Choosing a meal') || setResolvingId(line.id)}
        actions={<AddButton panel={addPanel} />}
      >
        <AddPanel panel={addPanel} isAddingMeal={lineActions.isAdding} onAddItem={add} onAddMeal={addMeal} />
      </TripRecipes>
      {hasOpenLines && <AiNotice tripId={trip.id} />}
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
          <TabsTrigger value="excluded" data-testid="tab-excluded" className={TAB}>
            <PantryIcon className="mr-1.5 h-4 w-4 shrink-0" />Excluded by pantry ({excluded.length})
          </TabsTrigger>
        </TabsList>
        <TabsContent value="active" data-focus-id="list" className="space-y-4 md:space-y-6">
          {merging.question && !merging.from && (
            <MergeQuestionBar question={merging.question} isBusy={merging.isBusy} onAnswer={isSame => needsConnection('Answering this') || merging.answer(isSame)} />
          )}
          <StockBlock rows={stock} onAnswer={answerStock} />
          <ListSections sections={sections} sectionOrder={trip.sectionOrder} handlers={handlers} />
          {sections.length === 0 && (
            <p data-testid="list-empty" className="py-8 text-center text-sm text-muted-foreground">
              {checkedKeys.length > 0
                ? 'Everything on the list is checked off.'
                : 'Nothing on the list yet. Use the Add button above.'}
            </p>
          )}
        </TabsContent>
        <TabsContent value="excluded"><ExcludedItems items={excluded} /></TabsContent>
      </Tabs>
      {/* On a phone, room to scroll the last rows clear of three notifications. */}
      <div aria-hidden className="h-24 md:hidden print:hidden" />
      {merging.from && <MergeBar name={merging.from.name} onCancel={stopMerging} />}
      <MergeDialog merging={merging} />
      {resolvingIndex >= 0 && (
        <ResolveDialog
          key={resolvingId}
          line={trip.lines[resolvingIndex]}
          index={resolvingIndex}
          actions={lineActions}
          marks={marks}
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
