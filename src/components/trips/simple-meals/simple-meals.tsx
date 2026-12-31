'use client'

import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  ConfirmDialog, EmptyBlock, ErrorBlock, LoadingBlock, TripScreen, countLabel, slug,
} from '@/components/trips'
import { showError, showMessage, useSimpleMeals, type SavedMeal } from '@/components/trips/data'
import { RemoveMealIcon } from '../icons'
import { MealEditor } from './meal-editor'

const NEW = 'new'

export function SimpleMeals() {
  const { meals, error, refresh, addMeal, updateMeal, removeMeal } = useSimpleMeals()
  /** The id of the meal being edited, or `NEW`. */
  const [editing, setEditing] = useState<string | null>(null)
  const [toDelete, setToDelete] = useState<SavedMeal | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const confirmDelete = async () => {
    if (!toDelete) return
    setIsDeleting(true)
    const result = await removeMeal(toDelete.id)
    setIsDeleting(false)
    setToDelete(null)
    if (result.ok) showMessage(`${toDelete.name} deleted.`)
    // The server's reason, e.g. that the active trip uses the meal.
    else if (result.reason === 'validation') showError(`${toDelete.name} was not deleted. ${result.message}.`)
  }

  const content = () => {
    if (!meals) return error ? <ErrorBlock error={error} onRetry={refresh} /> : <LoadingBlock />
    return (
      <>
        {editing === NEW && (
          <MealEditor onSave={async meal => (await addMeal(meal)).ok} onClose={() => setEditing(null)} />
        )}
        {meals.length === 0 && editing !== NEW && (
          <EmptyBlock title="No saved meals yet">
            A manual entry is saved here when you build a trip with it. You can also add one now.
          </EmptyBlock>
        )}
        <ul data-testid="saved-meals" className="space-y-3">
          {meals.map(meal => (
            <li key={meal.id}>
              {editing === meal.id ? (
                <MealEditor
                  meal={meal}
                  onSave={async change => (await updateMeal(meal.id, change)).ok}
                  onClose={() => setEditing(null)}
                />
              ) : (
                <MealCard meal={meal} onEdit={() => setEditing(meal.id)} onDelete={() => setToDelete(meal)} />
              )}
            </li>
          ))}
        </ul>
      </>
    )
  }

  return (
    <TripScreen
      title="Saved meals"
      description="Manual entries kept for later trips. A trip line with the same name reuses the ingredients saved here."
      actions={
        <Button data-testid="add-meal-btn" disabled={!meals || editing === NEW} onClick={() => setEditing(NEW)}>
          Add meal
        </Button>
      }
    >
      {content()}
      <ConfirmDialog
        open={toDelete !== null}
        title={`Delete '${toDelete?.name ?? ''}'?`}
        confirmLabel={isDeleting ? 'Deleting…' : 'Delete'}
        destructive
        busy={isDeleting}
        confirmTestId="confirm-delete-meal"
        cancelTestId="cancel-delete-meal"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      >
        Its saved ingredients are removed. This cannot be undone.
      </ConfirmDialog>
    </TripScreen>
  )
}

function MealCard({ meal, onEdit, onDelete }: { meal: SavedMeal; onEdit: () => void; onDelete: () => void }) {
  const testId = slug(meal.name)
  return (
    <Card data-testid={`saved-meal-${testId}`} className="flex items-start gap-1 p-4">
      <div className="min-w-0 flex-1">
        <h2 className="break-words font-medium">{meal.name}</h2>
        <p className="text-sm text-muted-foreground">
          Serves {meal.servings} · {countLabel(meal.ingredients.length, 'ingredient')}
        </p>
        <p className="mt-1 line-clamp-2 break-words text-sm text-muted-foreground">
          {meal.ingredients.map(ing => ing.name).join(', ')}
        </p>
      </div>
      <Button
        variant="ghost" size="icon" className="shrink-0"
        data-testid={`edit-meal-${testId}`} aria-label={`Edit ${meal.name}`} title="Edit" onClick={onEdit}
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <Button
        variant="ghost" size="icon" className="shrink-0"
        data-testid={`delete-meal-${testId}`} aria-label={`Delete ${meal.name}`} title="Delete" onClick={onDelete}
      >
        <RemoveMealIcon className="h-4 w-4" />
      </Button>
    </Card>
  )
}
