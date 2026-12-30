'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ArrowLeft, Trash2 } from 'lucide-react'
import { RecurringIcon } from '@/components/household-icons'
import { STORE_SECTION_LABELS } from '@/types'
import type { StoreSection } from '@/types'
import { ErrorBlock, MessageArea, slug } from '@/components/trips'
import { recurringApi, useResource, type RecurringChange, type RecurringItem } from '@/components/trips/data'

const SECTIONS = Object.keys(STORE_SECTION_LABELS) as StoreSection[]

export default function RecurringGroceryPage() {
  const router = useRouter()
  const { data, error: loadError, refresh, mutate } = useResource(recurringApi.list)
  const items = data ?? []
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [draftName, setDraftName] = useState('')
  const [draftQty, setDraftQty] = useState('')
  const [draftUnit, setDraftUnit] = useState('')
  const [draftSection, setDraftSection] = useState<StoreSection>('OTHER')
  const [draftNotes, setDraftNotes] = useState('')

  const resetDraft = () => {
    setDraftName('')
    setDraftQty('')
    setDraftUnit('')
    setDraftSection('OTHER')
    setDraftNotes('')
    setError(null)
  }

  async function handleAdd() {
    const name = draftName.trim()
    if (!name) { setError('Name is required'); return }
    const qty = draftQty.trim() ? Number(draftQty) : null
    if (qty !== null && (Number.isNaN(qty) || qty < 0)) {
      setError('Quantity must be a positive number'); return
    }
    setAdding(true)
    setError(null)
    const result = await mutate({
      send: () => recurringApi.save({
        name,
        quantity: qty,
        unit: draftUnit.trim() || null,
        section: draftSection,
        notes: draftNotes.trim() || null,
        isActive: true,
      }),
      commit: (all, saved) => [...all.filter(i => i.id !== saved.id), saved]
        .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name)),
    })
    setAdding(false)
    if (result.ok) resetDraft()
  }

  const handleChange = (item: RecurringItem, change: RecurringChange) =>
    void mutate({
      optimistic: all => all.map(i => i.id === item.id ? { ...i, ...change } : i),
      send: () => recurringApi.update(item.id, change),
      commit: (all, saved) => all.map(i => i.id === saved.id ? saved : i),
    })

  const handleDelete = (item: RecurringItem) => {
    const drop = (all: RecurringItem[]) => all.filter(i => i.id !== item.id)
    void mutate({ optimistic: drop, send: () => recurringApi.remove(item.id), commit: drop })
  }

  const activeCount = items.filter(i => i.isActive).length

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => router.push('/settings')}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <RecurringIcon className="h-6 w-6 text-emerald-600" />
            Recurring Grocery Items
          </h1>
          <p className="text-muted-foreground text-sm">
            {activeCount} active · added to planner grocery lists and offered on every trip
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add a recurring item</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rec-name">Item</Label>
              <Input
                id="rec-name"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="e.g. Whole milk"
                maxLength={200}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rec-section">Section</Label>
              <Select value={draftSection} onValueChange={(v) => setDraftSection(v as StoreSection)}>
                <SelectTrigger id="rec-section">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SECTIONS.map((s) => (
                    <SelectItem key={s} value={s}>{STORE_SECTION_LABELS[s]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rec-qty">Quantity (optional)</Label>
              <Input
                id="rec-qty"
                inputMode="decimal"
                value={draftQty}
                onChange={(e) => setDraftQty(e.target.value)}
                placeholder="1"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rec-unit">Unit (optional)</Label>
              <Input
                id="rec-unit"
                value={draftUnit}
                onChange={(e) => setDraftUnit(e.target.value)}
                placeholder="gallon / lb / cans"
                maxLength={40}
              />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="rec-notes">Notes (optional)</Label>
              <Input
                id="rec-notes"
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder="e.g. Costco brand only"
                maxLength={500}
              />
            </div>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={resetDraft} disabled={adding}>Clear</Button>
            <Button onClick={handleAdd} disabled={adding || !draftName.trim()}>
              {adding ? 'Adding…' : 'Add'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Your recurring items</CardTitle>
          <p className="text-sm text-muted-foreground">
            The switch on the left turns an item on or off. &quot;Ticked by default&quot; sets whether its box starts ticked when you review a new trip.
          </p>
        </CardHeader>
        <CardContent className="space-y-2">
          {loadError && !data ? (
            <ErrorBlock error={loadError} onRetry={refresh} />
          ) : !data ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12" />)}
            </div>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No recurring items yet. Add one above and it will appear in every new grocery list.
            </p>
          ) : (
            <ul className="divide-y">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-2">
                  <Switch
                    checked={item.isActive}
                    onCheckedChange={isActive => handleChange(item, { isActive })}
                    aria-label={`Toggle ${item.name}`}
                  />
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
                  <div className="min-w-0 flex-1 basis-40">
                    <p className={`font-medium ${item.isActive ? '' : 'text-muted-foreground line-through'}`}>
                      {item.name}
                      {(item.quantity || item.unit) && (
                        <span className="text-muted-foreground text-xs ml-2">
                          {item.quantity ?? ''}{item.unit ? ` ${item.unit}` : ''}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {STORE_SECTION_LABELS[item.section]}
                      {item.notes && ` · ${item.notes}`}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Switch
                      checked={item.defaultTicked}
                      disabled={!item.isActive}
                      onCheckedChange={defaultTicked => handleChange(item, { defaultTicked })}
                      data-testid={`recurring-default-${slug(item.name)}`}
                      aria-label={`${item.name} ticked by default`}
                    />
                    Ticked by default
                  </label>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDelete(item)}
                    aria-label={`Delete ${item.name}`}
                  >
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <MessageArea />
    </div>
  )
}
