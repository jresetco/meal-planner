import { describe, expect, it } from 'vitest'
import { BOTTOM_NAV, currentTab, isCurrentPage, MORE_NAV, PLANNER_NAV, TRIP_NAV } from './nav'

describe('the navigation of a phone', () => {
  it.each([
    ['/trips/active', 'list'],
    ['/trips/abc', 'list'],
    ['/trips/new', 'trips'],
    ['/trips/abc/review', 'trips'],
    ['/', 'trips'],
    ['/universal', 'universal'],
    ['/more', 'more'],
    ['/settings/section-order', 'more'],
    ['/plans/abc', 'more'],
  ])('%s belongs to the tab "%s"', (pathname, tab) => {
    expect(currentTab(pathname)).toBe(tab)
  })

  it('reaches every page of the sidebar', () => {
    const reached = [...BOTTOM_NAV, ...MORE_NAV, ...PLANNER_NAV].map(item => item.href)
    for (const { href } of [...TRIP_NAV, ...PLANNER_NAV]) expect(reached).toContain(href)
    expect(new Set(reached).size).toBe(reached.length)
  })
})

const current = (pathname: string) =>
  [...TRIP_NAV, ...PLANNER_NAV].filter(item => isCurrentPage(pathname, item.href)).map(item => item.name)

describe('isCurrentPage', () => {
  it.each([
    ['/', 'Trips'],
    ['/trips/new', 'Trips'],
    ['/trips/abc/review', 'Trips'],
    ['/universal', 'Universal list'],
    ['/recipes/abc/edit', 'Recipes'],
    ['/simple-meals', 'Simple meals'],
    ['/settings/section-order', 'Settings'],
    ['/plans/abc/grocery-list', 'Meal plans'],
    ['/meal-components', 'Meal components'],
    ['/grocery', 'Grocery lists'],
    ['/dashboard', 'Dashboard'],
  ])('%s highlights only %s', (pathname, name) => {
    expect(current(pathname)).toEqual([name])
  })

  it('does not match a path that only starts with the same letters', () => {
    expect(current('/plansomething')).toEqual([])
    expect(current('/tripsy')).toEqual([])
  })
})
