'use client'

import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { tripsApi, type ApiFailure, type Line, type LineChange, type RecipeSearchResult } from '../data'
import { Tag } from '../tags'
import { countLabel } from '../trip-view'
import { mealName } from './review-view'

const DEBOUNCE_MS = 250
const MAX_RESULTS = 8

export const SELECT =
  'h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'

interface Answer {
  query: string
  results: RecipeSearchResult[]
  failure: ApiFailure | null
}

/** Searches a moment after typing stops. An answer to an earlier text is dropped. */
function useRecipeSearch(query: string) {
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [attempt, setAttempt] = useState(0)
  const q = query.trim()
  useEffect(() => {
    if (!q) return
    let isCurrent = true
    const timer = setTimeout(async () => {
      const result = await tripsApi.searchRecipes(q.slice(0, 200), MAX_RESULTS)
      if (!isCurrent) return
      setAnswer({ query: q, results: result.ok ? result.data : [], failure: result.ok ? null : result })
    }, DEBOUNCE_MS)
    return () => {
      isCurrent = false
      clearTimeout(timer)
    }
  }, [q, attempt])
  return {
    results: q && answer ? answer.results : [],
    failure: q && answer?.query === q ? answer.failure : null,
    isSearching: q !== '' && answer?.query !== q,
    retry: () => {
      setAnswer(null)
      setAttempt(n => n + 1)
    },
  }
}

interface Choice {
  id: string
  name: string
  writtenYield: number | null
  ingredientCount?: number
  isLikely: boolean
}

/** Pick a line's recipe: the likely matches first, then a search over the household's recipes. */
export function RecipeSearch({ index, line, query, onQueryChange, onPick, resync }: {
  index: number
  line: Line
  query: string
  onQueryChange: (query: string) => void
  onPick: (match: LineChange) => void
  resync: React.ReactNode
}) {
  const id = useId()
  const { results, failure, isSearching, retry } = useRecipeSearch(query)
  const isPick = line.status === 'NEEDS_PICK'
  const suggestedMeal = isPick ? line.simpleMeal : null

  // The likely matches lead until the search text is changed.
  const likely = query.trim() === mealName(line) ? line.candidates : []
  const choices: Choice[] = [
    ...likely.map(choice => ({
      ...choice, isLikely: true, ingredientCount: results.find(r => r.id === choice.id)?.ingredientCount,
    })),
    ...results.filter(r => !likely.some(choice => choice.id === r.id)).map(r => ({ ...r, isLikely: false })),
  ]
  const isNone = !isSearching && !failure && query.trim() !== '' && choices.length === 0

  return (
    <div className="space-y-3">
      {isPick && (line.candidates.length > 0 || suggestedMeal) && (
        <div className="space-y-1.5">
          <label htmlFor={`${id}-likely`} className="block text-sm font-medium">Likely matches</label>
          <select
            id={`${id}-likely`}
            data-testid={`match-select-${index}`}
            className={SELECT}
            value=""
            onChange={event => {
              const { value } = event.target
              if (value) onPick(value === suggestedMeal?.id ? { simpleMealId: value } : { recipeId: value })
            }}
          >
            <option value="">Choose a recipe</option>
            {line.candidates.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
            {suggestedMeal && <option value={suggestedMeal.id}>{suggestedMeal.name} (saved manual entry)</option>}
          </select>
        </div>
      )}
      <div className="space-y-1.5">
        <label htmlFor={`${id}-search`} className="block text-sm font-medium">Search your Paprika recipes</label>
        <Input
          id={`${id}-search`}
          type="search"
          autoComplete="off"
          maxLength={200}
          placeholder="Recipe name"
          data-testid={`recipe-search-${index}`}
          value={query}
          onChange={event => onQueryChange(event.target.value)}
        />
      </div>
      {choices.length > 0 && (
        <ul aria-busy={isSearching} aria-label="Recipes found" className="divide-y overflow-hidden rounded-md border">
          {choices.map((choice, k) => (
            <li key={choice.id}>
              <button
                type="button"
                data-testid={`recipe-result-${index}-${k}`}
                onClick={() => onPick({ recipeId: choice.id })}
                className="flex min-h-11 w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="min-w-0 flex-1 basis-40 break-words">
                  {choice.name} {choice.isLikely && <Tag tone="warn">Likely match</Tag>}
                </span>
                <span className="text-xs text-muted-foreground">
                  {choice.writtenYield ? `serves ${choice.writtenYield}` : 'yield not recorded'}
                  {choice.ingredientCount !== undefined && ` · ${countLabel(choice.ingredientCount, 'ingredient')}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div role="status" className="text-sm text-muted-foreground">
        {isSearching && choices.length === 0 && 'Searching…'}
        {isNone && 'Nothing in Paprika matches.'}
      </div>
      {failure && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          {failure.message}
          <Button type="button" variant="outline" size="sm" onClick={retry}>Try again</Button>
        </div>
      )}
      {(isNone || line.status === 'UNMATCHED') && resync}
    </div>
  )
}
