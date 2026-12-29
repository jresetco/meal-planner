import { describe, expect, it } from 'vitest'
import { isCurrentPage, PLANNER_NAV, TRIP_NAV } from './nav'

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
