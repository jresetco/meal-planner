import { describe, expect, it } from 'vitest'
import { canBuildTrip, canReopenTrip, carryOverUniversalItems, finishTrip, type BuildableLine } from './lifecycle'

const now = new Date('2026-12-28T12:00:00Z')

const line = (overrides: Partial<BuildableLine> = {}): BuildableLine =>
  ({ status: 'MATCHED', recipeId: null, simpleMealId: null, draftSimpleMeal: null, ...overrides })

describe('canBuildTrip', () => {
  it('requires every line to be matched', () => {
    expect(canBuildTrip([line({ recipeId: 'r' }), line({ simpleMealId: 'm' })])).toBe(true)
    expect(canBuildTrip([line({ recipeId: 'r' }), line({ status: 'NEEDS_PICK', simpleMealId: 'm' })])).toBe(false)
    expect(canBuildTrip([line({ status: 'UNMATCHED' })])).toBe(false)
  })

  it('accepts a drafted simple meal, but not a match that points at nothing', () => {
    expect(canBuildTrip([line({ draftSimpleMeal: { name: 'Tacos' } })])).toBe(true)
    expect(canBuildTrip([line()])).toBe(false)
  })

  it('accepts a trip without lines', () => {
    expect(canBuildTrip([])).toBe(true)
  })
})

describe('finishTrip', () => {
  it('finishes an active trip and records when', () => {
    expect(finishTrip({ status: 'ACTIVE' }, now)).toEqual({ status: 'FINISHED', finishedAt: now })
  })

  it('does nothing for a trip that is not active', () => {
    expect(finishTrip({ status: 'REVIEW' }, now)).toBeNull()
    expect(finishTrip({ status: 'FINISHED' }, now)).toBeNull()
  })
})

describe('canReopenTrip', () => {
  it('allows a finished trip only when no trip is active', () => {
    expect(canReopenTrip({ status: 'FINISHED' }, false)).toBe(true)
    expect(canReopenTrip({ status: 'FINISHED' }, true)).toBe(false)
    expect(canReopenTrip({ status: 'REVIEW' }, false)).toBe(false)
  })
})

describe('carryOverUniversalItems', () => {
  it('keeps only unbought items', () => {
    const items = [{ id: 'a', boughtAt: null }, { id: 'b', boughtAt: now }]
    expect(carryOverUniversalItems(items).map(i => i.id)).toEqual(['a'])
  })
})
