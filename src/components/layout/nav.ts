export interface NavItem {
  name: string
  href: string
  testId: string
}

export const TRIP_NAV: NavItem[] = [
  { name: 'Trips', href: '/', testId: 'nav-trips' },
  { name: 'Universal list', href: '/universal', testId: 'nav-universal' },
  { name: 'Recipes', href: '/recipes', testId: 'nav-recipes' },
  { name: 'Simple meals', href: '/simple-meals', testId: 'nav-simple' },
  { name: 'Settings', href: '/settings', testId: 'nav-settings' },
]

export const PLANNER_NAV: NavItem[] = [
  { name: 'Meal plans', href: '/plans', testId: 'nav-planner' },
  { name: 'Meal components', href: '/meal-components', testId: 'nav-components' },
  { name: 'Grocery lists', href: '/grocery', testId: 'nav-grocery' },
  { name: 'Dashboard', href: '/dashboard', testId: 'nav-dashboard' },
]

/** The tabs at the bottom of a phone. `/trips/active` leads to the active trip's list. */
export const BOTTOM_NAV = [
  { id: 'list', name: 'List', href: '/trips/active' },
  { id: 'universal', name: 'Universal', href: '/universal' },
  { id: 'trips', name: 'Trips', href: '/' },
  { id: 'more', name: 'More', href: '/more' },
] as const
export type BottomTab = (typeof BOTTOM_NAV)[number]['id']

/** On the More page, above the planner. With `PLANNER_NAV` and the tabs it covers every page. */
export const MORE_NAV: NavItem[] = [
  { name: 'New trip', href: '/trips/new', testId: 'nav-new-trip' },
  ...TRIP_NAV.filter(item => !BOTTOM_NAV.some(tab => tab.href === item.href)),
  { name: 'Section order', href: '/settings/section-order', testId: 'nav-section-order' },
]

/** The tab a page belongs to. A trip's own page is its list; making and reviewing one is part of Trips. */
export function currentTab(pathname: string): BottomTab {
  if (/^\/trips\/[^/]+$/.test(pathname) && pathname !== '/trips/new') return 'list'
  if (isCurrentPage(pathname, '/')) return 'trips'
  return isUnder(pathname, '/universal') ? 'universal' : 'more'
}

const isUnder =(pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`)

/** Whether a nav link stands for the current page. Trips lives at `/` and under `/trips`. */
export function isCurrentPage(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' || isUnder(pathname, '/trips') : isUnder(pathname, href)
}
